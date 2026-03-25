/**
 * Gemini Voice Provider
 * Implementation of VoiceProvider for Google Gemini Live API
 */

import { createLogger } from '../../../../utils/logger.js';
import { AudioResampler } from '../audio-resampler.js';
import {
  VoiceProvider,
  VoiceProviderConfig,
  VoiceSessionConfig,
  VoiceProviderCallbacks,
  TokenUsage,
  ProviderFunctionCall,
  ProviderTool
} from '../types.js';

const FILE = 'features/call-session/providers/gemini/gemini-voice.provider.ts';
const logger = createLogger(FILE);

export class GeminiVoiceProvider implements VoiceProvider {
  readonly providerType = 'gemini' as const;
  readonly inputSampleRate = 16000;
  readonly outputSampleRate = 24000;

  private ws: WebSocket | null = null;
  private config: VoiceProviderConfig;
  private callbacks: VoiceProviderCallbacks | null = null;
  private sessionConfig: VoiceSessionConfig | null = null;

  private isAISpeaking: boolean = false;
  private isCallEndRequested: boolean = false;
  private callEndReason: string | null = null;
  private capturedData: Record<string, any> = {};

  private tokenUsage: TokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0
  };

  constructor(config: VoiceProviderConfig) {
    this.config = config;
  }

  async connect(): Promise<WebSocket> {
    const model = this.config.model || 'gemini-2.5-flash-native-audio-preview-12-2025';
    const url = `https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${this.config.apiKey}`;

    try {
      const response = await fetch(url, {
        headers: { 'Upgrade': 'websocket' },
      });

      const ws = response.webSocket;
      if (!ws) {
        const errorText = await response.text().catch(() => 'No error text');
        throw new Error(`Gemini did not accept WebSocket: ${response.status} - ${errorText.substring(0, 200)}`);
      }

      ws.accept();
      this.ws = ws;
      logger.success('connect', 'Connected to Gemini', { model });
      return ws;

    } catch (error) {
      logger.error('connect', error as Error, { model });
      throw error;
    }
  }

  async configureSession(config: VoiceSessionConfig): Promise<void> {
    if (!this.ws) throw new Error('Not connected');

    this.sessionConfig = config;

    const setupMessage = {
      setup: {
        model: `models/${this.config.model || 'gemini-2.5-flash-native-audio-preview-12-2025'}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          temperature: config.temperature || 0.8,
          maxOutputTokens: config.maxOutputTokens || 4096,
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: this.config.voice || 'Kore'
              }
            }
          }
        },
        systemInstruction: {
          parts: [{
            text: this.buildSystemPrompt(config.systemPrompt)
          }]
        },
        tools: this.buildGeminiTools(config.tools),
        realtimeInputConfig: this.buildRealtimeInputConfig(config)
      }
    };

    this.send(setupMessage);
  }

  initMessageHandler(callbacks: VoiceProviderCallbacks): void {
    if (!this.ws) throw new Error('Not connected');

    this.callbacks = callbacks;

    this.ws.addEventListener('message', (event: MessageEvent) => {
      try {
        let messageText: string;
        if (event.data instanceof ArrayBuffer) {
          messageText = new TextDecoder().decode(event.data);
        } else {
          messageText = event.data as string;
        }
        const message = JSON.parse(messageText);
        this.handleMessage(message);
      } catch (error) {
        logger.error('message', error as Error);
        this.callbacks?.onError(error as Error);
      }
    });

    this.ws.addEventListener('error', () => {
      this.callbacks?.onError(new Error('Gemini WebSocket error'));
    });

    this.ws.addEventListener('close', (event: CloseEvent) => {
      if (event.code !== 1000) {
        logger.warn('close', 'WebSocket closed', { code: event.code, reason: event.reason });
      }
    });
  }

  sendAudio(audioBase64: string): void {
    // Don't send user audio while AI is speaking
    if (this.isAISpeaking) return;

    const resampled = AudioResampler.downsampleTo16k(audioBase64);

    this.send({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm;rate=16000',
          data: resampled
        }
      }
    });
  }

  sendFunctionResult(callId: string, result: any, _options?: { instructions?: string; continuationType?: 'brief' | 'present' | 'silent'; lastCapturedContext?: string }): void {
    // Note: Gemini doesn't support per-response instructions like OpenAI, so options is ignored
    this.send({
      toolResponse: {
        functionResponses: [{
          id: callId,
          response: result
        }]
      }
    });
  }

  sendConversationItem(_item: any): void {
    // Not directly supported in Gemini
  }

  createResponse(options?: any): void {
    // Send text prompt to trigger initial greeting
    this.send({
      clientContent: {
        turns: [{
          role: 'user',
          parts: [{ text: '[Call connected - greet the caller]' }]
        }],
        turnComplete: true
      }
    });
  }

  cancelResponse(): void {
    this.send({
      realtimeInput: {
        activityEnd: {}
      }
    });
  }

  getTokenUsage(): TokenUsage {
    return { ...this.tokenUsage };
  }

  getCapturedData(): Record<string, any> {
    return { ...this.capturedData };
  }

  isConnected(): boolean {
    return this.ws?.readyState === 1;
  }

  close(): void {
    if (this.ws && this.ws.readyState === 1) {
      try { this.ws.close(); } catch (e) { /* ignore */ }
    }
    this.ws = null;
    this.callbacks = null;
    this.isAISpeaking = false;
  }

  // ============================================
  // Private Methods
  // ============================================

  private buildSystemPrompt(basePrompt: string): string {
    const voiceStyle = `

[Voice Style: Speak in a warm, friendly, and professional tone. Use natural pacing with appropriate pauses. Sound like a helpful service coordinator who genuinely cares about helping customers.]`;

    return basePrompt + voiceStyle;
  }

  private buildGeminiTools(tools?: ProviderTool[]): any[] | undefined {
    if (!tools || tools.length === 0) return undefined;

    return [{
      functionDeclarations: tools.map(tool => ({
        name: tool.name,
        description: tool.description,
        parameters: this.convertToGeminiSchema(tool.parameters)
      }))
    }];
  }

  private convertToGeminiSchema(params: any): any {
    const typeMap: Record<string, string> = {
      'string': 'STRING',
      'number': 'NUMBER',
      'integer': 'INTEGER',
      'boolean': 'BOOLEAN',
      'array': 'ARRAY',
      'object': 'OBJECT'
    };

    const convertProperty = (prop: any): any => {
      const result: any = {
        type: typeMap[prop.type] || 'STRING'
      };

      if (prop.description) result.description = prop.description;
      if (prop.enum) result.enum = prop.enum;
      if (prop.items) result.items = convertProperty(prop.items);

      if (prop.properties) {
        result.properties = {};
        for (const [key, value] of Object.entries(prop.properties)) {
          result.properties[key] = convertProperty(value);
        }
      }

      return result;
    };

    return {
      type: 'OBJECT',
      properties: Object.entries(params.properties || {}).reduce((acc, [key, value]) => {
        acc[key] = convertProperty(value);
        return acc;
      }, {} as Record<string, any>),
      required: params.required || []
    };
  }

  private buildRealtimeInputConfig(config: VoiceSessionConfig): any {
    if (config.vadConfig?.enabled === false) {
      return { automaticActivityDetection: { disabled: true } };
    }

    return {
      automaticActivityDetection: {
        startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
        endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
        prefixPaddingMs: config.vadConfig?.prefixPaddingMs || 300,
        silenceDurationMs: config.vadConfig?.silenceDurationMs || 800
      },
      activityHandling: 'START_OF_ACTIVITY_INTERRUPTS'
    };
  }

  private handleMessage(message: any): void {
    if (message.setupComplete) {
      this.callbacks?.onSessionReady?.();
      return;
    }

    if (message.toolCall?.functionCalls) {
      for (const fc of message.toolCall.functionCalls) {
        this.handleFunctionCall(fc);
      }
      return;
    }

    if (message.serverContent) {
      this.handleServerContent(message.serverContent);
      return;
    }

    if (message.usageMetadata) {
      this.tokenUsage.inputTokens = message.usageMetadata.promptTokenCount || 0;
      this.tokenUsage.outputTokens = message.usageMetadata.candidatesTokenCount || 0;
      this.tokenUsage.totalTokens = message.usageMetadata.totalTokenCount || 0;
      return;
    }

    if (message.error) {
      logger.error('message', new Error(message.error.message), { code: message.error.code });
      this.callbacks?.onError(new Error(message.error.message || 'Gemini error'));
    }
  }

  private handleServerContent(content: any): void {
    if (content.modelTurn?.parts) {
      for (const part of content.modelTurn.parts) {
        if (part.inlineData?.mimeType?.startsWith('audio/')) {
          this.setAISpeaking(true);
          this.callbacks?.onAudioReceived(part.inlineData.data, this.outputSampleRate);
        }
        if (part.text) {
          this.callbacks?.onTranscript?.(part.text, 'assistant');
        }
      }
    }

    if (content.turnComplete) {
      this.setAISpeaking(false);
      this.callbacks?.onTurnComplete?.();

      const markName = this.isCallEndRequested
        ? `farewell-${Date.now()}`
        : `response-${Date.now()}`;
      this.callbacks?.onMarkQueued?.(markName);
    }

    if (content.interrupted) {
      this.setAISpeaking(false);
    }
  }

  private handleFunctionCall(fc: any): void {
    const name = fc.name;
    const args = fc.args || {};
    const callId = fc.id;

    if (name === 'capture_customer_data') {
      this.handleCaptureData(args, callId);
      return;
    }

    if (name === 'end_call') {
      this.handleEndCall(args, callId);
      return;
    }

    const call: ProviderFunctionCall = {
      callId: callId,
      name: name,
      arguments: args
    };

    this.callbacks?.onFunctionCall(call).catch((error) => {
      this.callbacks?.onError(error as Error);
    });
  }

  private handleCaptureData(args: any, callId: string): void {
    const { field, value } = args;

    this.capturedData[field] = {
      value: value,
      captured_at: new Date().toISOString()
    };

    this.callbacks?.onDataCaptured?.(field, value, callId);

    this.sendFunctionResult(callId, {
      success: true,
      field: field,
      message: `Successfully captured ${field}`
    });
  }

  private handleEndCall(args: any, callId: string): void {
    const { reason } = args;

    this.isCallEndRequested = true;
    this.callEndReason = reason;

    this.callbacks?.onCallEndRequested?.(reason);

    this.sendFunctionResult(callId, {
      success: true,
      message: 'Call will end'
    });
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
    }
  }

  handleMark(markName: string): void {
    if (markName && markName.startsWith('farewell-') && this.isCallEndRequested) {
      this.callbacks?.onCallEndRequested?.(this.callEndReason);
      this.isCallEndRequested = false;
      this.callEndReason = null;
      return;
    }

    if (markName && markName.startsWith('response-')) {
      this.setAISpeaking(false);
    }
  }
}
