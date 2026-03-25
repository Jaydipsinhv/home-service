import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/call-session/services/call-event-logger.service.ts';
const logger = createLogger(FILE);

// ============================================
// Event Type Definitions
// ============================================

export type CallEventType =
  | 'turn'
  | 'step_transition'
  | 'intent_resolved'
  | 'function_call'
  | 'validation'
  | 'provider_event'
  | 'error'
  | 'state_signal';

export interface BaseCallEvent {
  type: CallEventType;
  ts: string;   // ISO-8601 timestamp
  seq: number;  // monotonically increasing
}

export interface TurnEvent extends BaseCallEvent {
  type: 'turn';
  transcript: string;
  step: string;
  intent: string;
  intentLocked: boolean;
  turnCount: number;
  source?: 'deepgram' | 'openai';
}

export interface StepTransitionEvent extends BaseCallEvent {
  type: 'step_transition';
  fromStep: string;
  toStep: string;
  reason: string;
}

export interface IntentResolvedEvent extends BaseCallEvent {
  type: 'intent_resolved';
  intent: string;
  confidence: string;
  matchedPattern?: string;
  wasLocked: boolean;
  transcriptSnippet: string;
}

export interface FunctionCallEvent extends BaseCallEvent {
  type: 'function_call';
  name: string;
  args: Record<string, any>;
  resultSummary: string;
  durationMs: number;
}

export interface ValidationEvent extends BaseCallEvent {
  type: 'validation';
  field: string;
  value: string;
  passed: boolean;
  error?: string;
}

export interface ProviderEventEntry extends BaseCallEvent {
  type: 'provider_event';
  provider: string;
  event: string;
  details?: Record<string, any>;
}

export interface ErrorEventEntry extends BaseCallEvent {
  type: 'error';
  category: string;
  severity: string;
  message: string;
  context?: Record<string, any>;
}

export interface StateSignalEvent extends BaseCallEvent {
  type: 'state_signal';
  emotion: string;
  confusionLevel: number;
  urgency: string;
  frustrationDetected: boolean;
}

export type CallEvent =
  | TurnEvent
  | StepTransitionEvent
  | IntentResolvedEvent
  | FunctionCallEvent
  | ValidationEvent
  | ProviderEventEntry
  | ErrorEventEntry
  | StateSignalEvent;

// ============================================
// R2 Full Log Structure
// ============================================

export interface R2CallEventLog {
  sessionId: string;
  totalEvents: number;
  durationMs: number;
  startTime: string;
  endTime: string;
  events: CallEvent[];
}

// ============================================
// CallEventLogger
// ============================================

export class CallEventLogger {
  private sessionId: string;
  private events: CallEvent[] = [];
  private seq: number = 0;
  private startTime: number;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
    this.startTime = Date.now();
  }

  // --- Emit methods ---

  emitTurn(data: {
    transcript: string;
    step: string;
    intent: string;
    intentLocked: boolean;
    turnCount: number;
    source?: 'deepgram' | 'openai';
  }): void {
    this.push({
      type: 'turn',
      ...this.base(),
      ...data
    });
  }

  emitStepTransition(data: {
    fromStep: string;
    toStep: string;
    reason: string;
  }): void {
    this.push({
      type: 'step_transition',
      ...this.base(),
      ...data
    });
  }

  emitIntentResolved(data: {
    intent: string;
    confidence: string;
    matchedPattern?: string;
    wasLocked: boolean;
    transcriptSnippet: string;
  }): void {
    this.push({
      type: 'intent_resolved',
      ...this.base(),
      ...data,
      transcriptSnippet: data.transcriptSnippet.substring(0, 100)
    });
  }

  emitFunctionCall(data: {
    name: string;
    args: Record<string, any>;
    resultSummary: string;
    durationMs: number;
  }): void {
    this.push({
      type: 'function_call',
      ...this.base(),
      ...data,
      resultSummary: data.resultSummary.substring(0, 200)
    });
  }

  emitValidation(data: {
    field: string;
    value: string;
    passed: boolean;
    error?: string;
  }): void {
    this.push({
      type: 'validation',
      ...this.base(),
      field: data.field,
      value: this.maskFieldValue(data.field, data.value),
      passed: data.passed,
      error: data.error
    });
  }

  emitProviderEvent(data: {
    provider: string;
    event: string;
    details?: Record<string, any>;
  }): void {
    this.push({
      type: 'provider_event',
      ...this.base(),
      ...data
    });
  }

  emitError(data: {
    category: string;
    severity: string;
    message: string;
    context?: Record<string, any>;
  }): void {
    this.push({
      type: 'error',
      ...this.base(),
      ...data,
      message: data.message.substring(0, 200)
    });
  }

  emitStateSignal(data: {
    emotion: string;
    confusionLevel: number;
    urgency: string;
    frustrationDetected: boolean;
  }): void {
    this.push({
      type: 'state_signal',
      ...this.base(),
      ...data
    });
  }

  // --- Flush methods ---

  /**
   * Full event log for R2 storage (all events, full detail)
   */
  getFullLog(): R2CallEventLog {
    return {
      sessionId: this.sessionId,
      totalEvents: this.events.length,
      durationMs: Date.now() - this.startTime,
      startTime: new Date(this.startTime).toISOString(),
      endTime: new Date().toISOString(),
      events: this.events
    };
  }

  /**
   * Trimmed event log for D1 column (DB-safe events only, PII masked, transcripts capped)
   * Drops: provider_event, state_signal (R2 only)
   * Trims: turn transcripts to 100 chars
   * Masks: PII in function_call args
   */
  getTrimmedLog(): string {
    const trimmed: any[] = [];

    for (const event of this.events) {
      switch (event.type) {
        case 'turn':
          trimmed.push({
            type: 'turn',
            ts: event.ts,
            step: event.step,
            intent: event.intent,
            locked: event.intentLocked,
            turn: event.turnCount,
            src: event.source,
            t: event.transcript.substring(0, 100)
          });
          break;

        case 'provider_event':
        case 'state_signal':
          // Drop from DB version — R2 only
          break;

        case 'function_call':
          trimmed.push({
            type: 'function_call',
            ts: event.ts,
            name: event.name,
            args: this.maskFunctionArgs(event.args),
            result: event.resultSummary,
            ms: event.durationMs
          });
          break;

        case 'validation':
          // Already masked during emit
          trimmed.push(event);
          break;

        default:
          trimmed.push(event);
      }
    }

    return JSON.stringify(trimmed);
  }

  // --- Accessors ---

  getEventCount(): number {
    return this.events.length;
  }

  getEvents(): CallEvent[] {
    return this.events;
  }

  // --- Internal helpers ---

  private base(): { ts: string; seq: number } {
    return {
      ts: new Date().toISOString(),
      seq: ++this.seq
    };
  }

  private push(event: CallEvent): void {
    this.events.push(event);
  }

  // --- PII Masking ---

  private maskPhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 4) return '***';
    return `***-***-${digits.slice(-2)}`;
  }

  private maskDOB(dob: string): string {
    const parts = dob.split('-');
    if (parts.length === 3) {
      return `****-**-${parts[2]}`;
    }
    return '****-**-**';
  }

  private maskFieldValue(field: string, value: string): string {
    if (!value) return value;
    if (field === 'phone' || field === 'phone_number') return this.maskPhone(value);
    if (field === 'dob' || field === 'date_of_birth') return this.maskDOB(value);
    return value;
  }

  private maskFunctionArgs(args: Record<string, any>): Record<string, any> {
    const masked = { ...args };
    if (masked.phone) masked.phone = this.maskPhone(String(masked.phone));
    if (masked.phone_number) masked.phone_number = this.maskPhone(String(masked.phone_number));
    if (masked.dob) masked.dob = this.maskDOB(String(masked.dob));
    if (masked.date_of_birth) masked.date_of_birth = this.maskDOB(String(masked.date_of_birth));
    if (masked.value && masked.field) {
      masked.value = this.maskFieldValue(masked.field, String(masked.value));
    }
    return masked;
  }
}
