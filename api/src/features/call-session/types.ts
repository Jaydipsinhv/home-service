/**
 * Call Session Types
 * Types for real-time WebSocket call sessions with OpenAI integration
 */

// ============================================
// Session Types
// ============================================

export interface CallSession {
  id: string;
  entity_id: number;
  organization_id: number;
  status: 'active' | 'completed' | 'failed';
  started_at: string;
  ended_at: string | null;
  duration: number | null;
}

export interface SessionState {
  sessionId: string;
  entityId: number;
  organizationId: number;
  status: 'connecting' | 'connected' | 'active' | 'ended' | 'error';
  startTime: number;
  endTime: number | null;
  totalCost: number;
  conversation: SessionMessage[];
  capturedData: Record<string, any>;
}

// ============================================
// Message Types
// ============================================

export interface SessionMessage {
  type: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
}

export interface ConversationTurn {
  role: 'user' | 'assistant';
  message: string;
  timestamp: number;
}

// ============================================
// OpenAI Real-time API Types
// ============================================

export interface RealtimeEvent {
  type: string;
  event_id?: string;
  [key: string]: any; // Flexible for various event types
}

export interface RealtimeConfig {
  model?: string;
  voice?: string;
  temperature?: number;
  maxResponseOutputTokens?: number;
  systemPrompt?: string;
  turnDetection?: TurnDetection;
  tools?: any[];
  api_key?: string;
}

export interface TurnDetection {
  type: 'server_vad';
  threshold?: number;
  prefix_padding_ms?: number;
  silence_duration_ms?: number;
  create_response?: boolean;
}

export interface SessionUpdate {
  type: 'session.update';
  session: {
    modalities?: string[];
    instructions?: string;
    voice?: string;
    input_audio_format?: string;
    output_audio_format?: string;
    input_audio_transcription?: {
      model: string;
    };
    turn_detection?: TurnDetection;
    tools?: any[];
    tool_choice?: string;
    temperature?: number;
    max_response_output_tokens?: number | 'inf';
  };
}

// ============================================
// Audio Types
// ============================================

export interface AudioChunk {
  data: any; // ArrayBuffer, Uint8Array, or base64 string
  timestamp: number;
}

export interface AudioMetadata {
  format: string;
  sampleRate: number;
  channels: number;
  duration?: number;
}

// ============================================
// Recording Types
// ============================================

export interface RecordingState {
  isRecording: boolean;
  startTime: number | null;
  chunks: any[]; // Audio chunks (use any for binary data)
  format: string;
}

export interface RecordingMetadata {
  sessionId: string;
  duration: number;
  format: string;
  sampleRate: number;
  fileSize: number;
}

// ============================================
// Call History (Database)
// ============================================

export interface CallHistory {
  id: number;
  session_id: string;
  entity_id: number;
  organization_id: number;
  transcript: string | null;
  summary: string | null;
  recording_url: string | null;
  captured_data: string | null; // JSON string
  duration: number;
  total_cost: number;
  status: 'completed' | 'failed' | 'in_progress';
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export type CreateCallHistoryInput = {
  session_id: string;
  entity_id: number;
  organization_id: number;
  status?: 'completed' | 'failed' | 'in_progress';
};

export type UpdateCallHistoryInput = {
  transcript?: string;
  summary?: string;
  recording_url?: string;
  captured_data?: string;
  duration?: number;
  total_cost?: number;
  status?: 'completed' | 'failed' | 'in_progress';
  error_message?: string;
};

// ============================================
// Function Tool Types
// ============================================

export interface FunctionTool {
  type: 'function';
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface FunctionCall {
  name: string;
  arguments: Record<string, any>;
  call_id?: string;
}

// ============================================
// WebSocket Types
// ============================================

export interface WebSocketMessage {
  type: string;
  data?: any;
  [key: string]: any;
}

// WebSocket ready states (Cloudflare Workers uses numeric constants)
export enum WebSocketState {
  CONNECTING = 0,
  OPEN = 1,
  CLOSING = 2,
  CLOSED = 3
}

// ============================================
// Cost Tracking
// ============================================

export interface UsageMetrics {
  inputTokens: number;
  outputTokens: number;
  inputAudioDuration: number;
  outputAudioDuration: number;
  totalCost: number;
}

// ============================================
// Service Response Types
// ============================================

export interface TranscriptResult {
  transcript: string;
  turnCount: number;
  duration: number;
}

export interface SummaryResult {
  summary: string;
  keyPoints: string[];
}

export interface DataCaptureResult {
  success: boolean;
  callHistoryId?: number;
  error?: string;
}

