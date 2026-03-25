import { createLogger } from '../../../utils/logger.js';
import { Env } from '../../../types/env';
import { RealtimeConfig } from '../types';

const FILE = 'features/call-session/services/openai-connection.service.ts';
const logger = createLogger(FILE);

/**
 * OpenAI Connection Service
 * Handles OpenAI Realtime API WebSocket connections for web calls
 */
export class OpenAIConnectionService {
  private env: Env;

  constructor(env: Env) {
    this.env = env;
  }

  /**
   * Connect to OpenAI Realtime API
   */
  async connect(userConfig: RealtimeConfig | null = null): Promise<WebSocket> {
    const apiKey = userConfig?.api_key || this.env.OPENAI_API_KEY;
    const model = userConfig?.model || this.env.OPENAI_MODEL || 'gpt-4o-realtime-preview-2024-12-17';

    logger.info('connect', 'Connecting to OpenAI Realtime API', { model });

    const url = `https://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Upgrade': 'websocket',
        'Authorization': `Bearer ${apiKey}`,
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

    const ws = response.webSocket;
    ws.accept();

    logger.success('connect', 'Connected to OpenAI', { model });
    return ws;
  }

  /**
   * Configure OpenAI session with instructions and settings
   */
  async configureSession(ws: WebSocket, config: any): Promise<void> {
    const {
      instructions,
      voice = 'marin',
      temperature = 0.7,
      maxOutputTokens = 2048,
      turnDetection = {
        type: 'server_vad',
        threshold: 0.5,
        prefix_padding_ms: 300,
        silence_duration_ms: 500
      },
      tools = [],
      inputAudioFormat = 'pcm16',
      outputAudioFormat = 'pcm16'
    } = config;

    logger.info('configureSession', 'Configuring OpenAI session', {
      voice,
      temperature,
      toolsCount: tools.length
    });

    const sessionUpdate: any = {
      type: 'session.update',
      session: {
        modalities: ['text', 'audio'],
        instructions: instructions,
        voice: voice,
        input_audio_format: inputAudioFormat,
        output_audio_format: outputAudioFormat,
        turn_detection: turnDetection,
        temperature: temperature,
        max_response_output_tokens: maxOutputTokens
      }
    };

    if (tools && tools.length > 0) {
      sessionUpdate.session.tools = tools;
      sessionUpdate.session.tool_choice = 'auto';
    }

    this._sendMessage(ws, sessionUpdate);
    logger.success('configureSession', 'Session configured');
  }

  /**
   * Send audio input to OpenAI
   */
  sendAudio(ws: WebSocket, audioBase64: string): void {
    this._sendMessage(ws, {
      type: 'input_audio_buffer.append',
      audio: audioBase64
    });
  }

  /**
   * Send conversation item
   */
  sendConversationItem(ws: WebSocket, item: any): void {
    this._sendMessage(ws, {
      type: 'conversation.item.create',
      item: item
    });
  }

  /**
   * Request AI response
   */
  createResponse(ws: WebSocket, options: any = {}): void {
    this._sendMessage(ws, {
      type: 'response.create',
      response: {
        modalities: ['text', 'audio'],
        ...options
      }
    });
  }

  /**
   * Cancel current response
   */
  cancelResponse(ws: WebSocket): void {
    this._sendMessage(ws, {
      type: 'response.cancel'
    });
  }

  /**
   * Send message to OpenAI WebSocket
   * @private
   */
  private _sendMessage(ws: WebSocket, message: any): void {
    // CRITICAL FIX: Use numeric constant instead of WebSocket.OPEN
    // In Cloudflare Workers, WebSocket.OPEN doesn't exist!
    if (ws && ws.readyState === 1) { // 1 = OPEN
      ws.send(JSON.stringify(message));
    } else {
      logger.warn('_sendMessage', 'Cannot send message - WebSocket not open', {
        readyState: ws?.readyState
      });
    }
  }
}

