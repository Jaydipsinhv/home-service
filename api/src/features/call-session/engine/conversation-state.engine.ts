/**
 * Conversation State Engine
 *
 * PURPOSE:
 * Track the customer's emotional and cognitive state during service calls.
 * This drives response policy decisions (HOW to respond) - separate from
 * intent detection (WHAT to respond about).
 *
 * ARCHITECTURE:
 * User Audio → STT → Signal Extraction → THIS ENGINE
 *                                           ↓
 *                               Response Policy Layer
 *                                           ↓
 *                                    LLM (language only)
 *
 * The LLM does NOT decide:
 * - Emotional tone
 * - Pacing/timing
 * - Safety behavior
 * - Confirmation logic
 *
 * This engine does.
 *
 * REFACTORED: Removed manual hesitation detection heuristics (filler word
 * matching, silence duration scoring, speech rate inference, confusion
 * scoring ladders, emotional inertia/decay timers). Emotion and confusion
 * are now updated via semantic keyword detection and explicit events.
 * Hesitation detection is handled by SpeechControlEngine using Deepgram
 * ASR signals (confidence scores, endpointing timing).
 */

import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/call-session/engine/conversation-state.engine.ts';
const logger = createLogger(FILE);

// ============================================
// Types
// ============================================

/**
 * Customer's perceived emotional state
 * Detected from semantic keywords in speech, not filler words
 */
export type EmotionState = 'neutral' | 'anxious' | 'distressed';

/**
 * Urgency level based on content and delivery
 */
export type UrgencyLevel = 'low' | 'medium' | 'high';

/**
 * Confusion level (0-2 scale)
 * 0: Clear understanding
 * 1: Mild confusion/hesitation
 * 2: Significant confusion/needs help
 */
export type ConfusionLevel = 0 | 1 | 2;

/**
 * Semantic events emitted by backend code to update conversation state.
 * Replaces heuristic filler-word and silence detection.
 *
 * Events are triggered by:
 * - Orchestration layer (user_correction, validation_failure)
 * - SpeechControlEngine (clear_turn, repeated_clarification, long_pause)
 */
export type ConversationEvent =
  | { type: 'user_correction' }
  | { type: 'repeated_clarification' }
  | { type: 'validation_failure' }
  | { type: 'clear_turn' }
  | { type: 'long_pause'; durationMs: number };

/**
 * Core conversation state updated on every user turn
 */
export interface ConversationState {
  /** Customer's emotional state */
  emotion: EmotionState;

  /** Confusion level (0-2) */
  confusionLevel: ConfusionLevel;

  /** Urgency of the situation */
  urgency: UrgencyLevel;

  /** How many times user has repeated similar content */
  repetitionCount: number;

  /** Last detected intent (e.g., 'book_job', 'question') */
  lastIntent: string | null;

  /** Consecutive unclear turns */
  unclearTurnCount: number;

  /** Whether customer has expressed frustration */
  frustrationDetected: boolean;

  /** Turn count in this conversation */
  turnCount: number;

  /** Whether current turn is an affirmative response (yes, correct, etc.) */
  isAffirmativeResponse: boolean;
}

/**
 * Signals extracted from user transcript
 *
 * REFACTORED: Removed hesitationWords, uncertaintyPhrases,
 * silenceDurationMs, and speechRate fields. These were used for
 * heuristic hesitation detection which has been replaced by
 * event-driven state management via SpeechControlEngine.
 */
export interface TranscriptSignals {
  /** Emotional phrases (pain, worried, scared, etc.) */
  emotionalPhrases: string[];

  /** Frustration phrases (already told you, again, etc.) */
  frustrationPhrases: string[];

  /** Urgency indicators (emergency, fire, sparking, etc.) */
  urgencyIndicators: string[];

  /** Affirmative phrases detected (yes, correct, etc.) */
  affirmativePhrases: string[];

  /** Whether this is an affirmative response (confirmation) */
  isAffirmativeResponse: boolean;

  /** Questions detected */
  questionCount: number;

  /** Raw word count */
  wordCount: number;
}

/**
 * State change event for logging/debugging
 */
export interface StateChangeEvent {
  timestamp: string;
  turnNumber: number;
  previousState: ConversationState;
  newState: ConversationState;
  signals: TranscriptSignals;
  transcript: string;
}

// ============================================
// Signal Detection Patterns
// ============================================

/**
 * Word/phrase patterns for signal detection
 * All patterns are lowercase for matching
 *
 * REFACTORED: Removed 'hesitation' and 'uncertainty' arrays.
 * Hesitation is now detected by SpeechControlEngine via Deepgram
 * ASR signals (confidence scores, endpointing timing).
 */
const SIGNAL_PATTERNS = {
  emotional: {
    anxious: [
      'worried', 'concerned', 'anxious', 'nervous',
      'scared', 'afraid', 'frightened',
      'stress', 'stressed', 'overwhelming'
    ],
    distressed: [
      'pain', 'hurts', 'hurting', 'painful',
      'terrible', 'awful', 'horrible',
      'crying', 'upset', "can't take",
      'emergency', 'urgent', 'immediately',
      'help me', 'please help', 'desperate'
    ]
  },

  frustration: [
    'already told you', 'i said', 'i just said',
    'again', 'repeat', 'how many times',
    "why can't", "this is ridiculous",
    'frustrated', 'annoying', 'difficult'
  ],

  urgency: {
    high: [
      'emergency', 'urgent', 'immediately',
      "can't breathe", 'chest pain', 'severe pain',
      'bleeding', 'unconscious', 'collapsed',
      'overdose', 'suicide', 'heart attack', 'stroke',
      'call 911', 'ambulance'
    ],
    medium: [
      'today', 'as soon as possible', 'asap',
      'right away', 'quickly', 'soon',
      'getting worse', 'not improving',
      'high fever', 'swelling'
    ]
  },

  affirmative: [
    'yes', 'yeah', 'yep', 'yup', 'correct', 'right',
    "that's right", "that's correct", 'exactly',
    'sure', 'okay', 'ok', 'sounds good',
    'perfect', 'great', 'confirmed', 'confirm',
    'go ahead', 'please do', 'do it', 'book it',
    'that works', 'works for me', 'i confirm'
  ]
} as const;

// ============================================
// Conversation State Engine
// ============================================

export class ConversationStateEngine {
  private sessionId: string;
  private state: ConversationState;
  private previousTranscripts: string[] = [];
  private stateHistory: StateChangeEvent[] = [];

  constructor(sessionId: string) {
    this.sessionId = sessionId;
    this.state = this.createInitialState();

    logger.info('constructor', 'Conversation state engine initialized', {
      sessionId
    });
  }

  /**
   * Create initial state for new conversation
   */
  private createInitialState(): ConversationState {
    return {
      emotion: 'neutral',
      confusionLevel: 0,
      urgency: 'low',
      repetitionCount: 0,
      lastIntent: null,
      unclearTurnCount: 0,
      frustrationDetected: false,
      turnCount: 0,
      isAffirmativeResponse: false
    };
  }

  // ============================================
  // Signal Extraction
  // ============================================

  /**
   * Extract signals from user transcript
   * Pure rule-based logic - no LLM involved
   *
   * REFACTORED: Removed audioMetadata parameter and hesitation/uncertainty
   * extraction. Only semantic signals remain (emotional, frustration,
   * urgency, affirmative).
   */
  extractSignals(transcript: string): TranscriptSignals {
    const text = transcript.toLowerCase().trim();
    const words = text.split(/\s+/);

    // Extract emotional phrases (combine anxious and distressed)
    const emotionalPhrases = [
      ...SIGNAL_PATTERNS.emotional.anxious.filter(p => text.includes(p)),
      ...SIGNAL_PATTERNS.emotional.distressed.filter(p => text.includes(p))
    ];

    // Extract frustration phrases
    const frustrationPhrases = SIGNAL_PATTERNS.frustration.filter(
      pattern => text.includes(pattern)
    );

    // Extract urgency indicators
    const urgencyIndicators = [
      ...SIGNAL_PATTERNS.urgency.high.filter(p => text.includes(p)),
      ...SIGNAL_PATTERNS.urgency.medium.filter(p => text.includes(p))
    ];

    // Extract affirmative phrases
    const affirmativePhrases = SIGNAL_PATTERNS.affirmative.filter(
      pattern => text.includes(pattern)
    );

    // Determine if this is an affirmative response
    // An affirmative response is short (< 10 words) and contains affirmative phrases
    // This helps distinguish "yes, book it" from "I'm worried, yes, but I need help"
    const isAffirmativeResponse =
      affirmativePhrases.length > 0 &&
      words.length < 10 &&
      emotionalPhrases.length === 0;

    // Count questions
    const questionCount = (text.match(/\?/g) || []).length;

    return {
      emotionalPhrases,
      frustrationPhrases,
      urgencyIndicators,
      affirmativePhrases,
      isAffirmativeResponse,
      questionCount,
      wordCount: words.length
    };
  }

  // ============================================
  // State Update Logic
  // ============================================

  /**
   * Process a user turn and update conversation state
   * Called after each user utterance is transcribed
   *
   * REFACTORED: Removed audioMetadata parameter (was used for
   * silence/speech-rate heuristics in confusion scoring).
   */
  processUserTurn(
    transcript: string,
    detectedIntent?: string
  ): ConversationState {
    const previousState = { ...this.state };
    const signals = this.extractSignals(transcript);

    // Increment turn count
    this.state.turnCount++;

    // Update intent
    if (detectedIntent) {
      this.state.lastIntent = detectedIntent;
    }

    // Update emotion based on semantic keyword signals
    this.updateEmotion(signals);

    // Update confusion level (lightweight: questions only)
    this.updateConfusionLevel(signals);

    // Update urgency
    this.updateUrgency(signals);

    // Check for repetition
    this.updateRepetitionCount(transcript);

    // Check frustration
    this.updateFrustration(signals);

    // Update affirmative response flag
    this.state.isAffirmativeResponse = signals.isAffirmativeResponse;

    // Track for repetition detection
    this.previousTranscripts.push(transcript.toLowerCase().trim());
    if (this.previousTranscripts.length > 10) {
      this.previousTranscripts.shift();
    }

    // Log state change
    const stateChange: StateChangeEvent = {
      timestamp: new Date().toISOString(),
      turnNumber: this.state.turnCount,
      previousState,
      newState: { ...this.state },
      signals,
      transcript
    };
    this.stateHistory.push(stateChange);

    logger.info('processUserTurn', 'State updated', {
      sessionId: this.sessionId,
      turn: this.state.turnCount,
      emotion: this.state.emotion,
      confusion: this.state.confusionLevel,
      urgency: this.state.urgency,
      repetitions: this.state.repetitionCount,
      isAffirmative: this.state.isAffirmativeResponse,
      signals: {
        emotional: signals.emotionalPhrases.length,
        frustration: signals.frustrationPhrases.length,
        urgency: signals.urgencyIndicators.length,
        affirmative: signals.affirmativePhrases.length
      }
    });

    return { ...this.state };
  }

  // ============================================
  // Event-Driven State Updates
  // ============================================

  /**
   * Emit a semantic event that affects emotional/confusion state.
   * Replaces heuristic filler-word and silence-duration detection.
   * Events are triggered by the orchestration layer (call-session DO)
   * and the SpeechControlEngine (Deepgram ASR signals).
   */
  emitEvent(event: ConversationEvent): void {
    switch (event.type) {
      case 'user_correction':
        // User had to correct themselves or the system
        this.bumpConfusion(1);
        logger.info('emitEvent', 'user_correction: confusion bumped', {
          sessionId: this.sessionId,
          confusionLevel: this.state.confusionLevel
        });
        break;

      case 'repeated_clarification':
        // System asked the same question more than once
        this.bumpConfusion(1);
        if (this.state.emotion === 'neutral') {
          this.state.emotion = 'anxious';
        }
        logger.info('emitEvent', 'repeated_clarification: confusion bumped, emotion checked', {
          sessionId: this.sessionId,
          confusionLevel: this.state.confusionLevel,
          emotion: this.state.emotion
        });
        break;

      case 'validation_failure':
        // Backend validation failed on user input
        this.bumpConfusion(1);
        logger.info('emitEvent', 'validation_failure: confusion bumped', {
          sessionId: this.sessionId,
          confusionLevel: this.state.confusionLevel
        });
        break;

      case 'clear_turn':
        // A normal, clean turn — decay confusion, emotion, and urgency
        this.decayConfusion();
        this.decayEmotion();
        this.decayUrgency();
        break;

      case 'long_pause':
        // Deepgram-reported long silence — user hesitating
        this.bumpConfusion(1);
        logger.info('emitEvent', 'long_pause: confusion bumped from ASR signal', {
          sessionId: this.sessionId,
          confusionLevel: this.state.confusionLevel,
          durationMs: event.durationMs
        });
        break;
    }
  }

  /**
   * Bump confusion level by the given amount, capped at 2
   */
  private bumpConfusion(amount: number): void {
    this.state.confusionLevel = Math.min(2, this.state.confusionLevel + amount) as ConfusionLevel;
  }

  /**
   * Decay confusion level by 1 (minimum 0)
   */
  private decayConfusion(): void {
    if (this.state.confusionLevel > 0) {
      const previous = this.state.confusionLevel;
      this.state.confusionLevel = Math.max(0, this.state.confusionLevel - 1) as ConfusionLevel;
      if (previous !== this.state.confusionLevel) {
        logger.info('decayConfusion', `Confusion decayed: ${previous} → ${this.state.confusionLevel}`, {
          sessionId: this.sessionId
        });
      }
    }
  }

  /**
   * Decay emotion one step: distressed → anxious, anxious → neutral
   */
  private decayEmotion(): void {
    if (this.state.emotion === 'distressed') {
      this.state.emotion = 'anxious';
      logger.info('decayEmotion', 'Emotion decayed: distressed → anxious', {
        sessionId: this.sessionId
      });
    } else if (this.state.emotion === 'anxious') {
      this.state.emotion = 'neutral';
      logger.info('decayEmotion', 'Emotion decayed: anxious → neutral', {
        sessionId: this.sessionId
      });
    }
  }

  /**
   * Decay urgency one step: high → medium → low
   */
  private decayUrgency(): void {
    if (this.state.urgency === 'high') {
      this.state.urgency = 'medium';
      logger.info('decayUrgency', 'Urgency decayed: high → medium', {
        sessionId: this.sessionId
      });
    } else if (this.state.urgency === 'medium') {
      this.state.urgency = 'low';
      logger.info('decayUrgency', 'Urgency decayed: medium → low', {
        sessionId: this.sessionId
      });
    }
  }

  // ============================================
  // Private State Update Methods
  // ============================================

  /**
   * Update emotion state based on semantic keyword signals
   *
   * REFACTORED: Removed showsHesitationAnxiety (filler word + uncertainty
   * phrase heuristic). Removed emotional inertia/decay timers.
   * Emotion now only escalates from semantic emotional keywords.
   * Decay is handled via emitEvent({ type: 'clear_turn' }).
   */
  private updateEmotion(signals: TranscriptSignals): void {
    const distressedKeywords = SIGNAL_PATTERNS.emotional.distressed;
    const anxiousKeywords = SIGNAL_PATTERNS.emotional.anxious;

    // Check for distressed indicators (highest priority)
    const hasDistressedSignals = signals.emotionalPhrases.some(
      phrase => distressedKeywords.some(keyword => phrase.includes(keyword))
    );

    // Check for anxious indicators
    const hasAnxiousSignals = signals.emotionalPhrases.some(
      phrase => anxiousKeywords.some(keyword => phrase.includes(keyword))
    );

    // Escalation: still gradual, no jumping neutral → distressed
    if (hasDistressedSignals) {
      if (this.state.emotion === 'neutral') {
        this.state.emotion = 'anxious';
      } else {
        this.state.emotion = 'distressed';
      }
      return;
    }

    if (hasAnxiousSignals) {
      this.state.emotion = 'anxious';
      return;
    }

    // No emotional signals detected in this turn.
    // Emotion persists until explicitly decayed via emitEvent({ type: 'clear_turn' }).
  }

  /**
   * Update confusion level based on signals
   *
   * REFACTORED: Removed the 6-factor scoring ladder (filler words,
   * uncertainty phrases, silence duration, speech rate, short responses).
   * Confusion is now primarily managed via emitEvent().
   * Only lightweight heuristic retained: multiple questions in a single
   * turn suggest process confusion.
   * ASR signals (confidence, hesitation) from SpeechControlEngine
   * provide additional confusion signals via emitEvent().
   */
  private updateConfusionLevel(signals: TranscriptSignals): void {
    // Multiple questions in a single turn suggest process confusion
    if (signals.questionCount >= 2 && this.state.confusionLevel < 2) {
      this.bumpConfusion(1);
    }
    // All other confusion tracking is via emitEvent()
  }

  /**
   * Update urgency level based on signals
   */
  private updateUrgency(signals: TranscriptSignals): void {
    const highUrgencyPatterns = SIGNAL_PATTERNS.urgency.high;
    const mediumUrgencyPatterns = SIGNAL_PATTERNS.urgency.medium;

    // Check for high urgency (electrical emergency indicators)
    const hasHighUrgency = signals.urgencyIndicators.some(
      indicator => highUrgencyPatterns.some(pattern => indicator.includes(pattern))
    );

    if (hasHighUrgency) {
      this.state.urgency = 'high';
      return;
    }

    // Check for medium urgency
    const hasMediumUrgency = signals.urgencyIndicators.some(
      indicator => mediumUrgencyPatterns.some(pattern => indicator.includes(pattern))
    );

    // Distressed emotion escalates urgency
    if (hasMediumUrgency || this.state.emotion === 'distressed') {
      this.state.urgency = 'medium';
      return;
    }

    // No urgency signals this turn — decay one step
    if (this.state.urgency !== 'low' && signals.urgencyIndicators.length === 0 && signals.emotionalPhrases.length === 0) {
      this.decayUrgency();
    }
  }

  /**
   * Detect repetition (user repeating similar content)
   */
  private updateRepetitionCount(currentTranscript: string): void {
    const current = currentTranscript.toLowerCase().trim();
    const currentWords = new Set(current.split(/\s+/).filter(w => w.length > 3));

    if (this.previousTranscripts.length === 0) {
      return;
    }

    // Compare with last 3 transcripts
    const recentTranscripts = this.previousTranscripts.slice(-3);

    for (const previous of recentTranscripts) {
      const previousWords = new Set(previous.split(/\s+/).filter(w => w.length > 3));

      // Calculate overlap
      let overlap = 0;
      for (const word of currentWords) {
        if (previousWords.has(word)) {
          overlap++;
        }
      }

      // If >50% overlap, count as repetition
      const overlapRatio = overlap / Math.max(currentWords.size, 1);
      if (overlapRatio > 0.5 && currentWords.size >= 3) {
        this.state.repetitionCount++;
        this.state.unclearTurnCount++;
        return;
      }
    }

    // Reset unclear count on clear communication
    if (this.state.unclearTurnCount > 0) {
      this.state.unclearTurnCount = Math.max(0, this.state.unclearTurnCount - 1);
    }
  }

  /**
   * Update frustration detection
   */
  private updateFrustration(signals: TranscriptSignals): void {
    if (signals.frustrationPhrases.length > 0) {
      this.state.frustrationDetected = true;
    }

    // High repetition count indicates frustration
    if (this.state.repetitionCount >= 3) {
      this.state.frustrationDetected = true;
    }
  }

  // ============================================
  // State Accessors
  // ============================================

  /**
   * Get current conversation state (immutable copy)
   */
  getState(): ConversationState {
    return { ...this.state };
  }

  /**
   * Get state history for debugging
   */
  getStateHistory(): StateChangeEvent[] {
    return [...this.stateHistory];
  }

  /**
   * Check if customer needs human escalation
   * Based on state thresholds
   */
  needsHumanEscalation(): boolean {
    // High urgency always escalates
    if (this.state.urgency === 'high') {
      return true;
    }

    // Repetition + frustration (threshold aligns with policy engine)
    if (this.state.repetitionCount >= 2 && this.state.frustrationDetected) {
      return true;
    }

    // Distressed + confused
    if (this.state.emotion === 'distressed' && this.state.confusionLevel === 2) {
      return true;
    }

    // Too many unclear turns
    if (this.state.unclearTurnCount >= 4) {
      return true;
    }

    return false;
  }

  /**
   * Check if we should simplify language
   */
  shouldSimplifyLanguage(): boolean {
    return (
      this.state.confusionLevel >= 1 ||
      this.state.repetitionCount >= 2 ||
      this.state.emotion === 'distressed'
    );
  }

  /**
   * Check if we should slow pacing
   */
  shouldSlowPacing(): boolean {
    return (
      this.state.emotion !== 'neutral' ||
      this.state.confusionLevel >= 1 ||
      this.state.repetitionCount >= 1
    );
  }

  /**
   * Get summary for logging
   */
  getSummary(): Record<string, any> {
    return {
      sessionId: this.sessionId,
      state: this.state,
      turnCount: this.state.turnCount,
      needsEscalation: this.needsHumanEscalation(),
      shouldSimplify: this.shouldSimplifyLanguage(),
      shouldSlowPacing: this.shouldSlowPacing()
    };
  }

  /**
   * Reset state (for testing or new conversation)
   */
  reset(): void {
    this.state = this.createInitialState();
    this.previousTranscripts = [];
    this.stateHistory = [];

    logger.info('reset', 'Conversation state reset', {
      sessionId: this.sessionId
    });
  }
}
