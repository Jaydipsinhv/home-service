/**
 * Deepgram ASR Client
 *
 * Cloudflare-native WebSocket client for Deepgram's streaming speech-to-text API.
 * Handles connection lifecycle, audio forwarding, and message parsing.
 *
 * This client is INPUT SIGNAL ONLY:
 * - Surfaces structured transcript events (interim, final, speech_final)
 * - Does NOT interpret, score, or pattern-match transcript content
 * - Does NOT make flow decisions
 *
 * TODO: [RELAY-SERVER] When telephony relay server is added, audio will arrive
 * as 8kHz mulaw. Update DeepgramConfig to use encoding=mulaw&sample_rate=8000.
 *
 * TODO: [TELEPHONY] For phone calls via relay server, audio format will be
 * 8kHz mulaw instead of 24kHz linear16. Add format detection in sendAudio().
 */

import { createLogger } from '../../../../utils/logger.js';

const FILE = 'features/call-session/providers/deepgram/deepgram-asr.client.ts';
const logger = createLogger(FILE);

// ============================================
// Types
// ============================================

export interface DeepgramConfig {
  apiKey: string;
  model?: string;           // defaults to 'nova-2', use 'flux-general-en' for Flux
  sampleRate: number;       // Match browser audio (24000)
  encoding: string;         // 'linear16'
  channels: number;         // 1
  interimResults: boolean;  // true
  punctuate: boolean;       // true
  smartFormat: boolean;     // true - auto-formats numbers, dates, currencies
  endpointing: number | false; // ms or false to disable
  utteranceEndMs?: number;  // ms of silence before UtteranceEnd event (enables speech_final)
  vadEvents?: boolean;      // enable SpeechStarted VAD events

  // Flux-specific (ignored when model is nova-2)
  eotThreshold?: number;       // 0.5-0.9, default 0.7 — confidence to trigger EndOfTurn
  eagerEotThreshold?: number;  // 0.3-0.9, disabled by default — early speculative signals
  eotTimeoutMs?: number;       // 500-10000, default 5000 — max silence before forced turn end
}

/**
 * Structured transcript event from Deepgram.
 * Normalized from Deepgram's raw JSON response.
 */
export interface DeepgramTranscriptEvent {
  /** Always 'transcript' */
  type: 'transcript';
  /** The transcribed text */
  transcript: string;
  /** Confidence score 0.0-1.0 */
  confidence: number;
  /** Whether this transcript segment is finalized (won't change) */
  isFinal: boolean;
  /** Whether Deepgram detected end-of-utterance (silence endpoint) */
  speechFinal: boolean;
  /** True only for UtteranceEnd events (definitive "done" signal, bypasses grace period) */
  isUtteranceEnd?: boolean;
  /** Start time of this segment in seconds */
  start: number;
  /** Duration of this segment in seconds */
  duration: number;
  /** Word-level detail */
  words: Array<{ word: string; start: number; end: number; confidence: number }>;
}

export interface DeepgramCallbacks {
  onTranscript: (event: DeepgramTranscriptEvent) => void;
  onOpen: () => void;
  onClose: (code: number, reason: string) => void;
  onError: (error: Error) => void;
}

// ============================================
// Constants
// ============================================

// Use https:// (not wss://) — Cloudflare Workers fetch() with 'Upgrade: websocket'
// header performs the protocol upgrade. Same pattern as OpenAI voice provider.
// Nova-2 uses /v1/listen, Flux requires /v2/listen.
const DEEPGRAM_V1_BASE = 'https://api.deepgram.com/v1/listen';
const DEEPGRAM_V2_BASE = 'https://api.deepgram.com/v2/listen';
const KEEPALIVE_INTERVAL_MS = 8000;
const MAX_RECONNECT_ATTEMPTS = 3;
const RECONNECT_BASE_DELAY_MS = 1000;

// ============================================
// Deepgram ASR Client
// ============================================

export class DeepgramASRClient {
  private config: DeepgramConfig;
  private callbacks: DeepgramCallbacks;
  private ws: WebSocket | null = null;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempts: number = 0;
  private _isConnected: boolean = false;
  private isClosed: boolean = false;

  /** Track last final transcript to deduplicate */
  private lastFinalTranscript: string = '';
  private lastFinalTimestamp: number = 0;

  /**
   * Suppress trailing Flux Updates after EndOfTurn.
   * Flux sends post-EndOfTurn Update events (audio buffer processing)
   * that reach handleInterim → clearSpeechFinalGraceTimer, killing
   * the grace timer before it can fire. This flag prevents those
   * trailing Updates from being emitted. Cleared on StartOfTurn or
   * TurnResumed (genuine new speech).
   */
  private suppressPostEndOfTurn: boolean = false;

  constructor(config: DeepgramConfig, callbacks: DeepgramCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  // ============================================
  // Connection Lifecycle
  // ============================================

  /**
   * Connect to Deepgram streaming API via Cloudflare-native fetch WebSocket upgrade.
   * Follows the same pattern used by OpenAIVoiceProvider.
   */
  async connect(): Promise<void> {
    if (this.isClosed) {
      logger.warn('connect', 'Client is closed, cannot reconnect');
      return;
    }

    const url = this.buildUrl();

    logger.info('connect', 'Connecting to Deepgram ASR', {
      model: this.config.model || 'nova-2',
      sampleRate: this.config.sampleRate,
      encoding: this.config.encoding,
      endpointing: this.config.endpointing
    });

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Upgrade': 'websocket',
          'Authorization': `Token ${this.config.apiKey}`
        }
      });

      if (response.status !== 101) {
        const errorText = await response.text();
        throw new Error(`Deepgram connection failed: ${response.status} - ${errorText}`);
      }

      if (!response.webSocket) {
        throw new Error(`Deepgram did not accept websocket upgrade: ${response.status}`);
      }

      this.ws = response.webSocket;
      this.ws.accept();
      this._isConnected = true;
      this.reconnectAttempts = 0;

      this.initMessageHandler();
      this.startKeepAlive();

      logger.success('connect', 'Connected to Deepgram ASR');
      this.callbacks.onOpen();
    } catch (error) {
      logger.error('connect', error as Error);
      this._isConnected = false;
      this.callbacks.onError(error as Error);

      // Non-retryable errors (auth failures): skip reconnection entirely
      const errorMsg = (error as Error).message || '';
      const isNonRetryable = /\b(401|403)\b/.test(errorMsg)
        || errorMsg.includes('unauthorized')
        || errorMsg.includes('invalid');
      if (isNonRetryable) {
        logger.warn('connect', 'Non-retryable error — skipping reconnection', { error: errorMsg.substring(0, 80) });
        this.isClosed = true;
        throw new Error('Deepgram: non-retryable connection error');
      }

      await this.attemptReconnect();

      // After all reconnect attempts exhausted, throw so caller can handle
      if (!this._isConnected) {
        throw new Error('Deepgram: failed to connect after retries');
      }
    }
  }

  /**
   * Send audio data to Deepgram.
   * Decodes base64 to Uint8Array — Deepgram expects binary WebSocket frames.
   */
  sendAudio(base64Audio: string): void {
    if (!this.ws || !this._isConnected) {
      return;
    }

    try {
      // Decode base64 to binary — Deepgram expects raw audio bytes
      const binaryString = atob(base64Audio);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      this.ws.send(bytes.buffer);
    } catch (error) {
      // Don't log every failed send — would spam during disconnects
    }
  }

  /**
   * Update endpointing timeout.
   * Deepgram doesn't support runtime config changes on an open connection,
   * so this stores the value for the next reconnect.
   *
   * Note: The primary mechanism for per-step timing is syncing
   * VoiceProvider VAD via updateVADSettings(). This is a secondary signal.
   */
  updateEndpointing(ms: number): void {
    // Flux uses semantic eot_threshold, not silence-based endpointing.
    // No runtime config update possible — skip for Flux models.
    if ((this.config.model || 'nova-2').startsWith('flux')) {
      return;
    }
    this.config.endpointing = ms;
  }

  /**
   * Close the Deepgram connection.
   * Sends a CloseStream message for graceful shutdown.
   */
  close(): void {
    this.isClosed = true;
    this._isConnected = false;

    this.stopKeepAlive();

    if (this.ws) {
      try {
        // Send close message for graceful shutdown
        this.ws.send(JSON.stringify({ type: 'CloseStream' }));
        this.ws.close(1000, 'Session ended');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }

    logger.info('close', 'Deepgram ASR client closed');
  }

  /**
   * Check if the WebSocket is connected.
   */
  isConnected(): boolean {
    return this._isConnected;
  }

  // ============================================
  // Message Handling
  // ============================================

  /**
   * Set up WebSocket message and close handlers.
   * Parses Deepgram JSON responses into DeepgramTranscriptEvent.
   */
  private initMessageHandler(): void {
    if (!this.ws) return;

    this.ws.addEventListener('message', (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data as string);
        this.handleMessage(data);
      } catch (error) {
        logger.error('initMessageHandler', error as Error, { rawData: typeof event.data });
      }
    });

    this.ws.addEventListener('close', (event: CloseEvent) => {
      this._isConnected = false;
      this.stopKeepAlive();

      logger.info('initMessageHandler', 'Deepgram WebSocket closed', {
        code: event.code,
        reason: event.reason
      });

      this.callbacks.onClose(event.code, event.reason);

      // Attempt reconnect on unexpected close
      if (!this.isClosed && event.code !== 1000) {
        this.attemptReconnect();
      }
    });

    this.ws.addEventListener('error', (event: Event) => {
      const error = new Error('Deepgram WebSocket error');
      logger.error('initMessageHandler', error);
      this.callbacks.onError(error);
    });
  }

  /**
   * Route parsed messages to the correct handler based on model.
   * Nova-2 sends Results/UtteranceEnd/SpeechStarted; Flux sends TurnInfo.
   */
  private handleMessage(data: any): void {
    if ((this.config.model || 'nova-2').startsWith('flux')) {
      this.handleFluxMessage(data);
    } else {
      this.handleNovaMessage(data);
    }
  }

  /**
   * Handle nova-2 messages.
   * Nova-2 sends: Results, Metadata, UtteranceEnd, SpeechStarted, Error
   */
  private handleNovaMessage(data: any): void {
    const msgType = data.type;

    switch (msgType) {
      case 'Results': {
        const channel = data.channel;
        if (!channel || !channel.alternatives || channel.alternatives.length === 0) {
          return;
        }

        const alternative = channel.alternatives[0];
        const transcript = (alternative.transcript || '').trim();
        const confidence = alternative.confidence || 0;
        const words = alternative.words || [];
        const isFinal = data.is_final === true;
        const speechFinal = data.speech_final === true;
        const start = data.start || 0;
        const duration = data.duration || 0;

        // Skip empty transcripts
        if (!transcript) {
          // Still emit speech_final with empty transcript — signals silence endpoint
          if (speechFinal) {
            this.callbacks.onTranscript({
              type: 'transcript',
              transcript: '',
              confidence: 0,
              isFinal: true,
              speechFinal: true,
              start,
              duration,
              words: []
            });
          }
          return;
        }

        // Deduplicate final transcripts
        if (isFinal && this.isDuplicateFinal(transcript, start)) {
          return;
        }

        if (isFinal) {
          this.lastFinalTranscript = transcript;
          this.lastFinalTimestamp = start;
        }

        this.callbacks.onTranscript({
          type: 'transcript',
          transcript,
          confidence,
          isFinal,
          speechFinal,
          start,
          duration,
          words
        });
        break;
      }

      case 'SpeechStarted': {
        // Deepgram detected speech activity — useful for barge-in
        // Emit as an empty interim so SpeechControlEngine sees activity
        this.callbacks.onTranscript({
          type: 'transcript',
          transcript: '',
          confidence: 0,
          isFinal: false,
          speechFinal: false,
          start: data.timestamp || 0,
          duration: 0,
          words: []
        });
        break;
      }

      case 'Metadata': {
        logger.info('handleNovaMessage', 'Deepgram metadata received', {
          requestId: data.request_id,
          modelInfo: data.model_info
        });
        break;
      }

      case 'Error': {
        const error = new Error(`Deepgram error: ${data.description || data.message || 'Unknown'}`);
        logger.error('handleNovaMessage', error, { deepgramError: data });
        this.callbacks.onError(error);
        break;
      }

      case 'UtteranceEnd': {
        // UtteranceEnd is the definitive "user is done speaking" signal.
        // Fires after utterance_end_ms of silence following the last is_final.
        // Emit as speechFinal + isUtteranceEnd so SpeechControlEngine flushes
        // immediately (bypassing the speech_final grace period).
        logger.info('handleNovaMessage', 'Deepgram UtteranceEnd received', {
          lastWordEnd: data.last_word_end
        });
        this.callbacks.onTranscript({
          type: 'transcript',
          transcript: '',
          confidence: 0,
          isFinal: true,
          speechFinal: true,
          isUtteranceEnd: true,
          start: data.last_word_end || 0,
          duration: 0,
          words: []
        });
        break;
      }

      default: {
        if (msgType) {
          logger.info('handleNovaMessage', `Deepgram message: ${msgType}`);
        }
        break;
      }
    }
  }

  /**
   * Handle Flux messages.
   * Flux sends TurnInfo events with semantic turn detection.
   * Events are normalized into DeepgramTranscriptEvent so SpeechControlEngine
   * works identically regardless of which model is behind it.
   *
   * Flux event lifecycle:
   *   StartOfTurn → Update (streaming) → EndOfTurn (semantic turn end)
   *   Optional: EagerEndOfTurn (early signal) → TurnResumed (user continued)
   */
  private handleFluxMessage(data: any): void {
    switch (data.type) {
      case 'TurnInfo': {
        const transcript = (data.transcript || '').trim();
        const words = (data.words || []).map((w: any) => ({
          word: w.word,
          start: 0,
          end: 0,
          confidence: w.confidence || 0
        }));
        const avgConfidence = words.length > 0
          ? words.reduce((sum: number, w: any) => sum + w.confidence, 0) / words.length
          : 0;
        const start = data.audio_window_start || 0;
        const duration = (data.audio_window_end || 0) - start;

        switch (data.event) {
          case 'StartOfTurn':
            // User began speaking — emit as empty interim for barge-in detection
            // (equivalent to nova-2's SpeechStarted)
            this.suppressPostEndOfTurn = false;
            this.callbacks.onTranscript({
              type: 'transcript',
              transcript: '',
              confidence: 0,
              isFinal: false,
              speechFinal: false,
              start,
              duration: 0,
              words: []
            });
            break;

          case 'Update':
            // Suppress trailing Updates after EndOfTurn — they cancel grace timers.
            // Cleared when StartOfTurn or TurnResumed indicates genuine new speech.
            if (this.suppressPostEndOfTurn) {
              break;
            }
            // Streaming transcript update — treat as interim
            this.callbacks.onTranscript({
              type: 'transcript',
              transcript,
              confidence: avgConfidence,
              isFinal: false,
              speechFinal: false,
              start,
              duration,
              words
            });
            break;

          case 'EndOfTurn':
            // Semantic turn end — definitive "user is done" signal.
            //
            // Flux bundles transcript text inside EndOfTurn, but nova-2 sends
            // UtteranceEnd as a separate empty event. SpeechControlEngine's
            // UtteranceEnd path only triggers on empty transcripts (line 353:
            // `!transcript && speechFinal`). To reuse that path without
            // modifying the engine, we split into two sequential events:
            //   1. Final with transcript (accumulated by engine)
            //   2. Empty UtteranceEnd marker (triggers flush with step grace)
            if (transcript && !this.isDuplicateFinal(transcript, start)) {
              this.lastFinalTranscript = transcript;
              this.lastFinalTimestamp = start;

              logger.info('handleFluxMessage', 'Flux EndOfTurn', {
                transcript: transcript.substring(0, 80),
                eotConfidence: data.end_of_turn_confidence,
                turnIndex: data.turn_index
              });

              // Event 1: Final transcript segment — engine accumulates it
              this.callbacks.onTranscript({
                type: 'transcript',
                transcript,
                confidence: avgConfidence,
                isFinal: true,
                speechFinal: false,
                start,
                duration,
                words
              });

              // Event 2: Empty UtteranceEnd marker — engine checks isUtteranceEnd,
              // applies step-aware utteranceEndGraceMs, then flushes
              this.callbacks.onTranscript({
                type: 'transcript',
                transcript: '',
                confidence: 0,
                isFinal: true,
                speechFinal: true,
                isUtteranceEnd: true,
                start,
                duration: 0,
                words: []
              });

              // Suppress trailing Updates that would cancel the grace timer.
              // Cleared on StartOfTurn (new turn) or TurnResumed (user continued).
              this.suppressPostEndOfTurn = true;
            }
            break;

          case 'EagerEndOfTurn':
            // Medium-confidence turn end — log only for now.
            // Future: could be used for speculative LLM calls.
            logger.info('handleFluxMessage', 'Flux EagerEndOfTurn', {
              transcript: transcript.substring(0, 50),
              eotConfidence: data.end_of_turn_confidence
            });
            break;

          case 'TurnResumed':
            // User continued speaking after a pause — cancel any pending flush.
            // Emitted as interim so SpeechControlEngine cancels grace timers.
            this.suppressPostEndOfTurn = false;
            logger.info('handleFluxMessage', 'Flux TurnResumed', {
              transcript: transcript.substring(0, 50)
            });
            this.callbacks.onTranscript({
              type: 'transcript',
              transcript,
              confidence: avgConfidence,
              isFinal: false,
              speechFinal: false,
              start,
              duration,
              words
            });
            break;

          default:
            if (data.event) {
              logger.info('handleFluxMessage', `Flux TurnInfo event: ${data.event}`);
            }
            break;
        }
        break;
      }

      case 'Connected': {
        logger.info('handleFluxMessage', 'Flux connected', {
          requestId: data.request_id
        });
        break;
      }

      case 'Error': {
        const error = new Error(`Deepgram Flux error: ${data.description || 'Unknown'}`);
        logger.error('handleFluxMessage', error, { deepgramError: data });
        this.callbacks.onError(error);
        break;
      }

      default: {
        if (data.type) {
          logger.info('handleFluxMessage', `Flux message: ${data.type}`);
        }
        break;
      }
    }
  }

  // ============================================
  // Deduplication
  // ============================================

  /**
   * Guard against duplicate final transcripts.
   * Deepgram can occasionally send the same final transcript twice.
   */
  private isDuplicateFinal(transcript: string, start: number): boolean {
    if (transcript === this.lastFinalTranscript && Math.abs(start - this.lastFinalTimestamp) < 0.5) {
      logger.info('isDuplicateFinal', 'Duplicate final transcript filtered', {
        transcript: transcript.substring(0, 50)
      });
      return true;
    }
    return false;
  }

  // ============================================
  // KeepAlive
  // ============================================

  /**
   * Start sending KeepAlive messages to prevent Deepgram timeout.
   * Nova-2: sends JSON { type: 'KeepAlive' } messages.
   * Flux v2: KeepAlive JSON is rejected — send silent audio frames instead.
   * Flux drops the connection if no WebSocket data arrives within 60 seconds.
   */
  private startKeepAlive(): void {
    this.stopKeepAlive();

    const isFlux = (this.config.model || 'nova-2').startsWith('flux');

    if (isFlux) {
      // Flux v2 rejects KeepAlive JSON messages (only accepts CloseStream + audio).
      // Send a small silent audio frame every 8s to prevent the 60s ping timeout.
      // 160 bytes of silence = 10ms of 16kHz 16-bit PCM — inaudible, lightweight.
      const silentFrame = new Uint8Array(160); // all zeros = silence
      this.keepAliveTimer = setInterval(() => {
        if (this.ws && this._isConnected) {
          try {
            this.ws.send(silentFrame.buffer);
          } catch {
            // Connection may have dropped
          }
        }
      }, KEEPALIVE_INTERVAL_MS);
    } else {
      this.keepAliveTimer = setInterval(() => {
        if (this.ws && this._isConnected) {
          try {
            this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
          } catch {
            // Connection may have dropped
          }
        }
      }, KEEPALIVE_INTERVAL_MS);
    }
  }

  /**
   * Stop the KeepAlive timer.
   */
  private stopKeepAlive(): void {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  // ============================================
  // Reconnection
  // ============================================

  /**
   * Attempt to reconnect with exponential backoff.
   */
  private async attemptReconnect(): Promise<void> {
    if (this.isClosed || this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        logger.warn('attemptReconnect', 'Max reconnect attempts reached', {
          attempts: this.reconnectAttempts
        });
        this.callbacks.onError(new Error('Deepgram: max reconnect attempts reached'));
      }
      return;
    }

    this.reconnectAttempts++;
    const delay = RECONNECT_BASE_DELAY_MS * Math.pow(2, this.reconnectAttempts - 1);

    logger.info('attemptReconnect', `Reconnecting in ${delay}ms`, {
      attempt: this.reconnectAttempts,
      maxAttempts: MAX_RECONNECT_ATTEMPTS
    });

    await new Promise(resolve => setTimeout(resolve, delay));

    if (!this.isClosed) {
      await this.connect();
    }
  }

  // ============================================
  // URL Builder
  // ============================================

  /**
   * Build the Deepgram WebSocket URL with query parameters.
   * Flux uses /v2/listen with different params than nova-2's /v1/listen.
   */
  private buildUrl(): string {
    const model = this.config.model || 'nova-2';
    const isFlux = model.startsWith('flux');
    const base = isFlux ? DEEPGRAM_V2_BASE : DEEPGRAM_V1_BASE;

    const params = new URLSearchParams({ model });

    if (isFlux) {
      // Flux: minimal params — turn detection is semantic, not silence-based
      params.set('encoding', this.config.encoding);
      params.set('sample_rate', String(this.config.sampleRate));
      if (this.config.eotThreshold !== undefined) {
        params.set('eot_threshold', String(this.config.eotThreshold));
      }
      if (this.config.eagerEotThreshold !== undefined) {
        params.set('eager_eot_threshold', String(this.config.eagerEotThreshold));
      }
      if (this.config.eotTimeoutMs !== undefined) {
        params.set('eot_timeout_ms', String(this.config.eotTimeoutMs));
      }
    } else {
      // Nova-2: silence-based endpointing params
      params.set('encoding', this.config.encoding);
      params.set('sample_rate', String(this.config.sampleRate));
      params.set('channels', String(this.config.channels));
      params.set('interim_results', String(this.config.interimResults));
      params.set('punctuate', String(this.config.punctuate));
      params.set('smart_format', String(this.config.smartFormat));

      if (this.config.endpointing !== false) {
        params.set('endpointing', String(this.config.endpointing));
      }

      // utterance_end_ms: fires UtteranceEnd event after this many ms of silence.
      if (this.config.utteranceEndMs !== undefined) {
        params.set('utterance_end_ms', String(this.config.utteranceEndMs));
      }

      // vad_events: enables SpeechStarted events (useful for barge-in detection)
      if (this.config.vadEvents) {
        params.set('vad_events', 'true');
      }
    }

    return `${base}?${params.toString()}`;
  }
}
