import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/call-session/services/error-tracking.service.ts';
const logger = createLogger(FILE);

/**
 * Error severity levels for alerting
 */
export enum ErrorSeverity {
  LOW = 'low',         // Log only, no alert
  MEDIUM = 'medium',   // Log + track for metrics
  HIGH = 'high',       // Log + immediate attention needed
  CRITICAL = 'critical' // Log + alert developers immediately
}

/**
 * Error categories for classification
 */
export enum ErrorCategory {
  OPENAI_CONNECTION = 'openai_connection',
  OPENAI_RESPONSE = 'openai_response',
  OPENAI_RATE_LIMIT = 'openai_rate_limit',
  ELEVENLABS = 'elevenlabs',
  DEEPGRAM = 'deepgram',
  WEBSOCKET = 'websocket',
  FUNCTION_CALL = 'function_call',
  DATA_CAPTURE = 'data_capture',
  DATABASE = 'database',
  JOB = 'job',
  AUDIO = 'audio',
  SESSION = 'session',
  UNKNOWN = 'unknown'
}

/**
 * Tracked error structure
 */
export interface TrackedError {
  id: string;
  sessionId: string;
  category: ErrorCategory;
  severity: ErrorSeverity;
  code: string;
  message: string;
  provider: string;           // 'openai', 'elevenlabs', 'deepgram', 'job', 'system'
  step?: string;              // Orchestration step when error occurred
  details?: Record<string, any>;
  stack?: string;
  timestamp: string;
  resolved: boolean;
}

/**
 * Error metrics for a session
 */
export interface SessionErrorMetrics {
  totalErrors: number;
  bySeverity: Record<ErrorSeverity, number>;
  byCategory: Record<ErrorCategory, number>;
  criticalErrors: TrackedError[];
  firstError?: TrackedError;
  lastError?: TrackedError;
}

/**
 * Error Tracking Service
 * Centralized error tracking, classification, and alerting for voice agent
 */
export class ErrorTrackingService {
  private sessionId: string;
  private errors: TrackedError[] = [];
  private errorCount: number = 0;
  private alertCallback?: (error: TrackedError) => Promise<void>;
  private eventLogger?: { emitError: (data: { category: string; severity: string; message: string; context?: Record<string, any> }) => void };

  constructor(sessionId: string, alertCallback?: (error: TrackedError) => Promise<void>) {
    this.sessionId = sessionId;
    this.alertCallback = alertCallback;
  }

  /**
   * Wire call event logger for automatic error forwarding
   */
  setEventLogger(el: { emitError: (data: { category: string; severity: string; message: string; context?: Record<string, any> }) => void }): void {
    this.eventLogger = el;
  }

  /**
   * Track an error with classification
   */
  async trackError(
    error: Error | string,
    category: ErrorCategory,
    severity: ErrorSeverity,
    code: string,
    details?: Record<string, any>,
    provider?: string,
    step?: string
  ): Promise<TrackedError> {
    const errorMessage = error instanceof Error ? error.message : error;
    const errorStack = error instanceof Error ? error.stack : undefined;

    const trackedError: TrackedError = {
      id: `err_${Date.now()}_${++this.errorCount}`,
      sessionId: this.sessionId,
      category,
      severity,
      code,
      message: errorMessage,
      provider: provider || this.deriveProvider(category),
      step,
      details,
      stack: errorStack,
      timestamp: new Date().toISOString(),
      resolved: false
    };

    this.errors.push(trackedError);

    // Forward to call event logger if wired
    this.eventLogger?.emitError({
      category: trackedError.category,
      severity: trackedError.severity,
      message: errorMessage.substring(0, 200),
      context: details
    });

    // Log based on severity
    switch (severity) {
      case ErrorSeverity.CRITICAL:
        logger.error('trackError', `🚨 CRITICAL: ${errorMessage}`, {
          sessionId: this.sessionId,
          category,
          code,
          details
        });
        break;
      case ErrorSeverity.HIGH:
        logger.error('trackError', `⚠️ HIGH: ${errorMessage}`, {
          sessionId: this.sessionId,
          category,
          code,
          details
        });
        break;
      case ErrorSeverity.MEDIUM:
        logger.warn('trackError', `📋 MEDIUM: ${errorMessage}`, {
          sessionId: this.sessionId,
          category,
          code,
          details
        });
        break;
      case ErrorSeverity.LOW:
        logger.info('trackError', `ℹ️ LOW: ${errorMessage}`, {
          sessionId: this.sessionId,
          category,
          code,
          details
        });
        break;
    }

    // Alert for critical/high severity
    if (severity === ErrorSeverity.CRITICAL || severity === ErrorSeverity.HIGH) {
      await this.alertDevelopers(trackedError);
    }

    return trackedError;
  }

  /**
   * Track OpenAI-specific errors with smart classification
   */
  async trackOpenAIError(error: any, context?: Record<string, any>): Promise<TrackedError> {
    // Classify OpenAI errors
    const errorCode = error?.code || error?.type || 'unknown';
    const errorMessage = error?.message || JSON.stringify(error);

    let category = ErrorCategory.OPENAI_RESPONSE;
    let severity = ErrorSeverity.MEDIUM;
    let code = errorCode;

    // Rate limit errors
    if (errorCode === 'rate_limit_exceeded' || errorMessage.includes('rate limit')) {
      category = ErrorCategory.OPENAI_RATE_LIMIT;
      severity = ErrorSeverity.HIGH;
      code = 'RATE_LIMIT';
    }
    // Connection errors
    else if (errorCode.includes('connection') || errorMessage.includes('WebSocket')) {
      category = ErrorCategory.OPENAI_CONNECTION;
      severity = ErrorSeverity.HIGH;
      code = 'CONNECTION_FAILED';
    }
    // Response cancelled (turn detected - usually recoverable)
    else if (error?.status_details?.reason === 'turn_detected') {
      category = ErrorCategory.OPENAI_RESPONSE;
      severity = ErrorSeverity.LOW;
      code = 'TURN_DETECTED';
    }
    // Empty response (potential issue)
    else if (error?.output?.length === 0) {
      category = ErrorCategory.OPENAI_RESPONSE;
      severity = ErrorSeverity.MEDIUM;
      code = 'EMPTY_RESPONSE';
    }

    return this.trackError(errorMessage, category, severity, code, {
      ...context,
      originalError: error
    });
  }

  /**
   * Track function call errors
   */
  async trackFunctionError(
    functionName: string,
    error: Error | string,
    callId: string,
    args?: any
  ): Promise<TrackedError> {
    const severity = ['create_job']
      .includes(functionName) ? ErrorSeverity.HIGH : ErrorSeverity.MEDIUM;

    return this.trackError(
      error,
      ErrorCategory.FUNCTION_CALL,
      severity,
      `FUNCTION_${functionName.toUpperCase()}_FAILED`,
      { functionName, callId, args }
    );
  }

  /**
   * Track data capture failures
   */
  async trackDataCaptureError(
    field: string,
    error: Error | string,
    value?: string
  ): Promise<TrackedError> {
    return this.trackError(
      error,
      ErrorCategory.DATA_CAPTURE,
      ErrorSeverity.MEDIUM,
      'DATA_CAPTURE_FAILED',
      { field, value }
    );
  }

  /**
   * Track database errors
   */
  async trackDatabaseError(
    operation: string,
    error: Error | string,
    context?: Record<string, any>
  ): Promise<TrackedError> {
    return this.trackError(
      error,
      ErrorCategory.DATABASE,
      ErrorSeverity.HIGH,
      `DB_${operation.toUpperCase()}_FAILED`,
      context
    );
  }

  /**
   * Track session errors
   */
  async trackSessionError(
    phase: 'start' | 'active' | 'end',
    error: Error | string,
    context?: Record<string, any>
  ): Promise<TrackedError> {
    const severity = phase === 'start' ? ErrorSeverity.CRITICAL : ErrorSeverity.HIGH;
    return this.trackError(
      error,
      ErrorCategory.SESSION,
      severity,
      `SESSION_${phase.toUpperCase()}_FAILED`,
      context
    );
  }

  /**
   * Track a provider-specific error (ElevenLabs, Deepgram)
   */
  async trackProviderError(
    provider: 'elevenlabs' | 'deepgram',
    error: Error | string,
    code: string,
    severity: ErrorSeverity = ErrorSeverity.MEDIUM,
    details?: Record<string, any>,
    step?: string
  ): Promise<TrackedError> {
    const category = provider === 'elevenlabs' ? ErrorCategory.ELEVENLABS : ErrorCategory.DEEPGRAM;
    return this.trackError(error, category, severity, code, details, provider, step);
  }

  /**
   * Derive provider name from error category (backward compatibility)
   */
  private deriveProvider(category: ErrorCategory): string {
    switch (category) {
      case ErrorCategory.OPENAI_CONNECTION:
      case ErrorCategory.OPENAI_RESPONSE:
      case ErrorCategory.OPENAI_RATE_LIMIT:
        return 'openai';
      case ErrorCategory.ELEVENLABS:
        return 'elevenlabs';
      case ErrorCategory.DEEPGRAM:
        return 'deepgram';
      case ErrorCategory.JOB:
        return 'job';
      default:
        return 'system';
    }
  }

  /**
   * Alert developers for critical errors
   */
  private async alertDevelopers(error: TrackedError): Promise<void> {
    // Log for now - in production, this would send to:
    // - Slack/Discord webhook
    // - Email alert
    // - PagerDuty/OpsGenie
    // - Sentry/Datadog
    
    logger.error('alertDevelopers', '🚨 DEVELOPER ALERT', {
      errorId: error.id,
      sessionId: error.sessionId,
      category: error.category,
      severity: error.severity,
      code: error.code,
      message: error.message,
      timestamp: error.timestamp
    });

    // Call external alert callback if provided
    if (this.alertCallback) {
      try {
        await this.alertCallback(error);
      } catch (alertError) {
        logger.error('alertDevelopers', 'Failed to send alert', {
          originalError: error.id,
          alertError: (alertError as Error).message
        });
      }
    }
  }

  /**
   * Get error metrics for the session
   */
  getMetrics(): SessionErrorMetrics {
    const metrics: SessionErrorMetrics = {
      totalErrors: this.errors.length,
      bySeverity: {
        [ErrorSeverity.LOW]: 0,
        [ErrorSeverity.MEDIUM]: 0,
        [ErrorSeverity.HIGH]: 0,
        [ErrorSeverity.CRITICAL]: 0
      },
      byCategory: {} as Record<ErrorCategory, number>,
      criticalErrors: []
    };

    for (const error of this.errors) {
      metrics.bySeverity[error.severity]++;
      metrics.byCategory[error.category] = (metrics.byCategory[error.category] || 0) + 1;

      if (error.severity === ErrorSeverity.CRITICAL) {
        metrics.criticalErrors.push(error);
      }
    }

    if (this.errors.length > 0) {
      metrics.firstError = this.errors[0];
      metrics.lastError = this.errors[this.errors.length - 1];
    }

    return metrics;
  }

  /**
   * Get all errors
   */
  getErrors(): TrackedError[] {
    return [...this.errors];
  }

  /**
   * Check if session has critical errors
   */
  hasCriticalErrors(): boolean {
    return this.errors.some(e => e.severity === ErrorSeverity.CRITICAL);
  }

  /**
   * Check if session has unresolved high+ errors
   */
  hasUnresolvedHighErrors(): boolean {
    return this.errors.some(
      e => !e.resolved && (e.severity === ErrorSeverity.HIGH || e.severity === ErrorSeverity.CRITICAL)
    );
  }

  /**
   * Mark error as resolved
   */
  resolveError(errorId: string): void {
    const error = this.errors.find(e => e.id === errorId);
    if (error) {
      error.resolved = true;
    }
  }

  /**
   * Clear all errors
   */
  clear(): void {
    this.errors = [];
    this.errorCount = 0;
  }
}

