/**
 * Response Watchdog Service
 * 
 * Monitors the conversation and detects "stuck" states where
 * the AI should be speaking but isn't. Automatically triggers
 * recovery responses to prevent hanging.
 * 
 * This is a defense-in-depth mechanism - the primary response
 * flow should work correctly, but this catches edge cases.
 */

import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/call-session/services/response-watchdog.service.ts';
const logger = createLogger(FILE);

export interface ResponseWatchdogConfig {
  /** Time in ms to wait before considering the AI "stuck" */
  stuckThresholdMs?: number;
  /** Time in ms to wait after response.created before considering it a silent response */
  silentResponseThresholdMs?: number;
  /** Whether to enable the watchdog */
  enabled?: boolean;
}

const DEFAULT_CONFIG: Required<ResponseWatchdogConfig> = {
  stuckThresholdMs: 2500, // 2.5 seconds without AI response after user speech
  silentResponseThresholdMs: 1500, // 1.5 seconds after response.created with no audio = silent response
  enabled: true
};

export class ResponseWatchdog {
  private sessionId: string;
  private config: Required<ResponseWatchdogConfig>;

  // Timing tracking
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private silentResponseTimer: ReturnType<typeof setTimeout> | null = null;
  private lastUserSpeechTime: number = 0;
  private lastAIResponseTime: number = 0;
  private lastResponseCreatedTime: number = 0;
  private isAISpeaking: boolean = false;
  private isExpectingResponse: boolean = false;
  private isResponseCreatedPending: boolean = false; // response.created received but no audio yet

  // Recovery callback
  private onStuckDetected: () => void;

  // Stats for debugging
  private recoveryCount: number = 0;
  private silentResponseRecoveryCount: number = 0;
  
  constructor(
    sessionId: string, 
    onStuckDetected: () => void,
    config?: ResponseWatchdogConfig
  ) {
    this.sessionId = sessionId;
    this.onStuckDetected = onStuckDetected;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    logger.info('ResponseWatchdog', 'Watchdog initialized', {
      sessionId,
      thresholdMs: this.config.stuckThresholdMs,
      enabled: this.config.enabled
    });
  }
  
  /**
   * Called when user finishes speaking (transcript received)
   * Starts the watchdog timer expecting an AI response
   */
  onUserSpeechComplete(): void {
    if (!this.config.enabled) return;
    
    this.lastUserSpeechTime = Date.now();
    this.isExpectingResponse = true;
    this.startWatchdog();
    
    logger.info('ResponseWatchdog', '👂 User speech complete - expecting AI response', {
      sessionId: this.sessionId,
      timeoutMs: this.config.stuckThresholdMs
    });
  }
  
  /**
   * Called when AI starts speaking (audio delta received)
   * Stops the watchdog - AI is responding correctly
   */
  onAIResponseStarted(): void {
    if (!this.config.enabled) return;

    this.isAISpeaking = true;
    this.isExpectingResponse = false;
    this.isResponseCreatedPending = false; // Audio started, no longer pending
    this.stopWatchdog();
    this.stopSilentResponseTimer(); // Clear silent response timer - audio is flowing

    logger.info('ResponseWatchdog', '🗣️ AI response started - watchdog cleared', {
      sessionId: this.sessionId
    });
  }
  
  /**
   * Called when AI finishes speaking (response complete)
   * Also used by recovery handlers to clear ALL watchdog state
   */
  onAIResponseComplete(): void {
    if (!this.config.enabled) return;

    this.isAISpeaking = false;
    this.isExpectingResponse = false;
    this.isResponseCreatedPending = false;
    this.lastAIResponseTime = Date.now();

    // Clear all timers to prevent stale state
    this.stopWatchdog();
    this.stopSilentResponseTimer();
  }
  
  /**
   * Called when a function call is being processed
   * Extends the timeout since function calls take time
   */
  onFunctionCallStarted(): void {
    if (!this.config.enabled) return;

    // Restart watchdog with fresh timeout - function calls take time
    if (this.isExpectingResponse) {
      this.startWatchdog();

      logger.info('ResponseWatchdog', '⚙️ Function call started - extending timeout', {
        sessionId: this.sessionId
      });
    }
  }

  /**
   * Called when OpenAI sends response.created (response acknowledged but not yet speaking)
   * Starts a secondary timer to detect "silent responses" (response created but no audio)
   */
  onResponseCreated(): void {
    if (!this.config.enabled) return;

    this.lastResponseCreatedTime = Date.now();
    this.isResponseCreatedPending = true;

    // Start silent response timer - if audio doesn't start within threshold, trigger recovery
    this.stopSilentResponseTimer();
    this.silentResponseTimer = setTimeout(() => {
      this.checkForSilentResponse();
    }, this.config.silentResponseThresholdMs);

    logger.info('ResponseWatchdog', '📝 Response created - monitoring for audio', {
      sessionId: this.sessionId,
      silentThresholdMs: this.config.silentResponseThresholdMs
    });
  }

  /**
   * Check if we have a "silent response" (response.created but no audio)
   */
  private checkForSilentResponse(): void {
    if (!this.isResponseCreatedPending) return; // Audio already started

    const now = Date.now();
    const timeSinceResponseCreated = now - this.lastResponseCreatedTime;

    // Silent response: response was created but no audio followed
    if (timeSinceResponseCreated >= this.config.silentResponseThresholdMs && !this.isAISpeaking) {
      this.silentResponseRecoveryCount++;
      this.isResponseCreatedPending = false;

      logger.warn('ResponseWatchdog', '🔇 SILENT RESPONSE DETECTED - Triggering recovery', {
        sessionId: this.sessionId,
        timeSinceResponseCreated,
        silentResponseRecoveryCount: this.silentResponseRecoveryCount
      });

      // Reset state and trigger recovery
      this.isExpectingResponse = false;
      this.onStuckDetected();
    }
  }

  /**
   * Stop the silent response timer
   * Public so recovery handlers can clear this timer directly
   */
  stopSilentResponseTimer(): void {
    if (this.silentResponseTimer) {
      clearTimeout(this.silentResponseTimer);
      this.silentResponseTimer = null;
    }
  }
  
  /**
   * Start the watchdog timer
   */
  private startWatchdog(): void {
    this.stopWatchdog(); // Clear any existing timer
    
    this.watchdogTimer = setTimeout(() => {
      this.checkForStuckState();
    }, this.config.stuckThresholdMs);
  }
  
  /**
   * Stop the watchdog timer
   */
  private stopWatchdog(): void {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }
  
  /**
   * Check if we're in a stuck state and trigger recovery
   */
  private checkForStuckState(): void {
    const now = Date.now();
    const timeSinceUserSpoke = now - this.lastUserSpeechTime;
    
    // Stuck condition: 
    // 1. We're expecting a response (user spoke, no AI response yet)
    // 2. AI isn't currently speaking
    // 3. It's been past the threshold
    const isStuck = (
      this.isExpectingResponse &&
      !this.isAISpeaking &&
      timeSinceUserSpoke >= this.config.stuckThresholdMs
    );
    
    if (isStuck) {
      this.recoveryCount++;
      
      logger.warn('ResponseWatchdog', '🚨 STUCK STATE DETECTED - Triggering recovery', {
        sessionId: this.sessionId,
        timeSinceUserSpoke,
        isAISpeaking: this.isAISpeaking,
        isExpectingResponse: this.isExpectingResponse,
        recoveryCount: this.recoveryCount
      });
      
      // Reset state
      this.isExpectingResponse = false;
      
      // Trigger recovery callback
      this.onStuckDetected();
    }
  }
  
  /**
   * Get the total number of watchdog recoveries during this session.
   * Used for performance metrics tracking.
   */
  getRecoveryCount(): number {
    return this.recoveryCount;
  }

  /**
   * Get stats for debugging
   */
  getStats(): object {
    return {
      enabled: this.config.enabled,
      thresholdMs: this.config.stuckThresholdMs,
      silentResponseThresholdMs: this.config.silentResponseThresholdMs,
      recoveryCount: this.recoveryCount,
      silentResponseRecoveryCount: this.silentResponseRecoveryCount,
      isExpectingResponse: this.isExpectingResponse,
      isAISpeaking: this.isAISpeaking,
      isResponseCreatedPending: this.isResponseCreatedPending,
      lastUserSpeechTime: this.lastUserSpeechTime,
      lastAIResponseTime: this.lastAIResponseTime,
      lastResponseCreatedTime: this.lastResponseCreatedTime,
      hasActiveTimer: !!this.watchdogTimer,
      hasSilentResponseTimer: !!this.silentResponseTimer
    };
  }

  /**
   * Clean up resources
   */
  destroy(): void {
    this.stopWatchdog();
    this.stopSilentResponseTimer();

    logger.info('ResponseWatchdog', 'Watchdog destroyed', {
      sessionId: this.sessionId,
      totalRecoveries: this.recoveryCount,
      silentResponseRecoveries: this.silentResponseRecoveryCount
    });
  }
}

