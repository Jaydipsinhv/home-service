/**
 * OpenAI Voice Provider
 * Implementation of VoiceProvider for OpenAI Realtime API
 */

import { createLogger } from '../../../../utils/logger.js';
import {
  VoiceProvider,
  VoiceProviderConfig,
  VoiceSessionConfig,
  VoiceProviderCallbacks,
  TokenUsage,
  ProviderFunctionCall
} from '../types.js';

const FILE = 'features/call-session/providers/openai/openai-voice.provider.ts';
const logger = createLogger(FILE);

export class OpenAIVoiceProvider implements VoiceProvider {
  readonly providerType = 'openai' as const;
  readonly inputSampleRate = 24000;
  readonly outputSampleRate = 24000;

  private ws: WebSocket | null = null;
  private config: VoiceProviderConfig;
  private callbacks: VoiceProviderCallbacks | null = null;
  private sessionId: string;

  // State
  private currentResponseId: string | null = null;
  private isAISpeaking: boolean = false;
  private isCallEndRequested: boolean = false;
  private callEndReason: string | null = null;
  private capturedData: Record<string, any> = {};

  // Function-only response detection - tracks audio, text, and function calls per response
  private audioGeneratedInCurrentResponse: boolean = false;
  private textGeneratedInCurrentResponse: boolean = false;
  private textOnlyMode: boolean = false;
  private functionCallsInCurrentResponse: Array<{
    name: string;
    field?: string;
    callId: string;
  }> = [];

  // Response queue - prevents "conversation already has active response" errors
  private _isResponseInProgress: boolean = false;
  private pendingFunctionResults: Array<{ callId: string; result: any; options?: { instructions?: string } }> = [];
  private pendingResponses: Array<{ options: any; callSite?: string }> = [];
  
  // Retry tracking for failed responses
  private responseRetryCount: number = 0;
  private lastResponseOptions: any = null;
  private static readonly MAX_RESPONSE_RETRIES = 2;
  
  // ⏱️ LATENCY TIMING - tracks response latency
  private lastUserSpeechEndTime: number = 0;
  private lastTranscriptReceivedTime: number = 0;
  private lastResponseCreateTime: number = 0;
  private lastResponseCreatedTime: number = 0;
  private lastFirstAudioTime: number = 0;
  private lastPromptLength: number = 0;

  // Token tracking
  private tokenUsage: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    inputTokenDetails: { textTokens: 0, audioTokens: 0, cachedTokens: 0 },
    outputTokenDetails: { textTokens: 0, audioTokens: 0 }
  };

  constructor(config: VoiceProviderConfig) {
    this.config = config;
    this.sessionId = `openai-${Date.now()}`;
  }


  async connect(): Promise<WebSocket> {
    const model = this.config.model || 'gpt-4o-realtime-preview-2024-12-17';
    const url = `https://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`;

    logger.info('connect', 'Connecting to OpenAI Realtime API', { model });

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Upgrade': 'websocket',
        'Authorization': `Bearer ${this.config.apiKey}`,
        'OpenAI-Beta': 'realtime=v1'
      }
    });

    if (response.status !== 101) {
      const errorText = await response.text();
      logger.error('connect', new Error(`OpenAI connection failed: ${response.status}`), {
        status: response.status,
        errorText
      });
      throw new Error(`OpenAI connection failed: ${response.status} - ${errorText}`);
    }

    if (!response.webSocket) {
      throw new Error(`OpenAI did not accept websocket upgrade: ${response.status}`);
    }

    this.ws = response.webSocket;
    this.ws.accept();

    logger.success('connect', 'Connected to OpenAI', { model });
    return this.ws;
  }

  async configureSession(config: VoiceSessionConfig): Promise<void> {
    if (!this.ws) throw new Error('Not connected');

    // Determine VAD configuration:
    // - null: Explicitly disabled (Deepgram controls turns)
    // - enabled: false: Disabled via config
    // - Otherwise: Enable OpenAI's server_vad
    let turnDetection: any = null;

    if (config.vadConfig === null) {
      // Explicitly disabled - Deepgram is the sole turn controller
      turnDetection = null;
    } else if (config.vadConfig?.enabled === false) {
      // Disabled via enabled flag
      turnDetection = null;
    } else {
      // Enable OpenAI's VAD
      turnDetection = {
        type: 'server_vad',
        threshold: config.vadConfig?.speechThreshold || 0.65,
        prefix_padding_ms: config.vadConfig?.prefixPaddingMs || 300,
        silence_duration_ms: config.vadConfig?.silenceDurationMs || 900,
        create_response: config.vadConfig?.createResponse !== false
      };
    }

    logger.info('configureSession', 'Configuring OpenAI session', {
      voice: this.config.voice,
      temperature: config.temperature,
      toolsCount: config.tools?.length || 0,
      vadEnabled: turnDetection !== null
    });

    const sessionUpdate: any = {
      type: 'session.update',
      session: {
        modalities: ['text', 'audio'],
        instructions: config.systemPrompt,
        voice: this.config.voice || 'marin',
        input_audio_format: 'pcm16',
        output_audio_format: 'pcm16',
        input_audio_transcription: {
          model: 'whisper-1'
        },
        turn_detection: turnDetection,
        temperature: config.temperature || 0.6,  // OpenAI Realtime minimum is 0.6
        max_response_output_tokens: config.maxOutputTokens || 4096
      }
    };

    if (config.tools && config.tools.length > 0) {
      sessionUpdate.session.tools = config.tools;
      sessionUpdate.session.tool_choice = 'auto';
    }

    this.send(sessionUpdate);
    logger.success('configureSession', 'Session configured');
  }

  initMessageHandler(callbacks: VoiceProviderCallbacks): void {
    if (!this.ws) throw new Error('Not connected');

    this.callbacks = callbacks;

    this.ws.addEventListener('message', (event: MessageEvent) => {
      try {
        const message = JSON.parse(event.data as string);
        this.handleMessage(message);
      } catch (error) {
        logger.error('initMessageHandler', error as Error, { sessionId: this.sessionId });
        this.callbacks?.onError(error as Error);
      }
    });

    this.ws.addEventListener('error', (event) => {
      logger.error('initMessageHandler', new Error('WebSocket error'), { sessionId: this.sessionId });
      this.callbacks?.onError(new Error('OpenAI WebSocket error'));
    });

    logger.success('initMessageHandler', 'Message handler initialized', { sessionId: this.sessionId });
  }

  sendAudio(audioBase64: string): void {
    this.send({
      type: 'input_audio_buffer.append',
      audio: audioBase64
    });
  }

  /**
   * Commit the audio buffer - tells OpenAI the user is done speaking
   * This is important before creating responses after function calls
   */
  private commitAudioBuffer(): void {
    this.send({ type: 'input_audio_buffer.commit' });
  }

  sendFunctionResult(callId: string, result: any, options?: { instructions?: string; continuationType?: 'brief' | 'present' | 'silent'; lastCapturedContext?: string }): void {
    // CRITICAL FIX: Function outputs must be sent IMMEDIATELY
    // Function calls happen DURING a response (before response.done)
    // If we queue them, OpenAI waits for our output → deadlock!
    //
    // Flow: response.created → function_call → WE MUST REPLY → response.done
    //       ^-- _isResponseInProgress = true during this entire time
    //
    // So we ALWAYS send function output immediately, never queue it.
    this.sendFunctionResultInternal(callId, result, options);
  }

  private sendFunctionResultInternal(callId: string, result: any, options?: { instructions?: string; continuationType?: 'brief' | 'present' | 'silent'; lastCapturedContext?: string }): void {
    // STEP 1: Send the function output to OpenAI IMMEDIATELY
    // This is a REPLY to OpenAI's function call - it cannot be queued
    // IMPORTANT: Do NOT set a custom 'id' - let OpenAI generate it
    const functionOutput = {
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(result)
      }
    };
    this.send(functionOutput);

    // STEP 2: Request OpenAI to continue responding
    // CRITICAL FIX: Send response.create IMMEDIATELY after function output
    // The function output completes the current response cycle, so we need
    // a NEW response.create to get the audio continuation.
    //
    // We bypass the queue here because:
    // 1. The current response is waiting for our function output
    // 2. After we send output, we need to tell OpenAI to continue
    // 3. Queuing would cause 1-5 second delays

    // Per-step continuation strategy:
    // - 'silent': Action steps — do NOT send response.create, wait for action result
    // - 'brief': Data collection — enforce concise acknowledge + next question
    // - 'present': Presentations/confirmations — defer to step instructions for length
    const continuationType = options?.continuationType || 'brief';
    const instructionsText = options?.instructions || '';

    // For silent steps, do NOT send response.create
    // The action result handler will trigger the response after the action completes
    if (continuationType === 'silent') {
      return; // EXIT EARLY - do not send response.create
    }

    // Build continuation directive based on step type
    // 'brief' steps get conciseness enforcement to prevent verbose transitions
    // 'present' steps defer to step instructions (slot lists, confirmations need length)
    const outputType = this.textOnlyMode ? 'RESPONSE' : 'AUDIO OUTPUT';
    let continuationDirective: string;

    if (continuationType === 'present') {
      // Complex steps: slot_selection, final_confirmation
      // Defer entirely to step instructions — no brevity constraints
      if (this.textGeneratedInCurrentResponse) {
        continuationDirective = `
⚠️ ${outputType} REQUIRED — you MUST generate text output.
Follow the step instructions below.

`;
      } else {
        continuationDirective = `
⚠️ ${outputType} REQUIRED — you MUST generate text output.
Briefly acknowledge, then follow the step instructions below.
Do NOT remain silent.

`;
      }
    } else {
      // Brief steps: data collection — full_name, dob, phone, etc.
      // ALWAYS warmly acknowledge before asking the next question.
      // Without this, the agent sounds robotic — jumping straight to questions.
      const capturedRef = options?.lastCapturedContext;
      if (this.textGeneratedInCurrentResponse) {
        continuationDirective = `
⚠️ ${outputType} REQUIRED — you MUST generate text output.
Warmly transition${capturedRef ? ` from acknowledging ${capturedRef}` : ''} to the next question below. Keep it to 2 sentences.

`;
      } else {
        continuationDirective = `
⚠️ ${outputType} REQUIRED — you MUST generate text output.
FIRST, warmly acknowledge ${capturedRef || 'what the customer just shared'} (1 short sentence). THEN ask the next question.
Keep it to 2 sentences total. Do NOT remain silent.

`;
      }
    }

    // Prepend continuation directive to existing instructions
    const enhancedInstructions = instructionsText
      ? continuationDirective + instructionsText
      : '';

    // Clear stale queued responses before sending the function result's response.
    // When a function call advances the step (e.g., service_type → problem_description),
    // any queued responses are from older transcript fragments for the OLD step.
    // Letting them fire would collide with this response or ask the wrong question.
    if (this.pendingResponses.length > 0) {
      this.pendingResponses = [];
    }

    // The function-calling response is logically complete — it produced the function call,
    // we processed it, and sent the output back. Clear the "in progress" flag so the
    // follow-up response.create is sent immediately instead of being queued/dropped.
    // OpenAI will send response.done for the old response asynchronously, but we can
    // safely start a new response after sending conversation.item.create.
    if (this._isResponseInProgress) {
      this._isResponseInProgress = false;
      this.currentResponseId = null;
    }

    // Send directly, bypassing the queue - OpenAI expects this after function output
    // NOTE: response.create uses 'max_output_tokens', NOT 'max_response_output_tokens'
    // (session.update uses 'max_response_output_tokens' — different naming convention)
    //
    // Only apply token limit in text-only mode (ElevenLabs active).
    // In audio mode, 200 audio tokens ≈ 4 seconds of speech — too short for
    // phone/data readbacks + confirmation questions. Prompt instructions enforce brevity.
    this.sendResponseCreate(
      {
        instructions: enhancedInstructions || undefined,
        max_output_tokens: (continuationType === 'brief' && this.textOnlyMode) ? 200 : undefined
      },
      false,
      'sendFunctionResultInternal'
    );
  }
  
  private processPendingFunctionResults(): void {
    // NOTE: Function results are no longer queued (they're sent immediately)
    // This method exists for backward compatibility but should never have work to do
    if (this.pendingFunctionResults.length === 0) {
      return; // Expected - no logging needed
    }
    
    // If somehow there are pending results, process them (shouldn't happen)
    logger.warn('processPendingFunctionResults', '⚠️ Unexpected pending function results found', {
      sessionId: this.sessionId,
      pendingCount: this.pendingFunctionResults.length
    });
    
    const pending = this.pendingFunctionResults.shift();
    if (pending) {
      this.sendFunctionResultInternal(pending.callId, pending.result, pending.options);
    }
  }

  sendConversationItem(item: any): void {
    this.send({
      type: 'conversation.item.create',
      item: item
    });
  }

  /**
   * Update session instructions dynamically
   * This allows adding state context without replacing the session prompt for individual responses
   */
  updateSessionInstructions(instructions: string): void {
    if (!this.ws || this.ws.readyState !== 1) {
      logger.warn('updateSessionInstructions', 'Cannot update instructions - not connected');
      return;
    }
    this.send({
      type: 'session.update',
      session: {
        instructions: instructions
      }
    });
  }
  
  /**
   * Update session tools dynamically based on current orchestration step
   * LATENCY OPTIMIZATION: Reduces tools from 9 to 1-3, dramatically speeding up OpenAI's function decisions
   */
  updateSessionTools(tools: any[]): void {
    if (!this.ws || this.ws.readyState !== 1) {
      logger.warn('updateSessionTools', 'Cannot update tools - not connected');
      return;
    }
    
    this.send({
      type: 'session.update',
      session: {
        tools: tools
      }
    });
  }

  createResponse(options: any = {}, callSite: string = 'unknown'): void {
    // CRITICAL: Check if a response is already in progress
    // Queue the request if so, to prevent "conversation already has active response" errors
    if (this._isResponseInProgress) {
      logger.warn('createResponse', '⏸️ QUEUING response - one already in progress', {
        sessionId: this.sessionId,
        queueSize: this.pendingResponses.length + 1,
        hasInstructions: !!options.instructions,
        callSite
      });
      this.pendingResponses.push({ options, callSite });
      return;
    }
    
    this.sendResponseCreate(options, false, callSite);
  }
  
  private sendResponseCreate(options: any = {}, isRetry: boolean = false, callSite: string = 'unknown'): void {
    // Guard: prevent "already has active response" errors from OpenAI
    // sendFunctionResultInternal bypasses the queue (createResponse), so check here too.
    // Instead of dropping, queue the response so it fires after the active one completes.
    if (this._isResponseInProgress && callSite === 'sendFunctionResultInternal') {
      logger.warn('sendResponseCreate', '⏸️ Queuing function result response — one already in progress', {
        sessionId: this.sessionId,
        activeResponseId: this.currentResponseId?.substring(0, 20),
        callSite
      });
      this.pendingResponses.push({ options, callSite });
      return;
    }

    // ⏱️ LATENCY: Track when we send response.create
    this.lastResponseCreateTime = Date.now();
    this.lastPromptLength = options.instructions?.length || 0;
    const timeSinceSpeechEnd = this.lastUserSpeechEndTime > 0 
      ? this.lastResponseCreateTime - this.lastUserSpeechEndTime 
      : 0;
    const timeSinceTranscript = this.lastTranscriptReceivedTime > 0 
      ? this.lastResponseCreateTime - this.lastTranscriptReceivedTime 
      : 0;
    
    // Store options for potential retry (only on first attempt)
    if (!isRetry) {
      this.lastResponseOptions = options;
      this.responseRetryCount = 0;
    }
    
    const responsePayload: any = {
      modalities: this.textOnlyMode ? ['text'] : ['text', 'audio']
    };

    // Add per-response instructions if provided (overrides session instructions for this response)
    if (options.instructions) {
      responsePayload.instructions = options.instructions;
    }

    // Support tool_choice for forcing function calls (e.g., Deepgram wins in text-only mode)
    if (options.tool_choice) {
      responsePayload.tool_choice = options.tool_choice;
    }

    // Support per-response token limit (used by 'brief' continuation type as safety net)
    // NOTE: response.create uses 'max_output_tokens', NOT 'max_response_output_tokens'
    if (options.max_output_tokens) {
      responsePayload.max_output_tokens = options.max_output_tokens;
    }

    this.send({
      type: 'response.create',
      response: responsePayload
    });
  }

  cancelResponse(): void {
    if (!this._isResponseInProgress) {
      logger.info('cancelResponse', 'No active response to cancel, skipping', {
        sessionId: this.sessionId
      });
      return;
    }

    logger.info('cancelResponse', '🛑 Cancelling response — clearing state immediately', {
      sessionId: this.sessionId,
      cancelledResponseId: this.currentResponseId?.substring(0, 20),
      pendingResponsesDropped: this.pendingResponses.length
    });

    // Send cancel to OpenAI BEFORE clearing state (needs currentResponseId context for logging)
    this.send({ type: 'response.cancel' });

    // Clear response lifecycle state immediately — don't wait for response.done
    // response.done is NOT guaranteed after response.cancel (confirmed by OpenAI community)
    this.currentResponseId = null;
    this._isResponseInProgress = false;
    this.pendingResponses = [];

    // Reset per-response tracking
    this.audioGeneratedInCurrentResponse = false;
    this.textGeneratedInCurrentResponse = false;
    this.functionCallsInCurrentResponse = [];

    // Reset speaking state — barge-in means agent is no longer speaking
    if (this.isAISpeaking) {
      this.setAISpeaking(false);
    }
  }

  /**
   * Update VAD settings dynamically based on customer state
   * This allows adjusting response timing (silence_duration_ms) based on
   * whether the customer is anxious, confused, or distressed
   */
  updateVADSettings(config: Partial<{
    silenceDurationMs: number;
    speechThreshold: number;
    prefixPaddingMs: number;
  }>): void {
    if (!this.ws || this.ws.readyState !== 1) {
      logger.warn('updateVADSettings', 'Cannot update VAD - not connected');
      return;
    }

    const turnDetection: any = {
      type: 'server_vad'
    };

    if (config.silenceDurationMs !== undefined) {
      turnDetection.silence_duration_ms = config.silenceDurationMs;
    }
    if (config.speechThreshold !== undefined) {
      turnDetection.threshold = config.speechThreshold;
    }
    if (config.prefixPaddingMs !== undefined) {
      turnDetection.prefix_padding_ms = config.prefixPaddingMs;
    }

    this.send({
      type: 'session.update',
      session: {
        turn_detection: turnDetection
      }
    });
  }

  /**
   * Batch-update session tools and VAD settings in a single session.update.
   * Reduces WebSocket round-trips: 2 messages → 1.
   */
  updateSessionConfig(config: {
    tools?: any[];
    turnDetection?: Partial<{
      silenceDurationMs: number;
      speechThreshold: number;
      prefixPaddingMs: number;
    }>;
  }): void {
    if (!this.ws || this.ws.readyState !== 1) {
      logger.warn('updateSessionConfig', 'Cannot update session - not connected');
      return;
    }

    const session: any = {};

    if (config.tools) {
      session.tools = config.tools;
    }

    if (config.turnDetection) {
      const td: any = { type: 'server_vad' };
      if (config.turnDetection.silenceDurationMs !== undefined) {
        td.silence_duration_ms = config.turnDetection.silenceDurationMs;
      }
      if (config.turnDetection.speechThreshold !== undefined) {
        td.threshold = config.turnDetection.speechThreshold;
      }
      if (config.turnDetection.prefixPaddingMs !== undefined) {
        td.prefix_padding_ms = config.turnDetection.prefixPaddingMs;
      }
      session.turn_detection = td;
    }

    if (Object.keys(session).length > 0) {
      this.send({
        type: 'session.update',
        session
      });
    }
  }

  setTextOnlyMode(enabled: boolean): void {
    this.textOnlyMode = enabled;

    if (!this.ws || this.ws.readyState !== 1) {
      logger.warn('setTextOnlyMode', 'Cannot update modalities - not connected');
      return;
    }

    const modalities = enabled ? ['text'] : ['text', 'audio'];

    this.send({
      type: 'session.update',
      session: {
        modalities: modalities
      }
    });

    logger.info('setTextOnlyMode', `Switched to ${enabled ? 'text-only' : 'text+audio'} mode`);
  }

  getTokenUsage(): TokenUsage {
    return { ...this.tokenUsage };
  }

  /**
   * Get the latency for the last completed turn (speech end → first audio).
   * Returns null if timing data is unavailable (e.g., first turn, or ElevenLabs handled audio).
   */
  getLastTurnLatencyMs(): number | null {
    if (this.lastFirstAudioTime > 0 && this.lastUserSpeechEndTime > 0) {
      return this.lastFirstAudioTime - this.lastUserSpeechEndTime;
    }
    return null;
  }

  getCapturedData(): Record<string, any> {
    return { ...this.capturedData };
  }

  isConnected(): boolean {
    return this.ws?.readyState === 1;
  }

  /**
   * Check if a response is currently being generated
   * Used to prevent "conversation already has active response" errors
   */
  isResponseInProgress(): boolean {
    return this._isResponseInProgress;
  }

  close(): void {
    logger.info('close', 'Closing OpenAI connection', { sessionId: this.sessionId });

    if (this.ws && this.ws.readyState === 1) {
      try {
        this.ws.close();
      } catch (e) {
        // Ignore close errors
      }
    }

    this.ws = null;
    this.callbacks = null;
    this.isAISpeaking = false;
    this._isResponseInProgress = false;
    this.pendingFunctionResults = [];
    this.pendingResponses = [];
  }

  // ============================================
  // Private Methods
  // ============================================

  private handleMessage(message: any): void {
    const { type } = message;

    switch (type) {
      case 'session.created':
        this.callbacks?.onSessionReady?.();
        break;

      case 'session.updated':
        // This fires AFTER our session.update with the prompt is processed
        this.callbacks?.onSessionConfigured?.();
        break;

      case 'response.created': {
        // ⏱️ LATENCY: Track when OpenAI acknowledges response
        this.lastResponseCreatedTime = Date.now();
        const latencyToOpenAI = this.lastResponseCreateTime > 0
          ? this.lastResponseCreatedTime - this.lastResponseCreateTime
          : 0;
        const totalLatencySoFar = this.lastUserSpeechEndTime > 0
          ? this.lastResponseCreatedTime - this.lastUserSpeechEndTime
          : 0;

        logger.info('handleMessage', '⏱️ response.created latency', {
          sessionId: this.sessionId,
          responseId: message.response?.id,
          responseCreateToAck_ms: latencyToOpenAI,
          speechEndToAck_ms: totalLatencySoFar
        });

        this.currentResponseId = message.response.id;
        this._isResponseInProgress = true;

        // Reset function-only response tracking for new response
        this.audioGeneratedInCurrentResponse = false;
        this.textGeneratedInCurrentResponse = false;
        this.functionCallsInCurrentResponse = [];

        // Notify watchdog that response was created (but audio hasn't started yet)
        // This allows detection of "silent responses" where response.created happens but no audio follows
        this.callbacks?.onResponseCreated?.();
        break;
      }

      case 'response.audio.delta':
        this.handleAudioDelta(message);
        break;

      case 'response.audio.done':
        this.handleAudioDone(message);
        break;

      case 'response.function_call_arguments.done':
        this.handleFunctionCall(message);
        break;

      case 'response.done':
        this.handleResponseDone(message);
        break;

      case 'error':
        // Log ALL errors for debugging (including previously suppressed ones)
        logger.warn('handleMessage', '⚠️ OpenAI ERROR received', {
          sessionId: this.sessionId,
          code: message.error?.code,
          message: message.error?.message,
          type: message.error?.type,
          eventId: message.event_id
        });
        // Only propagate non-trivial errors to the error handler
        // Suppress known harmless errors:
        // - 'input_audio_buffer_commit_empty': committing an empty audio buffer (no-op)
        // - 'no active response found': cancel arrived after response already completed (race condition)
        const errorMsg = message.error?.message || '';
        const isHarmless = message.error?.code === 'input_audio_buffer_commit_empty'
          || errorMsg.includes('no active response');
        if (!isHarmless) {
          this.callbacks?.onError(new Error(errorMsg || 'OpenAI error'));
        }
        break;

      // User speech transcribed - pass to conversation state engine
      case 'conversation.item.input_audio_transcription.completed':
        if (message.transcript) {
          // ⏱️ LATENCY: Track when transcript arrives (TX)
          this.lastTranscriptReceivedTime = Date.now();
          this.callbacks?.onTranscript?.(message.transcript, 'user');
        }
        break;

      // AI response transcribed
      case 'response.audio_transcript.done':
        if (message.transcript) {
          this.callbacks?.onTranscript?.(message.transcript, 'assistant');
        }
        break;

      case 'conversation.item.created':
        // Silently handled - we use timeout-based response triggering
        break;

      // ⏱️ LATENCY: Track when user finishes speaking
      case 'input_audio_buffer.speech_stopped':
        this.lastUserSpeechEndTime = Date.now();
        logger.info('handleMessage', '⏱️ OpenAI VAD: speech stopped', {
          sessionId: this.sessionId,
          speechEndTime: this.lastUserSpeechEndTime
        });
        break;

      case 'input_audio_buffer.committed':
        logger.info('handleMessage', '⏱️ OpenAI: audio buffer committed', {
          sessionId: this.sessionId,
          timeSinceSpeechEnd_ms: this.lastUserSpeechEndTime > 0
            ? Date.now() - this.lastUserSpeechEndTime : 0
        });
        break;

      // Text streaming events (forwarded to ElevenLabs TTS when active)
      case 'response.text.delta':
        if (message.delta) {
          this.callbacks?.onTextDelta?.(message.delta);
        }
        break;

      case 'response.text.done':
        if (message.text) {
          this.textGeneratedInCurrentResponse = true;
          this.callbacks?.onTextDone?.(message.text);
          // In text-only mode, response.audio_transcript.done never fires.
          // Surface assistant transcript here for farewell detection + recording.
          if (this.textOnlyMode) {
            this.callbacks?.onTranscript?.(message.text, 'assistant');
          }
        }
        break;

      // Suppressed events - too noisy, not useful for debugging
      case 'input_audio_buffer.speech_started':
      case 'input_audio_buffer.cleared':
      case 'response.output_item.added':
      case 'response.output_item.done':
      case 'response.content_part.added':
      case 'response.content_part.done':
      case 'response.audio_transcript.delta':
      case 'response.function_call_arguments.delta':
      case 'rate_limits.updated':
        // Silently ignored
        break;

      default:
        // Don't log unhandled events - too noisy
        break;
    }
  }

  private handleAudioDelta(message: any): void {
    const audioBase64 = message.delta || message.audio;
    if (audioBase64) {
      // Track that audio was generated in this response (for function-only detection)
      this.audioGeneratedInCurrentResponse = true;

      // ⏱️ LATENCY: Track FIRST audio delta (when user actually hears response)
      if (!this.isAISpeaking && this.lastUserSpeechEndTime > 0) {
        this.lastFirstAudioTime = Date.now();
        const totalLatency = this.lastFirstAudioTime - this.lastUserSpeechEndTime;
        const ttsLatency = this.lastResponseCreatedTime > 0
          ? this.lastFirstAudioTime - this.lastResponseCreatedTime
          : 0;
        const t0t1 = this.lastResponseCreateTime - this.lastUserSpeechEndTime;
        const t1t2 = this.lastResponseCreatedTime - this.lastResponseCreateTime;
        const t1t3 = this.lastFirstAudioTime - this.lastResponseCreateTime;

        logger.info('handleAudioDelta', '⏱️ [LATENCY] End-to-end response timing', {
          sessionId: this.sessionId,
          totalLatency_ms: totalLatency,
          speechEndToResponseCreate_ms: t0t1,
          responseCreateToAck_ms: t1t2,
          responseCreateToFirstAudio_ms: t1t3,
          ttsLatency_ms: ttsLatency,
          promptLength: this.lastPromptLength
        });
      }
      
      this.setAISpeaking(true);
      this.callbacks?.onAudioReceived(audioBase64, this.outputSampleRate);
    }
  }

  private handleAudioDone(message: any): void {
    if (message.audio) {
      this.callbacks?.onAudioReceived(message.audio, this.outputSampleRate);
    }

    // Use currentResponseId (not message.response_id, which doesn't exist in
    // response.audio.done messages). This ensures handleMark() can match the
    // mark against the tracked response ID and properly call setAISpeaking(false).
    const markName = this.isCallEndRequested
      ? `farewell-${this.currentResponseId || Date.now()}`
      : `response-${this.currentResponseId || Date.now()}`;

    this.callbacks?.onMarkQueued?.(markName);
  }

  private handleResponseDone(message: any): void {
    const response = message.response || {};

    // GUARD 1: No active response — this response.done is stale
    // (e.g., arrived after cancelResponse() already cleared state)
    if (!this._isResponseInProgress) {
      logger.info('handleResponseDone', '🗑️ Ignoring stale response.done — no active response', {
        sessionId: this.sessionId,
        responseId: response.id?.substring(0, 20),
        status: response.status
      });
      return;
    }

    // GUARD 2: Response ID mismatch — this response.done belongs to a previous response,
    // but a NEW response has already started (cancelResponse cleared state, new response began)
    if (this.currentResponseId && response.id && response.id !== this.currentResponseId) {
      logger.info('handleResponseDone', '🗑️ Ignoring stale response.done — ID mismatch', {
        sessionId: this.sessionId,
        staleId: response.id?.substring(0, 20),
        activeId: this.currentResponseId?.substring(0, 20)
      });
      return;
    }

    // CHECK FOR FAILED RESPONSE - implement graceful retry
    if (response.status === 'failed') {
      const errorDetails = response.status_details?.error;
      const errorCode = errorDetails?.code || 'unknown_error';
      const errorMessage = errorDetails?.message || 'OpenAI response failed';
      
      logger.error('handleResponseDone', new Error('OpenAI response failed'), {
        sessionId: this.sessionId,
        errorCode,
        errorMessage,
        retryCount: this.responseRetryCount,
        maxRetries: OpenAIVoiceProvider.MAX_RESPONSE_RETRIES
      });
      
      // Reset state
      this.currentResponseId = null;
      this._isResponseInProgress = false;
      
      // Attempt retry if we haven't exceeded max retries
      if (this.responseRetryCount < OpenAIVoiceProvider.MAX_RESPONSE_RETRIES && this.lastResponseOptions) {
        this.responseRetryCount++;
        
        logger.info('handleResponseDone', '🔄 Retrying failed response', {
          sessionId: this.sessionId,
          attempt: this.responseRetryCount,
          maxRetries: OpenAIVoiceProvider.MAX_RESPONSE_RETRIES
        });
        
        // Notify browser we're retrying (no technical details)
        this.callbacks?.onConnectionIssue?.('retrying');
        
        // Retry after a short delay
        setTimeout(() => {
          if (this.isConnected() && this.lastResponseOptions) {
            this.sendResponseCreate(this.lastResponseOptions, true, 'retry');
          }
        }, 500);
        
        return; // Exit - don't process as success
      }
      
      // All retries failed - notify browser gracefully
      logger.error('handleResponseDone', new Error('All retries exhausted'), {
        sessionId: this.sessionId,
        errorCode
      });
      
      // Notify browser of failure (no technical details exposed)
      this.callbacks?.onConnectionIssue?.('failed');
      
      return; // Exit - don't process as success
    }

    // SUCCESS PATH - reset retry counter
    this.responseRetryCount = 0;

    // Log non-completed responses (cancelled by VAD barge-in, incomplete, etc.)
    const responseStatus = response.status || 'completed';
    if (responseStatus !== 'completed') {
      logger.warn('handleResponseDone', `⚠️ Response ended with status: ${responseStatus}`, {
        sessionId: this.sessionId,
        responseId: response.id?.substring(0, 20),
        status: responseStatus,
        statusDetails: response.status_details
      });

      // Reset speaking state for non-completed responses.
      // When a response is cancelled (e.g., barge-in) or incomplete,
      // response.audio.done may never fire → mark never queued →
      // setAISpeaking(false) never called → system frozen permanently.
      if (this.isAISpeaking) {
        logger.info('handleResponseDone', 'Resetting speaking state — response not completed, mark may never arrive', {
          sessionId: this.sessionId,
          status: responseStatus
        });
        this.setAISpeaking(false);
      }
    }

    if (message.response?.usage) {
      this.updateTokenUsage(message.response.usage);
    }

    // ============================================
    // FUNCTION-ONLY RESPONSE DETECTION
    // Detect when response completes with function calls but NO audio
    // This is a hallucination pattern - LLM called functions without speaking
    // ============================================
    if (responseStatus === 'completed') {
      // Functions to EXCLUDE from detection:
      // ALL functions that trigger sendFunctionResult which creates a follow-up response
      // Audio comes in the FOLLOW-UP response, not the current one
      const excludedFunctions = [
        // Terminal function - no audio expected
        'end_call',
        // Capture functions - all trigger follow-up responses via sendFunctionResult
        'capture_customer_data',
        'capture_greeting_data',
        'capture_slot_selection',
        'capture_confirmation_response',
        'capture_additional_help_response',
        'capture_additional_question',
        'capture_intent_change',
        'request_data_correction',
        // Action functions - all trigger follow-up responses with action results
        'get_availability',
        'create_job'
      ];
      const suspiciousFunctions = this.functionCallsInCurrentResponse
        .filter(fc => !excludedFunctions.includes(fc.name));

      const hadSuspiciousFunctionCalls = suspiciousFunctions.length > 0;
      const hadAudio = this.audioGeneratedInCurrentResponse;

      if (hadSuspiciousFunctionCalls && !hadAudio && !this.textGeneratedInCurrentResponse) {
        logger.warn('handleResponseDone', '🔇 FUNCTION-ONLY RESPONSE DETECTED', {
          sessionId: this.sessionId,
          responseId: response.id?.substring(0, 20),
          functionCalls: suspiciousFunctions.map(f => f.name),
          affectedFields: suspiciousFunctions.map(f => f.field).filter(Boolean)
        });

        this.callbacks?.onFunctionOnlyResponse?.({
          responseId: response.id || '',
          functionCalls: [...suspiciousFunctions],
          timestamp: Date.now()
        });
      }

      // Pure empty response detection
      // Catches responses that generated nothing at all (no text, no audio, no functions)
      const hadAnyFunctionCalls = this.functionCallsInCurrentResponse.length > 0;
      if (!hadAudio && !this.textGeneratedInCurrentResponse && !hadAnyFunctionCalls) {
        logger.warn('handleResponseDone', '🔇 EMPTY RESPONSE DETECTED - no text, no audio, no functions', {
          sessionId: this.sessionId,
          responseId: response.id?.substring(0, 20)
        });

        this.callbacks?.onEmptyResponse?.({
          responseId: response.id || '',
          timestamp: Date.now()
        });
      }
    }

    // Reset tracking for next response
    this.audioGeneratedInCurrentResponse = false;
    this.textGeneratedInCurrentResponse = false;
    this.functionCallsInCurrentResponse = [];

    this.callbacks?.onTurnComplete?.();
    this.currentResponseId = null;
    this._isResponseInProgress = false;
    
    // Process any queued function results IMMEDIATELY
    // No delay needed - OpenAI processes messages in order
    this.processPendingFunctionResults();
    
    // Process any queued response requests
    this.processPendingResponses();
  }
  
  private processPendingResponses(): void {
    if (this.pendingResponses.length === 0) {
      return;
    }
    if (this._isResponseInProgress) {
      logger.warn('processPendingResponses', '⏸️ Cannot process - response still in progress', {
        sessionId: this.sessionId,
        pendingCount: this.pendingResponses.length
      });
      return;
    }
    
    const pending = this.pendingResponses.shift();
    if (pending) {
      this.sendResponseCreate(pending.options, false, 'dequeued:' + (pending.callSite || 'queued_unknown'));
    }
  }

  private handleFunctionCall(message: any): void {
    const { name, call_id, arguments: argsString } = message;

    try {
      const args = JSON.parse(argsString);

      // Track function call for function-only response detection
      const field = this.extractFieldFromFunctionCall(name, args);
      this.functionCallsInCurrentResponse.push({
        name,
        callId: call_id,
        field
      });

      // Handle internal functions
      if (name === 'capture_customer_data') {
        this.handleCaptureData(args, call_id);
        return;
      }

      // NOTE: end_call is now handled through orchestration (not intercepted here)
      // This ensures proper tracking and farewell audio completion

      // External function call
      const call: ProviderFunctionCall = {
        callId: call_id,
        name: name,
        arguments: args
      };

      this.callbacks?.onFunctionCall(call).catch((error) => {
        logger.error('handleFunctionCall', error as Error, {
          sessionId: this.sessionId,
          function: name
        });
        this.callbacks?.onError(error as Error);
      });

    } catch (error) {
      logger.error('handleFunctionCall', error as Error, {
        sessionId: this.sessionId,
        message: 'Failed to parse function arguments'
      });
      this.callbacks?.onError(error as Error);
    }
  }

  private handleCaptureData(args: any, callId: string): void {
    const { field, value } = args;

    this.capturedData[field] = {
      value: value,
      captured_at: new Date().toISOString()
    };

    // Notify callback - the callback handler is responsible for sending the function result
    // This prevents double-sending which causes "conversation already has active response" errors
    this.callbacks?.onDataCaptured?.(field, value, callId);
  }

  /**
   * Extract the field name from a function call for rollback tracking
   * Used by function-only response detection to know what data to rollback
   */
  private extractFieldFromFunctionCall(name: string, args: any): string | undefined {
    if (name === 'capture_customer_data') return args.field;
    if (name === 'capture_slot_selection') return 'selected_slot';
    if (name === 'capture_confirmation_response') return 'confirmation_response';
    if (name === 'capture_greeting_data') return 'greeting';
    return undefined;
  }

  private handleEndCall(args: any, callId: string): void {
    const { reason } = args;

    logger.info('handleEndCall', `AI requested call end - Reason: ${reason}`, {
      sessionId: this.sessionId
    });

    this.isCallEndRequested = true;
    this.callEndReason = reason;

    // Notify callback - handles the actual call ending
    this.callbacks?.onCallEndRequested?.(reason);

    // IMPORTANT: Only acknowledge the function call, do NOT trigger a new response
    // The AI has already said goodbye, so we just confirm the end_call worked
    // Using send() directly instead of sendFunctionResult() to avoid triggering createResponse()
    this.send({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify({ success: true, message: 'Call ending' })
      }
    });
    // DO NOT call createResponse - no more speech needed after goodbye
  }

  private updateTokenUsage(usage: any): void {
    this.tokenUsage.inputTokens = usage.input_tokens || 0;
    this.tokenUsage.outputTokens += usage.output_tokens || 0;
    this.tokenUsage.totalTokens = this.tokenUsage.inputTokens + this.tokenUsage.outputTokens;

    if (usage.input_token_details) {
      this.tokenUsage.inputTokenDetails = {
        textTokens: usage.input_token_details.text_tokens || 0,
        audioTokens: usage.input_token_details.audio_tokens || 0,
        cachedTokens: usage.input_token_details.cached_tokens || 0
      };
    }

    if (usage.output_token_details) {
      this.tokenUsage.outputTokenDetails = {
        textTokens: (this.tokenUsage.outputTokenDetails?.textTokens || 0) + (usage.output_token_details.text_tokens || 0),
        audioTokens: (this.tokenUsage.outputTokenDetails?.audioTokens || 0) + (usage.output_token_details.audio_tokens || 0)
      };
    }
  }

  private setAISpeaking(speaking: boolean): void {
    if (this.isAISpeaking !== speaking) {
      this.isAISpeaking = speaking;
      this.callbacks?.onSpeakingStateChanged?.(speaking);
    }
  }

  private send(message: any): void {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(message));
    } else {
      logger.warn('send', 'Cannot send - WebSocket not open', {
        readyState: this.ws?.readyState
      });
    }
  }

  /**
   * Handle mark confirmation from browser.
   * Marks arrive when the browser finishes playing audio for a response.
   *
   * Stale mark handling:
   * When a function call triggers a continuation response, the old response's
   * mark may arrive after a new response.create has been sent. We check whether
   * the NEW response has already started producing audio:
   * - If YES → new audio is playing, don't reset speaking state (would cut mid-sentence)
   * - If NO  → the stale mark represents the ACTUAL end of all audio, accept it
   *
   * This prevents the dedup flag (transcriptProcessedForCurrentTurn) from getting
   * permanently stuck when marks are rejected while no new audio is playing.
   */
  handleMark(markName: string): void {
    if (markName && markName.startsWith('farewell-') && this.isCallEndRequested) {
      this.callbacks?.onCallEndRequested?.(this.callEndReason);
      this.isCallEndRequested = false;
      this.callEndReason = null;
      return;
    }

    if (markName && markName.startsWith('response-')) {
      const markResponseId = markName.substring('response-'.length);

      // Case 1: No current response tracked, or mark matches current response → normal completion
      if (!this.currentResponseId || markResponseId === this.currentResponseId) {
        this.setAISpeaking(false);
      }
      // Case 2: Stale mark, but new response has NOT started audio yet →
      // this mark represents the actual last audio played, safe to reset
      else if (!this.audioGeneratedInCurrentResponse) {
        logger.info('handleMark', '✅ Accepting stale mark — new response has no audio yet', {
          sessionId: this.sessionId,
          markResponseId: markResponseId.substring(0, 20),
          currentResponseId: this.currentResponseId.substring(0, 20)
        });
        this.setAISpeaking(false);
      }
      // Case 3: Stale mark AND new response already has audio → truly stale, ignore
      else {
        logger.info('handleMark', '⏭️ Ignoring stale mark — new response already has audio', {
          sessionId: this.sessionId,
          markResponseId: markResponseId.substring(0, 20),
          currentResponseId: this.currentResponseId.substring(0, 20)
        });
      }
    }
  }
}
