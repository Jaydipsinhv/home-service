/**
 * Speech Control Engine
 *
 * Manages Deepgram ASR connection and an explicit turn state machine.
 * Provides barge-in detection and parallel transcript logging.
 *
 * ARCHITECTURE:
 *   Audio → DeepgramASRClient → THIS ENGINE → Turn state + barge-in callbacks
 *                                              ↓
 *                                    Durable Object (existing)
 *
 * UNIVERSAL TURN DETECTION:
 * This engine uses UNIVERSAL timing constants for ALL question types.
 * No per-step timing configuration - Deepgram Flux's semantic End-of-Turn
 * detection handles the "when is user done?" question more intelligently
 * than any manual per-step tuning could.
 *
 * The engine trusts Flux's UtteranceEnd signal as the definitive
 * "user is done speaking" indicator, regardless of question type
 * (yes/no, DOB, phone, visit reason - all handled the same way).
 *
 * This engine provides:
 * - Deepgram connection lifecycle management
 * - Turn state machine (LISTENING → USER_SPEAKING → USER_DONE → AGENT_SPEAKING)
 * - Barge-in detection (user speech during AGENT_SPEAKING → cancel TTS)
 * - Parallel transcript logging (for comparison with VoiceProvider)
 *
 * This engine does NOT:
 * - Mutate ConversationState directly
 * - Infer emotion or confusion from text
 * - Pattern-match filler words or hesitation phrases
 * - Call orchestration methods or modify step order
 * - Use per-step timing configuration (universal timing only)
 *
 * TODO: [ELEVENLABS] When ElevenLabs TTS replaces OpenAI TTS, the
 * onBargeIn callback should call elevenLabs.stop() instead of
 * voiceProvider.cancelResponse().
 */

import { createLogger } from '../../../utils/logger.js';
import {
  DeepgramASRClient,
  DeepgramConfig,
  DeepgramTranscriptEvent
} from '../providers/deepgram/deepgram-asr.client.js';
import { StepDefinition } from '../orchestration/types.js';

const FILE = 'features/call-session/engine/speech-control.engine.ts';
const logger = createLogger(FILE);

// ============================================
// Types
// ============================================

/**
 * Explicit turn state machine.
 * Transitions are based on Deepgram signals ONLY.
 *
 * LISTENING       → Waiting for user speech
 * USER_SPEAKING   → Interim transcript received, user is actively talking
 * USER_HESITATING → User was speaking, no final yet, within hesitation timeout
 * USER_DONE       → Final transcript accepted, turn complete
 * AGENT_SPEAKING  → TTS output active, monitoring for barge-in
 */
export type TurnState =
  | 'LISTENING'
  | 'USER_SPEAKING'
  | 'USER_HESITATING'
  | 'USER_DONE'
  | 'AGENT_SPEAKING';

/**
 * Callbacks from SpeechControlEngine to the Durable Object.
 * The DO wires these to ConversationStateEngine and VoiceProvider.
 */
export interface SpeechControlCallbacks {
  /** Final transcript accepted — for logging/comparison with VoiceProvider transcript */
  onFinalTranscript: (transcript: string, confidence: number) => void;
  /** Interim transcript update — for optional live captions */
  onInterimTranscript: (transcript: string) => void;
  /** User interrupted agent — DO should cancel TTS */
  onBargeIn: () => void;
  /** Error from Deepgram or internal */
  onError: (error: Error) => void;
}

// ============================================
// Universal Timing Constants
// ============================================

/**
 * UNIVERSAL GRACE PERIOD (same for ALL question types)
 *
 * After Deepgram signals UtteranceEnd (semantic end-of-turn), wait this
 * long before flushing. This allows users time to continue speaking if
 * they paused mid-utterance (e.g., dictating DOB digit by digit).
 *
 * If user continues speaking during grace, handleInterim() cancels the timer.
 *
 * 800ms balances:
 * - Yes/No: Responsive without feeling slow
 * - DOB/Phone: Gives time between "May... 26th... 1990" (total silence ~2500ms)
 * - Visit reason: Natural pause handling
 *
 * Note: Flux's EndOfTurn doesn't always understand context (e.g., DOB needs
 * month, day, year) so we need a grace period as safety margin.
 */
const UNIVERSAL_GRACE_MS = 600;

/**
 * UNIVERSAL HESITATION TIMEOUT (fallback, same for ALL question types)
 *
 * If no UtteranceEnd arrives after user stops speaking, this is the
 * maximum time we wait before flushing accumulated transcripts.
 * Acts as a safety net - Flux should normally send UtteranceEnd first.
 *
 * 2500ms is conservative enough for:
 * - Users recalling DOB (pausing to think)
 * - Users describing symptoms (natural speech pauses)
 * - Users dictating phone numbers (digit-by-digit with pauses)
 */
const UNIVERSAL_HESITATION_MS = 2500;

/** Minimum confidence to accept a final transcript */
const MIN_CONFIDENCE_THRESHOLD = 0.65;

/**
 * Delay after last interim before transitioning to USER_HESITATING.
 * This prevents flickering between SPEAKING/HESITATING on normal speech gaps.
 */
const INTERIM_GAP_MS = 600;

/**
 * Cooldown after entering AGENT_SPEAKING before barge-in detection activates.
 * Prevents false barge-in from tail-end Deepgram audio that was buffered
 * while the user was still finishing their previous utterance.
 * 300ms is enough for Deepgram's pipeline to drain without missing real interruptions.
 */
const BARGE_IN_COOLDOWN_MS = 300;

// ============================================
// Speech Control Engine
// ============================================

export class SpeechControlEngine {
  private sessionId: string;
  private callbacks: SpeechControlCallbacks;
  private deepgram: DeepgramASRClient;

  // Turn state
  private turnState: TurnState = 'LISTENING';
  private lastFinalTranscript: string | null = null;

  // Timers
  private hesitationTimer: ReturnType<typeof setTimeout> | null = null;
  private interimGapTimer: ReturnType<typeof setTimeout> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;

  // Track whether we've seen any interim in the current turn
  private hasInterimInCurrentTurn: boolean = false;

  // Accumulate transcript segments until UtteranceEnd signals completion
  private accumulatedTranscripts: string[] = [];
  private accumulatedConfidenceTotal: number = 0;

  // Timestamp when AGENT_SPEAKING started — used for barge-in cooldown
  private agentSpeakingStartedAt: number = 0;

  // Per-step grace period — set by updateStepConfig, falls back to UNIVERSAL_GRACE_MS
  private activeGraceMs: number = UNIVERSAL_GRACE_MS;

  // Per-turn timing milestones
  private turnStartedAt: number = 0;

  // Audio usage tracking for cost calculation
  private totalAudioBytesSent: number = 0;

  constructor(
    sessionId: string,
    config: DeepgramConfig,
    callbacks: SpeechControlCallbacks
  ) {
    this.sessionId = sessionId;
    this.callbacks = callbacks;

    this.deepgram = new DeepgramASRClient(config, {
      onTranscript: (event) => this.handleTranscriptEvent(event),
      onOpen: () => {
        logger.info('constructor', 'Deepgram connected (universal timing)', { sessionId });
      },
      onClose: (code, reason) => {
        logger.info('constructor', 'Deepgram disconnected', { sessionId, code, reason });
      },
      onError: (error) => {
        logger.error('constructor', error, { sessionId });
        this.callbacks.onError(error);
      }
    });
  }

  // ============================================
  // Lifecycle
  // ============================================

  /**
   * Connect to Deepgram.
   */
  async connect(): Promise<void> {
    await this.deepgram.connect();
  }

  /**
   * Close Deepgram connection and clear all timers.
   */
  close(): void {
    this.clearAllTimers();
    this.deepgram.close();
    logger.info('close', 'SpeechControlEngine closed', { sessionId: this.sessionId });
  }

  // ============================================
  // Audio Input
  // ============================================

  /**
   * Forward audio to Deepgram.
   * Called by the DO for every audio packet (same data sent to VoiceProvider).
   */
  sendAudio(base64Audio: string): void {
    // Track audio bytes for cost calculation (base64 decodes to ~3/4 of string length)
    this.totalAudioBytesSent += Math.floor(base64Audio.length * 3 / 4);
    this.deepgram.sendAudio(base64Audio);
  }

  /**
   * Get total audio duration sent to Deepgram in seconds.
   * Audio format: 24kHz sample rate, 16-bit (2 bytes/sample), mono.
   */
  getAudioDurationSeconds(): number {
    return this.totalAudioBytesSent / (24000 * 2);
  }

  // ============================================
  // External State Signals
  // ============================================

  /**
   * Sync agent speaking state from VoiceProvider's onSpeakingStateChanged callback.
   */
  setAgentSpeaking(isSpeaking: boolean): void {
    if (isSpeaking) {
      // Kill any pending grace/hesitation timers — a response was already triggered.
      // Without this, a late grace timer could fire during AGENT_SPEAKING and
      // corrupt the state machine (AGENT_SPEAKING → USER_DONE).
      this.clearAllTimers();
      this.transitionTo('AGENT_SPEAKING');
      this.agentSpeakingStartedAt = Date.now();
      // Clear any stale accumulated fragments — if the agent is now speaking,
      // a response was already triggered (by OpenAI or earlier flush).
      // Leftover fragments must not contaminate the next turn.
      this.accumulatedTranscripts = [];
      this.accumulatedConfidenceTotal = 0;
    } else if (this.turnState === 'AGENT_SPEAKING') {
      // Agent stopped speaking — return to listening
      this.transitionTo('LISTENING');
    }
  }

  /**
   * Notify engine of step change (for logging only).
   *
   * UNIVERSAL TIMING: This engine uses the same timing constants for ALL steps.
   * Deepgram Flux's semantic End-of-Turn detection handles "when is user done?"
   * more intelligently than any manual per-step tuning could.
   */
  updateStepConfig(step: StepDefinition): void {
    this.activeGraceMs = step.graceMs || UNIVERSAL_GRACE_MS;

    logger.info('updateStepConfig', 'Step changed', {
      sessionId: this.sessionId,
      stepId: step.id,
      graceMs: this.activeGraceMs,
      hesitationMs: UNIVERSAL_HESITATION_MS
    });
  }

  // ============================================
  // State Accessors
  // ============================================

  /**
   * Get current turn state.
   */
  getTurnState(): TurnState {
    return this.turnState;
  }

  /**
   * Get the last accepted final transcript.
   */
  getLastFinalTranscript(): string | null {
    return this.lastFinalTranscript;
  }

  /**
   * Check if Deepgram WebSocket is connected.
   * Used for health monitoring and fallback detection.
   */
  isDeepgramConnected(): boolean {
    return this.deepgram.isConnected();
  }

  // ============================================
  // Transcript Event Handling (Core Logic)
  // ============================================

  /**
   * Handle a transcript event from Deepgram.
   * This is the core state machine — all transitions happen here.
   */
  private handleTranscriptEvent(event: DeepgramTranscriptEvent): void {
    const { transcript, confidence, isFinal, speechFinal } = event;

    // === BARGE-IN DETECTION ===
    // Speech activity during AGENT_SPEAKING triggers barge-in,
    // but only after the cooldown period to avoid false triggers
    // from tail-end Deepgram audio buffered before agent started.
    if (this.turnState === 'AGENT_SPEAKING') {
      const msSinceAgentStarted = Date.now() - this.agentSpeakingStartedAt;
      if (msSinceAgentStarted < BARGE_IN_COOLDOWN_MS) {
        // Within cooldown — ignore this event (likely tail-end audio)
        return;
      }
      if (transcript && transcript.trim().length > 0) {
        this.handleBargeIn();
        // Continue processing the transcript as USER_SPEAKING
      } else {
        return;
      }
    }

    // === INTERIM TRANSCRIPT ===
    if (!isFinal) {
      this.handleInterim(transcript);
      return;
    }

    // === FINAL TRANSCRIPT ===
    this.handleFinal(transcript, confidence, speechFinal, event.isUtteranceEnd === true);
  }

  /**
   * Handle interim (partial) transcript.
   * Transitions: LISTENING → USER_SPEAKING, USER_HESITATING → USER_SPEAKING
   */
  private handleInterim(transcript: string): void {
    this.hasInterimInCurrentTurn = true;

    // Any state → USER_SPEAKING on interim
    if (this.turnState === 'LISTENING' || this.turnState === 'USER_HESITATING') {
      this.transitionTo('USER_SPEAKING');
    }

    // Reset the interim gap timer (user is still talking)
    this.resetInterimGapTimer();

    // Cancel hesitation timer if running (user resumed speaking)
    this.clearHesitationTimer();

    // Cancel grace timer — user resumed speaking
    this.clearGraceTimer();

    if (transcript) {
      this.callbacks.onInterimTranscript(transcript);
    }
  }

  /**
   * Handle final transcript with UNIVERSAL timing.
   *
   * UNIVERSAL APPROACH:
   * - speech_final (endpointing): Buffer the transcript, keep waiting for UtteranceEnd
   * - UtteranceEnd (semantic EOT): Apply universal grace, then flush
   *
   * This works for ALL question types because Flux's semantic detection
   * determines "when is user done?" more intelligently than per-step timing.
   */
  private handleFinal(transcript: string, confidence: number, speechFinal: boolean, isUtteranceEnd: boolean): void {
    // Clear timers — we got a signal from Deepgram
    this.clearAllTimers();

    // === EMPTY FINAL WITH SPEECH_FINAL ===
    if (!transcript && speechFinal) {
      if (isUtteranceEnd) {
        // UtteranceEnd: Flux's semantic "user is done" signal
        if (this.accumulatedTranscripts.length > 0) {
          // Apply grace period before flushing (per-step or universal default)
          // If user continues speaking, handleInterim() cancels the timer
          this.startGraceTimer(this.activeGraceMs);
        } else if (this.hasInterimInCurrentTurn) {
          this.handleHesitationTimeout();
        } else {
          // No speech activity at all — return to listening
          this.transitionTo('LISTENING');
          this.resetTurnTracking();
        }
      } else {
        // speech_final from endpointing (NOT UtteranceEnd)
        // Buffer and wait for UtteranceEnd - Flux hasn't said "done" yet
        if (this.accumulatedTranscripts.length > 0) {
          this.resetInterimGapTimer();  // Safety net if UtteranceEnd never arrives
        } else if (this.hasInterimInCurrentTurn) {
          this.handleHesitationTimeout();
        }
      }
      return;
    }

    // Skip empty finals without speechFinal
    if (!transcript) {
      return;
    }

    // Confidence check
    if (confidence < MIN_CONFIDENCE_THRESHOLD) {
      logger.info('handleFinal', 'Low confidence transcript', {
        sessionId: this.sessionId,
        transcript: transcript.substring(0, 50),
        confidence
      });

      // Keep waiting for better signal
      if (this.accumulatedTranscripts.length > 0 || !speechFinal) {
        this.resetInterimGapTimer();
      } else {
        this.transitionTo('LISTENING');
        this.resetTurnTracking();
      }
      return;
    }

    // === ACCUMULATE THE TRANSCRIPT ===
    this.accumulatedTranscripts.push(transcript);
    this.accumulatedConfidenceTotal += confidence;

    // Stay in USER_SPEAKING state, wait for UtteranceEnd to flush
    if (this.turnState !== 'USER_SPEAKING') {
      this.transitionTo('USER_SPEAKING');
    }

    if (!speechFinal) {
      // Mid-utterance final — log and keep accumulating
      logger.info('handleFinal', 'Accumulating segment', {
        sessionId: this.sessionId,
        segment: transcript.substring(0, 50),
        accumulatedCount: this.accumulatedTranscripts.length
      });
    }

    // Always reset interim gap timer as fallback
    // If UtteranceEnd never arrives, hesitation timeout will flush
    this.resetInterimGapTimer();
  }

  /**
   * Flush accumulated transcript segments and fire the callback.
   * Called when speechFinal arrives or hesitation timeout expires.
   */
  private flushAccumulatedTranscripts(): void {
    if (this.accumulatedTranscripts.length === 0) return;

    // Guard: don't flush if agent is already speaking.
    // This can happen when a grace timer fires after OpenAI already processed
    // the transcript and started TTS. Without this guard, we'd transition to
    // USER_DONE during AGENT_SPEAKING, corrupting the state machine.
    if (this.turnState === 'AGENT_SPEAKING') {
      logger.info('flushAccumulatedTranscripts', 'Skipping flush — agent already speaking', {
        sessionId: this.sessionId,
        segments: this.accumulatedTranscripts.length
      });
      this.resetTurnTracking();
      return;
    }

    const now = Date.now();
    const fullTranscript = this.accumulatedTranscripts.join(' ');
    const avgConfidence = this.accumulatedConfidenceTotal / this.accumulatedTranscripts.length;

    this.lastFinalTranscript = fullTranscript;

    logger.info('flushAccumulatedTranscripts', '⏱️ Flushing transcript → triggering processing', {
      sessionId: this.sessionId,
      transcript: fullTranscript.substring(0, 80),
      segments: this.accumulatedTranscripts.length,
      avgConfidence,
      turnDuration_ms: this.turnStartedAt > 0 ? now - this.turnStartedAt : 0,
      flushTimestamp: now
    });

    this.transitionTo('USER_DONE');
    this.resetTurnTracking();
    this.callbacks.onFinalTranscript(fullTranscript, avgConfidence);
  }

  // ============================================
  // Barge-In
  // ============================================

  /**
   * Handle user interrupting the agent.
   * Transition to USER_SPEAKING and notify DO to cancel TTS.
   */
  private handleBargeIn(): void {
    logger.info('handleBargeIn', 'User barge-in detected', {
      sessionId: this.sessionId
    });

    this.transitionTo('USER_SPEAKING');
    this.callbacks.onBargeIn();
  }

  // ============================================
  // Hesitation Handling
  // ============================================

  /**
   * Start the hesitation timer with UNIVERSAL timeout.
   * Called when interim gap timer fires (user paused mid-speech).
   */
  private startHesitationTimer(): void {
    this.clearHesitationTimer();

    // Universal hesitation timeout for ALL question types
    this.hesitationTimer = setTimeout(() => {
      this.handleHesitationTimeout();
    }, UNIVERSAL_HESITATION_MS);
  }

  /**
   * Hesitation timeout fired — no UtteranceEnd received, flush as fallback.
   */
  private handleHesitationTimeout(): void {
    // If we have accumulated transcript segments, flush them
    if (this.accumulatedTranscripts.length > 0) {
      logger.info('handleHesitationTimeout', 'Flushing accumulated on hesitation timeout', {
        sessionId: this.sessionId,
        segments: this.accumulatedTranscripts.length,
        timeoutMs: UNIVERSAL_HESITATION_MS
      });
      this.flushAccumulatedTranscripts();
      return;
    }

    logger.info('handleHesitationTimeout', 'Hesitation timeout reached (no transcript)', {
      sessionId: this.sessionId,
      timeoutMs: UNIVERSAL_HESITATION_MS
    });

    this.transitionTo('USER_DONE');
    this.resetTurnTracking();
  }

  // ============================================
  // Interim Gap Timer
  // ============================================

  /**
   * Reset the interim gap timer.
   * When this fires, it means no new interims arrived for INTERIM_GAP_MS,
   * indicating the user paused. Transition to USER_HESITATING.
   */
  private resetInterimGapTimer(): void {
    this.clearInterimGapTimer();

    this.interimGapTimer = setTimeout(() => {
      if (this.turnState === 'USER_SPEAKING') {
        this.transitionTo('USER_HESITATING');
        this.startHesitationTimer();
      }
    }, INTERIM_GAP_MS);
  }

  // ============================================
  // State Transitions
  // ============================================

  /**
   * Transition to a new turn state with logging.
   */
  private transitionTo(newState: TurnState): void {
    if (this.turnState === newState) return;

    const previousState = this.turnState;
    this.turnState = newState;
    const now = Date.now();

    // Track when user starts speaking (new turn)
    if (newState === 'USER_SPEAKING' && previousState === 'LISTENING') {
      this.turnStartedAt = now;
    }

    logger.info('transitionTo', `Turn: ${previousState} → ${newState}`, {
      sessionId: this.sessionId,
      timestamp: now,
      turnDuration_ms: this.turnStartedAt > 0 ? now - this.turnStartedAt : 0
    });
  }

  // ============================================
  // Timer Management
  // ============================================

  private clearHesitationTimer(): void {
    if (this.hesitationTimer) {
      clearTimeout(this.hesitationTimer);
      this.hesitationTimer = null;
    }
  }

  private clearInterimGapTimer(): void {
    if (this.interimGapTimer) {
      clearTimeout(this.interimGapTimer);
      this.interimGapTimer = null;
    }
  }

  private startGraceTimer(durationMs: number): void {
    this.clearGraceTimer();

    this.graceTimer = setTimeout(() => {
      logger.info('startGraceTimer', 'Grace period expired, flushing', {
        sessionId: this.sessionId,
        segments: this.accumulatedTranscripts.length,
        graceMs: durationMs
      });
      this.flushAccumulatedTranscripts();
    }, durationMs);
  }

  private clearGraceTimer(): void {
    if (this.graceTimer) {
      clearTimeout(this.graceTimer);
      this.graceTimer = null;
    }
  }

  private clearAllTimers(): void {
    this.clearHesitationTimer();
    this.clearInterimGapTimer();
    this.clearGraceTimer();
  }

  /**
   * Reset per-turn tracking state.
   */
  private resetTurnTracking(): void {
    this.hasInterimInCurrentTurn = false;
    this.accumulatedTranscripts = [];
    this.accumulatedConfidenceTotal = 0;
  }
}
