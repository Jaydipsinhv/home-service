/**
 * Voice Provider Types
 * Provider-agnostic interfaces for realtime voice AI
 */

// ============================================
// Provider Types
// ============================================

export type AIProviderType = 'openai' | 'gemini';

// ============================================
// Audio Configuration
// ============================================

export interface AudioFormat {
  encoding: 'pcm16';
  sampleRate: number;
  channels: 1;
}

// ============================================
// VAD (Voice Activity Detection) Configuration
// ============================================

export interface VADConfig {
  enabled: boolean;
  silenceDurationMs: number;
  speechThreshold?: number;
  prefixPaddingMs?: number;
  createResponse?: boolean;
}

// ============================================
// Session Configuration
// ============================================

export interface VoiceSessionConfig {
  systemPrompt: string;
  voice?: string;
  temperature?: number;
  maxOutputTokens?: number;
  /** VAD configuration. Set to `null` to explicitly disable VAD (Deepgram controls turns). */
  vadConfig?: VADConfig | null;
  tools?: ProviderTool[];
  inputAudioFormat?: AudioFormat;
  outputAudioFormat?: AudioFormat;
}

// ============================================
// Tool Definitions
// ============================================

export interface ProviderTool {
  type: 'function';
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
}

// ============================================
// Function Calls
// ============================================

export interface ProviderFunctionCall {
  callId: string;
  name: string;
  arguments: Record<string, any>;
}

// ============================================
// Token Usage
// ============================================

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  inputTokenDetails?: {
    textTokens: number;
    audioTokens: number;
    cachedTokens: number;
  };
  outputTokenDetails?: {
    textTokens: number;
    audioTokens: number;
  };
}

// ============================================
// Function-Only Response Detection
// ============================================

/**
 * Information about a function-only response
 * (response completed with function calls but NO audio output)
 */
export interface FunctionOnlyResponseInfo {
  responseId: string;
  functionCalls: Array<{
    name: string;
    field?: string;
    callId: string;
  }>;
  timestamp: number;
}

/**
 * Information about an empty response
 * (response completed with NO output at all — no text, no audio, no functions)
 */
export interface EmptyResponseInfo {
  responseId: string;
  timestamp: number;
}

// ============================================
// Provider Callbacks
// ============================================

export interface VoiceProviderCallbacks {
  onAudioReceived: (audioBase64: string, sampleRate: number) => void;
  onFunctionCall: (call: ProviderFunctionCall) => Promise<void>;
  onTranscript?: (text: string, role: 'user' | 'assistant') => void;
  onSpeakingStateChanged?: (isSpeaking: boolean) => void;
  onMarkQueued?: (markName: string) => void;
  onCallEndRequested?: (reason: string | null) => void;
  onDataCaptured?: (field: string, value: string, callId: string) => void | Promise<void>;
  onError: (error: Error) => void;
  onSessionReady?: () => void;
  onSessionConfigured?: () => void;  // Fires ONLY on session.updated (after our prompt is applied)
  onTurnComplete?: () => void;
  /** Called when AI provider has a temporary connection issue (for graceful UI handling) */
  onConnectionIssue?: (status: 'retrying' | 'failed') => void;
  /** Called when response.created is received (response acknowledged but audio not yet started) */
  onResponseCreated?: () => void;
  /** Called when response completes with function calls but NO audio output (hallucination detection) */
  onFunctionOnlyResponse?: (info: FunctionOnlyResponseInfo) => void;
  /** Called when response completes with NO output at all (no text, no audio, no functions) */
  onEmptyResponse?: (info: EmptyResponseInfo) => void;
  /** Called when text delta is received from AI (for ElevenLabs TTS streaming) */
  onTextDelta?: (text: string) => void;
  /** Called when text generation is complete for current response (for ElevenLabs TTS flush) */
  onTextDone?: (fullText: string) => void;
}

// ============================================
// Voice Provider Interface
// ============================================

export interface VoiceProvider {
  readonly providerType: AIProviderType;
  readonly inputSampleRate: number;
  readonly outputSampleRate: number;

  connect(): Promise<WebSocket>;
  configureSession(config: VoiceSessionConfig): Promise<void>;
  initMessageHandler(callbacks: VoiceProviderCallbacks): void;
  sendAudio(audioBase64: string): void;
  sendFunctionResult(callId: string, result: any, options?: { instructions?: string; continuationType?: 'brief' | 'present' | 'silent'; lastCapturedContext?: string }): void;
  sendConversationItem(item: any): void;
  createResponse(options?: any): void;
  cancelResponse(): void;
  getTokenUsage(): TokenUsage | null;
  getCapturedData(): Record<string, any>;
  isConnected(): boolean;
  close(): void;
  
  /**
   * Check if a response is currently being generated
   * Used to prevent "conversation already has active response" errors
   */
  isResponseInProgress(): boolean;
  
  /**
   * Update VAD (Voice Activity Detection) settings dynamically
   * Used to adjust response timing based on customer state
   */
  updateVADSettings?(config: Partial<VADConfig>): void;

  /**
   * Switch to text-only output modality (for ElevenLabs TTS)
   */
  setTextOnlyMode?(enabled: boolean): void;

  /**
   * Get the latency for the last completed turn (speech end → first audio).
   * Returns null if timing data is unavailable.
   */
  getLastTurnLatencyMs?(): number | null;
}

// ============================================
// Provider Configuration
// ============================================

export interface VoiceProviderConfig {
  type: AIProviderType;
  apiKey: string;
  model?: string;
  voice?: string;
}
