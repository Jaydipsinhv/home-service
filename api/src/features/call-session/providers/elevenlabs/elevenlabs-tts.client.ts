/**
 * ElevenLabs TTS Client
 *
 * Cloudflare-native WebSocket client for ElevenLabs' streaming text-to-speech API.
 * Handles connection lifecycle, text forwarding, and audio reception.
 *
 * This client is a SUPPLEMENTARY TTS provider:
 * - Receives text chunks from OpenAI Realtime API (via response.text.delta)
 * - Forwards text to ElevenLabs for audio generation
 * - Surfaces audio chunks back to the Durable Object for browser delivery
 * - Optional: system falls back to OpenAI TTS if ElevenLabs is unavailable
 *
 * Follows the same architectural pattern as DeepgramASRClient:
 * - Standalone client, not a VoiceProvider
 * - Wired directly into the Durable Object
 * - Optional via null-check pattern
 * - Non-fatal on connection failure
 */

import { createLogger } from '../../../../utils/logger.js';

const FILE = 'features/call-session/providers/elevenlabs/elevenlabs-tts.client.ts';
const logger = createLogger(FILE);

// ============================================
// Types
// ============================================

export interface ElevenLabsTTSConfig {
  apiKey: string;
  voiceId: string;
  modelId?: string;           // default: 'eleven_flash_v2_5'
  outputFormat?: string;      // default: 'pcm_24000'
  voiceSettings?: {
    stability?: number;       // 0-1, default 0.5
    similarityBoost?: number; // 0-1, default 0.75
    speed?: number;           // 0.5-2.0, default 1.0
  };
}

export interface ElevenLabsTTSCallbacks {
  /** Called when an audio chunk is received (base64-encoded PCM16) */
  onAudioReceived: (audioBase64: string) => void;
  /** Called when audio generation for the current utterance is complete */
  onGenerationComplete: () => void;
  /** Called on errors (non-fatal — system falls back to OpenAI TTS) */
  onError: (error: Error) => void;
}

// ============================================
// Constants
// ============================================

// Use https:// (not wss://) — Cloudflare Workers fetch() with 'Upgrade: websocket'
// header performs the protocol upgrade. Same pattern as DeepgramASRClient.
const ELEVENLABS_WS_BASE = 'https://api.elevenlabs.io/v1/text-to-speech';
// Max allowed by ElevenLabs is 180s. Default 20s is too short — the WebSocket sits idle
// whenever the customer is speaking, during function call chains, or during backend actions
// (lookup, booking). Any gap >20s triggers input_timeout_exceeded and kills the connection.
const INACTIVITY_TIMEOUT_S = 180;
const MAX_RECONNECT_ATTEMPTS = 3;
const RECONNECT_BASE_DELAY_MS = 500;

// ============================================
// ElevenLabs TTS Client
// ============================================

export class ElevenLabsTTSClient {
  private config: ElevenLabsTTSConfig;
  private callbacks: ElevenLabsTTSCallbacks;
  private ws: WebSocket | null = null;
  private _isConnected: boolean = false;
  private isClosed: boolean = false;
  private reconnectAttempts: number = 0;
  private hasReceivedAudio: boolean = false;
  private isReconnecting: boolean = false;
  private totalCharactersSent: number = 0;
  private flushed: boolean = false;
  private flushCompletionTimer: any = null;

  constructor(config: ElevenLabsTTSConfig, callbacks: ElevenLabsTTSCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  // ============================================
  // Static: One-shot REST Synthesis
  // ============================================

  /**
   * One-shot TTS via REST API (not WebSocket).
   * Used for pre-caching deterministic phrases (greeting, fillers).
   * Returns null on failure — caller handles fallback.
   *
   * @param config - API key, voice ID, model, text, and voice settings
   * @returns PCM 24kHz audio as ArrayBuffer, or null on failure
   */
  static async synthesize(config: {
    apiKey: string;
    voiceId: string;
    modelId?: string;
    text: string;
    voiceSettings?: { stability?: number; similarityBoost?: number };
  }): Promise<ArrayBuffer | null> {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${config.voiceId}`;
    const params = new URLSearchParams({ output_format: 'pcm_24000' });

    try {
      const response = await fetch(`${url}?${params.toString()}`, {
        method: 'POST',
        headers: {
          'xi-api-key': config.apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          text: config.text,
          model_id: config.modelId || 'eleven_flash_v2_5',
          voice_settings: {
            stability: config.voiceSettings?.stability ?? 0.5,
            similarity_boost: config.voiceSettings?.similarityBoost ?? 0.75
          }
        }),
        signal: AbortSignal.timeout(3000)
      });

      if (!response.ok) {
        logger.warn('synthesize', `REST synthesis failed: ${response.status} ${response.statusText}`, {
          voiceId: config.voiceId,
          textLength: config.text.length
        });
        return null;
      }

      const audio = await response.arrayBuffer();
      logger.info('synthesize', 'REST synthesis complete', {
        voiceId: config.voiceId,
        textLength: config.text.length,
        audioBytes: audio.byteLength
      });
      return audio;
    } catch (error) {
      logger.warn('synthesize', 'REST synthesis error', {
        error: error instanceof Error ? error.message : String(error),
        voiceId: config.voiceId
      });
      return null;
    }
  }

  // ============================================
  // Connection Lifecycle
  // ============================================

  /**
   * Connect to ElevenLabs streaming TTS API via Cloudflare-native fetch WebSocket upgrade.
   * After upgrade, sends the BOS (Beginning of Stream) initialization message
   * with API key in the message body (not headers).
   */
  async connect(): Promise<void> {
    if (this.isClosed) {
      logger.warn('connect', 'Client is closed, cannot reconnect');
      return;
    }

    const url = this.buildUrl();
    const modelId = this.config.modelId || 'eleven_flash_v2_5';

    logger.info('connect', 'Connecting to ElevenLabs TTS', {
      voiceId: this.config.voiceId,
      model: modelId,
      outputFormat: this.config.outputFormat || 'pcm_24000'
    });

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Upgrade': 'websocket'
        }
      });

      if (response.status !== 101) {
        const errorText = await response.text();
        throw new Error(`ElevenLabs connection failed: ${response.status} - ${errorText}`);
      }

      if (!response.webSocket) {
        throw new Error(`ElevenLabs did not accept websocket upgrade: ${response.status}`);
      }

      this.ws = response.webSocket;
      this.ws.accept();
      this._isConnected = true;
      this.reconnectAttempts = 0;
      this.hasReceivedAudio = false;

      this.initMessageHandler();
      this.sendBOS();

      logger.success('connect', 'Connected to ElevenLabs TTS');
    } catch (error) {
      logger.error('connect', error as Error);
      this._isConnected = false;
      this.callbacks.onError(error as Error);
      await this.attemptReconnect();

      // After all reconnect attempts exhausted, throw so caller can handle
      if (!this._isConnected) {
        throw new Error('ElevenLabs: failed to connect after retries');
      }
    }
  }

  /**
   * Send a text chunk to ElevenLabs for TTS.
   * Called from the onTextDelta callback when OpenAI streams text tokens.
   */
  sendText(text: string): void {
    if (!this.ws || !this._isConnected || this.ws.readyState !== 1) {
      return;
    }

    try {
      // Let chunk_length_schedule control generation timing.
      // Sending try_trigger_generation:true on every token caused choppy word-by-word audio.
      this.ws.send(JSON.stringify({
        text: text
      }));
      // Only count characters after successful send (avoids inflated billing on failed sends)
      this.totalCharactersSent += text.length;
    } catch (error) {
      // Don't log every failed send — would spam during disconnects
    }
  }

  /**
   * Get total characters sent to ElevenLabs for cost calculation.
   */
  getCharactersSent(): number {
    return this.totalCharactersSent;
  }

  /**
   * Get the number of reconnect attempts made during this session.
   * Used for performance metrics tracking.
   */
  getReconnectAttempts(): number {
    return this.reconnectAttempts;
  }

  /**
   * Flush remaining buffered text to force audio generation.
   * Called from the onTextDone callback when OpenAI finishes text for this response.
   */
  flush(): void {
    if (!this.ws || !this._isConnected || this.ws.readyState !== 1) {
      return;
    }

    try {
      this.ws.send(JSON.stringify({
        text: '',
        flush: true
      }));
      this.flushed = true;
      // Start flush completion timer immediately — if all audio was already generated
      // pre-flush (chunk_length_schedule triggered generation before flush), no post-flush
      // audio chunks will arrive to start the timer via resetFlushCompletionTimer.
      this.resetFlushCompletionTimer();
    } catch (error) {
      logger.warn('flush', 'Failed to send flush', { error: (error as Error).message });
    }
  }

  /**
   * Interrupt current audio generation (barge-in).
   * Closes the WebSocket immediately to stop generation, then reconnects
   * for the next utterance.
   */
  interrupt(): void {
    if (!this.ws) return;

    this.clearFlushCompletionTimer();
    this.flushed = false;
    logger.info('interrupt', 'Interrupting ElevenLabs TTS (barge-in)');

    try {
      this.ws.close(1000, 'Interrupted');
    } catch {
      // Ignore close errors
    }
    this.ws = null;
    this._isConnected = false;
    this.hasReceivedAudio = false;

    // Reconnect for next utterance (non-blocking)
    this.reconnectForNextUtterance();
  }

  /**
   * Gracefully close the ElevenLabs connection.
   * Sends EOS (End of Stream) message, then closes WebSocket.
   * Sets isClosed = true to prevent reconnection.
   */
  close(): void {
    this.clearFlushCompletionTimer();
    this.flushed = false;
    this.isClosed = true;
    this._isConnected = false;

    if (this.ws) {
      try {
        // Send EOS (End of Stream) for graceful shutdown
        this.ws.send(JSON.stringify({ text: '' }));
        this.ws.close(1000, 'Session ended');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }

    logger.info('close', 'ElevenLabs TTS client closed');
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
   * Parses ElevenLabs JSON responses for audio chunks and completion signals.
   */
  private initMessageHandler(): void {
    if (!this.ws) return;

    // Capture reference for stale connection detection.
    // When interrupt() closes old WS and reconnects, the old WS's close handler
    // fires asynchronously. Without this check, it would corrupt the new connection's
    // _isConnected state.
    const currentWs = this.ws;

    currentWs.addEventListener('message', (event: MessageEvent) => {
      if (this.ws !== currentWs) return; // Stale connection
      try {
        const data = JSON.parse(event.data as string);
        this.handleMessage(data);
      } catch (error) {
        logger.error('initMessageHandler', error as Error, { rawData: typeof event.data });
      }
    });

    currentWs.addEventListener('close', (event: CloseEvent) => {
      // Stale connection — interrupt() already replaced this.ws
      if (this.ws !== currentWs) {
        logger.info('initMessageHandler', 'Ignoring close from stale connection', {
          code: event.code,
          reason: event.reason
        });
        return;
      }

      const wasConnected = this._isConnected;
      this._isConnected = false;

      logger.info('initMessageHandler', 'ElevenLabs WebSocket closed', {
        code: event.code,
        reason: event.reason,
        wasConnected
      });

      // Attempt reconnect on unexpected close
      if (!this.isClosed && !this.isReconnecting) {
        this.attemptReconnect();
      }
    });

    currentWs.addEventListener('error', (event: Event) => {
      if (this.ws !== currentWs) return; // Stale connection
      const error = new Error('ElevenLabs WebSocket error');
      logger.error('initMessageHandler', error);
      this.callbacks.onError(error);
    });
  }

  /**
   * Handle ElevenLabs WebSocket messages.
   *
   * ElevenLabs sends:
   * - { audio: "<base64>", isFinal: false } — audio chunk
   * - { isFinal: true } — generation complete (may arrive WITH last audio chunk)
   * - { error: "..." } — error message
   *
   * IMPORTANT: For short responses, ElevenLabs may send the last audio chunk
   * AND isFinal: true in the SAME message. We must check isFinal AFTER
   * processing audio, not in an else-if chain.
   */
  private handleMessage(data: any): void {
    // Audio chunk — process first (may coexist with isFinal on last chunk)
    if (data.audio) {
      this.hasReceivedAudio = true;
      this.callbacks.onAudioReceived(data.audio);
      // After flush: start/reset a 3s timer — if no new audio or isFinal, force complete
      if (this.flushed) {
        this.resetFlushCompletionTimer();
      }
    }

    // Generation complete — check AFTER audio processing
    // For short responses, isFinal: true may arrive on the same message as the last audio chunk
    if (data.isFinal === true) {
      this.clearFlushCompletionTimer();
      this.flushed = false;
      logger.info('handleMessage', 'ElevenLabs generation complete', {
        hadAudio: this.hasReceivedAudio
      });
      this.hasReceivedAudio = false;
      this.callbacks.onGenerationComplete();
      return;
    }

    // Already handled audio-only message (isFinal: false or absent)
    if (data.audio) return;

    // Error from ElevenLabs
    if (data.error) {
      const errorMsg = typeof data.error === 'string' ? data.error : JSON.stringify(data.error);
      const error = new Error(`ElevenLabs error: ${errorMsg}`);
      logger.error('handleMessage', error);
      this.callbacks.onError(error);

      this._isConnected = false;

      // Non-retryable errors: reconnecting with the same credentials will always fail.
      // Shut down immediately — the DO's onError callback handles fallback to OpenAI TTS.
      const NON_RETRYABLE = ['invalid_api_key', 'quota_exceeded', 'unauthorized'];
      if (NON_RETRYABLE.some(e => errorMsg.includes(e))) {
        logger.warn('handleMessage', 'Non-retryable error — closing permanently', {
          errorType: errorMsg.substring(0, 50)
        });
        this.isClosed = true;
        return;
      }

      // Retryable errors (system_busy, input_timeout_exceeded): reconnect.
      logger.info('handleMessage', 'Retryable server error — reconnecting', {
        errorType: errorMsg.substring(0, 50)
      });
      this.ws = null;
      this.reconnectForNextUtterance();
      return;
    }

    // Alignment data (comes with audio chunks) — ignored
    // { normalizedAlignment: { ... } } — we don't need word timing
  }

  // ============================================
  // Flush Completion Safety Timer
  // ============================================

  /**
   * Reset the flush completion timer. Called on each post-flush audio chunk.
   * Without auto_mode, ElevenLabs never sends isFinal after flush (only after EOS).
   * Since we reuse the WebSocket across responses, we detect generation complete
   * by waiting for a short silence after the last post-flush audio chunk.
   * 500ms is safe — ElevenLabs audio chunks arrive in rapid succession (<50ms apart).
   */
  private resetFlushCompletionTimer(): void {
    this.clearFlushCompletionTimer();
    this.flushCompletionTimer = setTimeout(() => {
      if (this.hasReceivedAudio && this.flushed) {
        this.flushed = false;
        this.hasReceivedAudio = false;
        this.callbacks.onGenerationComplete();
      }
    }, 500);
  }

  private clearFlushCompletionTimer(): void {
    if (this.flushCompletionTimer) {
      clearTimeout(this.flushCompletionTimer);
      this.flushCompletionTimer = null;
    }
  }

  // ============================================
  // BOS (Beginning of Stream) Initialization
  // ============================================

  /**
   * Send the BOS (Beginning of Stream) initialization message.
   * This is the first message sent after WebSocket connection.
   * Contains API key, voice settings, and generation config.
   */
  private sendBOS(): void {
    if (!this.ws || !this._isConnected) return;

    const voiceSettings = this.config.voiceSettings || {};

    const bos: any = {
      text: ' ',
      voice_settings: {
        stability: voiceSettings.stability ?? 0.5,
        similarity_boost: voiceSettings.similarityBoost ?? 0.75
      },
      'xi-api-key': this.config.apiKey,
      generation_config: {
        chunk_length_schedule: [50, 75, 100, 150]
      }
    };

    // Add speed if specified (only supported on some models)
    if (voiceSettings.speed !== undefined && voiceSettings.speed !== 1.0) {
      bos.voice_settings.speed = voiceSettings.speed;
    }

    try {
      this.ws.send(JSON.stringify(bos));
      logger.info('sendBOS', 'BOS sent to ElevenLabs');
    } catch (error) {
      logger.error('sendBOS', error as Error);
    }
  }

  // ============================================
  // Reconnection
  // ============================================

  /**
   * Reconnect after barge-in interrupt.
   * Non-blocking — called from interrupt() so the system doesn't wait.
   */
  private reconnectForNextUtterance(): void {
    if (this.isClosed) return;

    this.isReconnecting = true;
    this.connect()
      .then(() => {
        this.isReconnecting = false;
      })
      .catch((error) => {
        this.isReconnecting = false;
        logger.warn('reconnectForNextUtterance', 'Failed to reconnect after interrupt', {
          error: (error as Error).message
        });
        // Non-fatal: system falls back to OpenAI TTS
      });
  }

  /**
   * Attempt to reconnect with exponential backoff.
   */
  private async attemptReconnect(): Promise<void> {
    if (this.isClosed || this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        logger.warn('attemptReconnect', 'Max reconnect attempts reached', {
          attempts: this.reconnectAttempts
        });
        this.callbacks.onError(new Error('ElevenLabs: max reconnect attempts reached'));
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
   * Build the ElevenLabs WebSocket URL with query parameters.
   */
  private buildUrl(): string {
    const voiceId = this.config.voiceId;
    const modelId = this.config.modelId || 'eleven_flash_v2_5';
    const outputFormat = this.config.outputFormat || 'pcm_24000';

    const params = new URLSearchParams({
      model_id: modelId,
      output_format: outputFormat,
      inactivity_timeout: String(INACTIVITY_TIMEOUT_S)
      // auto_mode removed — caused choppy audio with token-by-token streaming from OpenAI.
      // Relying on chunk_length_schedule [50,100,150,200] + flush() for generation control.
    });

    return `${ELEVENLABS_WS_BASE}/${voiceId}/stream-input?${params.toString()}`;
  }
}
