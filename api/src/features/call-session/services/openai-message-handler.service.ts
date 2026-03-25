import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/call-session/services/openai-message-handler.service.ts';
const logger = createLogger(FILE);

interface MessageHandlerCallbacks {
  onAudioReceived?: (audioBase64: string) => void;
  onCallEndRequested?: (reason: string | null) => void;
  onAISpeakingStateChanged?: (speaking: boolean) => void;
  onMarkQueued?: (markName: string) => void;
  onDataCaptured?: (field: string, value: string, callId: string) => void | Promise<void>;
  onFunctionCall?: (name: string, args: any, callId: string) => void | Promise<void>;
  onError?: (error: any) => void;
}

interface MessageHandlerOptions {
  enableTokenTracking?: boolean;
  enableDataCapture?: boolean;
}

/**
 * OpenAI Message Handler Service
 * Processes OpenAI Realtime API messages for web calls
 */
export class OpenAIMessageHandlerService {
  private sessionId: string;
  private onAudioReceived: (audioBase64: string) => void;
  private onCallEndRequested: (reason: string | null) => void;
  private onAISpeakingStateChanged: (speaking: boolean) => void;
  private onMarkQueued: (markName: string) => void;
  private onDataCaptured: (field: string, value: string, callId: string) => void | Promise<void>;
  private onFunctionCall: (name: string, args: any, callId: string) => void | Promise<void>;
  private onError: (error: any) => void;
  private enableTokenTracking: boolean;
  private enableDataCapture: boolean;
  private currentResponseId: string | null;
  private isAISpeaking: boolean;
  private openaiWs: WebSocket | null;
  private isCallEndRequested: boolean;
  private callEndReason: string | null;
  private capturedData: Record<string, any>;
  private tokenUsage: any;

  constructor(sessionId: string, callbacks: MessageHandlerCallbacks = {}, options: MessageHandlerOptions = {}) {
    this.sessionId = sessionId;

    // Event callbacks
    this.onAudioReceived = callbacks.onAudioReceived || (() => {});
    this.onCallEndRequested = callbacks.onCallEndRequested || (() => {});
    this.onAISpeakingStateChanged = callbacks.onAISpeakingStateChanged || (() => {});
    this.onMarkQueued = callbacks.onMarkQueued || (() => {});
    this.onDataCaptured = callbacks.onDataCaptured || (() => {});
    this.onFunctionCall = callbacks.onFunctionCall || (() => {});
    this.onError = callbacks.onError || (() => {});

    // Configuration
    this.enableTokenTracking = options.enableTokenTracking !== false;
    this.enableDataCapture = options.enableDataCapture !== false;

    // State
    this.currentResponseId = null;
    this.isAISpeaking = false;
    this.openaiWs = null;
    this.isCallEndRequested = false;
    this.callEndReason = null;

    // Data storage
    this.capturedData = {};
    this.tokenUsage = this.enableTokenTracking ? {
      total_tokens: 0,
      input_tokens: 0,
      output_tokens: 0,
      input_token_details: { text_tokens: 0, audio_tokens: 0, cached_tokens: 0 },
      output_token_details: { text_tokens: 0, audio_tokens: 0 }
    } : null;
  }

  /**
   * Initialize message handler with OpenAI WebSocket
   */
  init(ws: WebSocket): void {
    this.openaiWs = ws;

    ws.addEventListener('message', (event: MessageEvent) => {
      try {
        const message = JSON.parse(event.data as string);
        this.handleMessage(message);
      } catch (error) {
        logger.error('init', error as Error, { message: 'Failed to parse OpenAI message', sessionId: this.sessionId });
        this.onError(error);
      }
    });

    ws.addEventListener('error', (error: Event) => {
      logger.error('init', error as any, { message: 'OpenAI WebSocket error', sessionId: this.sessionId });
      this.onError(error);
    });

    logger.success('init', 'OpenAI message handler initialized', { sessionId: this.sessionId });
  }

  /**
   * Handle incoming message from OpenAI
   */
  handleMessage(message: any): void {
    const { type } = message;

    // Log ALL messages from OpenAI for debugging (except audio deltas which are too frequent)
    if (type !== 'response.audio.delta' && type !== 'input_audio_buffer.speech_started' && type !== 'input_audio_buffer.speech_stopped') {
      logger.info('handleMessage', `📥 OpenAI: ${type}`, {
        sessionId: this.sessionId,
        type,
        responseId: message.response?.id || message.response_id || null
      });
    }

    switch (type) {
      case 'session.created':
      case 'session.updated':
        break;

      case 'input_audio_buffer.speech_started':
        logger.info('handleMessage', '🗣️ User started speaking', { sessionId: this.sessionId });
        break;

      case 'input_audio_buffer.speech_stopped':
        logger.info('handleMessage', '🤫 User stopped speaking', { sessionId: this.sessionId });
        break;

      case 'input_audio_buffer.committed':
        logger.info('handleMessage', '✅ Audio buffer committed to OpenAI', { sessionId: this.sessionId });
        break;

      case 'conversation.item.created':
        logger.info('handleMessage', '💬 Conversation item created', {
          sessionId: this.sessionId,
          itemType: message.item?.type,
          itemRole: message.item?.role
        });
        break;

      case 'response.created':
        this.currentResponseId = message.response.id;
        logger.info('handleMessage', '🤖 AI response started', {
          sessionId: this.sessionId,
          responseId: this.currentResponseId,
          status: message.response?.status
        });
        break;

      case 'response.output_item.added':
        logger.info('handleMessage', '➕ Output item added', {
          sessionId: this.sessionId,
          itemType: message.item?.type,
          itemId: message.item?.id
        });
        break;

      case 'response.output_item.done':
        logger.info('handleMessage', '✔️ Output item done', {
          sessionId: this.sessionId,
          itemType: message.item?.type,
          itemId: message.item?.id
        });
        break;

      case 'response.content_part.added':
        logger.info('handleMessage', '📎 Content part added', {
          sessionId: this.sessionId,
          partType: message.part?.type
        });
        break;

      // Transcript and content events - informational, no action needed
      case 'response.audio_transcript.delta':
      case 'response.audio_transcript.done':
      case 'response.content_part.done':
      case 'response.text.delta':
      case 'response.text.done':
      case 'rate_limits.updated':
      case 'conversation.item.input_audio_transcription.completed':
      case 'input_audio_buffer.cleared':
        // These are normal OpenAI events - no action required
        break;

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
        if (message.error?.code === 'input_audio_buffer_commit_empty') {
          break; // Ignore during cleanup
        }
        logger.error('handleMessage', message.error, { sessionId: this.sessionId });
        this.onError(message.error);
        break;

      default:
        // Log any unhandled message types
        logger.info('handleMessage', `⚠️ Unhandled message type: ${type}`, { sessionId: this.sessionId });
        break;
    }
  }

  /**
   * Handle audio delta from OpenAI
   */
  handleAudioDelta(message: any): void {
    const audioBase64 = message.delta || message.audio;
    if (audioBase64) {
      this.setAISpeaking(true);
      this.onAudioReceived(audioBase64);
    }
  }

  /**
   * Handle audio done event
   */
  handleAudioDone(message: any): void {
    if (message.audio) {
      this.onAudioReceived(message.audio);
    }

    // Queue mark after audio
    const markName = this.isCallEndRequested
      ? `farewell-${message.response_id || Date.now()}`
      : `response-${message.response_id || Date.now()}`;

    this.onMarkQueued(markName);
  }

  /**
   * Handle response done event
   */
  handleResponseDone(message: any): void {
    const response = message.response || {};
    
    // Log full response details to debug empty responses
    logger.info('handleResponseDone', '🏁 Response completed', {
      sessionId: this.sessionId,
      responseId: response.id,
      status: response.status,
      statusDetails: response.status_details,
      outputCount: response.output?.length || 0,
      outputTypes: response.output?.map((o: any) => o.type) || [],
      hasAudio: response.output?.some((o: any) => o.type === 'audio') || false,
      hasFunctionCall: response.output?.some((o: any) => o.type === 'function_call') || false
    });

    // If response has no output, log warning
    if (!response.output || response.output.length === 0) {
      logger.warn('handleResponseDone', '⚠️ EMPTY RESPONSE - No output from OpenAI!', {
        sessionId: this.sessionId,
        responseId: response.id,
        status: response.status,
        fullResponse: JSON.stringify(response).substring(0, 500) // Log first 500 chars
      });
    }

    if (this.enableTokenTracking && message.response?.usage) {
      this.handleTokenUsage(message.response.usage);
    }
    this.currentResponseId = null;
  }

  /**
   * Handle token usage
   */
  handleTokenUsage(usage: any): void {
    if (!this.enableTokenTracking) return;

    this.tokenUsage.input_tokens = usage.input_tokens || 0;
    this.tokenUsage.output_tokens += usage.output_tokens || 0;
    this.tokenUsage.total_tokens = this.tokenUsage.input_tokens + this.tokenUsage.output_tokens;

    if (usage.input_token_details) {
      this.tokenUsage.input_token_details.text_tokens = usage.input_token_details.text_tokens || 0;
      this.tokenUsage.input_token_details.audio_tokens = usage.input_token_details.audio_tokens || 0;
      this.tokenUsage.input_token_details.cached_tokens = usage.input_token_details.cached_tokens || 0;
    }

    if (usage.output_token_details) {
      this.tokenUsage.output_token_details.text_tokens += usage.output_token_details.text_tokens || 0;
      this.tokenUsage.output_token_details.audio_tokens += usage.output_token_details.audio_tokens || 0;
    }
  }

  /**
   * Set AI speaking state
   */
  setAISpeaking(speaking: boolean): void {
    if (this.isAISpeaking !== speaking) {
      this.isAISpeaking = speaking;
      this.onAISpeakingStateChanged(speaking);
    }
  }

  /**
   * Handle function call from OpenAI
   * IMPROVED: Now properly handles async callbacks and catches errors to prevent silent failures
   */
  handleFunctionCall(message: any): void {
    const { name, call_id, arguments: argsString } = message;

    try {
      const args = JSON.parse(argsString);

      logger.info('handleFunctionCall', 'Function call received', {
        sessionId: this.sessionId,
        function: name,
        callId: call_id
      });

      // Wrap async callback execution to catch errors
      const executeCallback = async () => {
        if (name === 'capture_customer_data') {
          this.handleCaptureData(args, call_id);
        } else if (name === 'end_call') {
          this.handleEndCall(args, call_id);
        } else {
          // All other functions go through onFunctionCall
          await this.onFunctionCall(name, args, call_id);
        }
      };

      // Execute and catch any async errors
      executeCallback().catch((error) => {
        logger.error('handleFunctionCall', error as Error, { 
          sessionId: this.sessionId,
          function: name,
          callId: call_id,
          message: 'Async callback failed - OpenAI may be waiting for response'
        });
        this.onError(error);
      });

    } catch (error) {
      logger.error('handleFunctionCall', error as Error, { 
        sessionId: this.sessionId,
        message: 'Failed to parse function arguments'
      });
      this.onError(error);
    }
  }

  /**
   * Handle capture_customer_data tool call
   */
  handleCaptureData(args: any, callId: string): void {
    const { field, value } = args;

    if (this.enableDataCapture) {
      this.capturedData[field] = {
        value: value,
        captured_at: new Date().toISOString()
      };
    }

    this.onDataCaptured(field, value, callId);
  }

  /**
   * Handle end_call tool call
   * CRITICAL FIX: Now delegates to onFunctionCall so a response is sent back to OpenAI
   * Previously this just set flags and never responded, causing OpenAI to wait forever
   */
  handleEndCall(args: any, callId: string): void {
    const { reason } = args;

    logger.info('handleEndCall', `AI requested call end - Reason: ${reason}`, {
      sessionId: this.sessionId
    });

    // Set flags for farewell message handling
    this.isCallEndRequested = true;
    this.callEndReason = reason;

    // CRITICAL: Delegate to onFunctionCall so a response is sent back to OpenAI
    // Without this, OpenAI waits forever for function output and the call gets stuck
    this.onFunctionCall('end_call', args, callId);
  }

  /**
   * Handle mark confirmation from browser
   */
  handleMark(markName: string): void {
    logger.info('handleMark', 'Mark received', { markName, sessionId: this.sessionId });

    if (markName && markName.startsWith('farewell-') && this.isCallEndRequested) {
      if (this.onCallEndRequested) {
        this.onCallEndRequested(this.callEndReason);
      }
      this.isCallEndRequested = false;
      this.callEndReason = null;
      return;
    }

    if (markName && markName.startsWith('response-')) {
      this.setAISpeaking(false);
    }
  }

  /**
   * Get captured data
   */
  getCapturedData(): Record<string, any> {
    return { ...this.capturedData };
  }

  /**
   * Get token usage
   */
  getTokenUsage(): any {
    return this.enableTokenTracking ? { ...this.tokenUsage } : null;
  }

  /**
   * Close handler
   */
  close(): void {
    logger.info('close', 'Closing OpenAI message handler', { sessionId: this.sessionId });

    try {
      // CRITICAL FIX: Use numeric constant instead of WebSocket.OPEN
      if (this.openaiWs && this.openaiWs.readyState === 1) { // 1 = OPEN
        this.openaiWs.close();
      }
    } catch (_e) { /* ignore */ }

    this.openaiWs = null;
    this.isAISpeaking = false;
  }
}

