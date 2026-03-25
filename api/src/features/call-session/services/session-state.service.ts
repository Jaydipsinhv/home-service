import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/call-session/services/session-state.service.ts';
const logger = createLogger(FILE);

/**
 * Session lifecycle states
 */
export enum SessionState {
  INITIALIZING = 'initializing',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  ACTIVE = 'active',
  ENDING = 'ending',
  ENDED = 'ended',
  FAILED = 'failed',
  CLEANUP = 'cleanup'
}

/**
 * Transition events that trigger state changes
 */
export enum SessionEvent {
  START_REQUESTED = 'start_requested',
  CONFIG_LOADED = 'config_loaded',
  OPENAI_CONNECTED = 'openai_connected',
  FIRST_AUDIO = 'first_audio',
  USER_HANGUP = 'user_hangup',
  AI_END_CALL = 'ai_end_call',
  BROWSER_DISCONNECT = 'browser_disconnect',
  OPENAI_DISCONNECT = 'openai_disconnect',
  ERROR = 'error',
  CLEANUP_COMPLETE = 'cleanup_complete',
  DATA_SAVED = 'data_saved'
}

/**
 * Session health indicators
 */
export interface SessionHealth {
  state: SessionState;
  isHealthy: boolean;
  browserConnected: boolean;
  openaiConnected: boolean;
  audioFlowing: boolean;
  lastAudioTime: number | null;
  functionCallsPending: number;
  errors: string[];
}

/**
 * Session checkpoint for recovery
 */
export interface SessionCheckpoint {
  state: SessionState;
  timestamp: string;
  capturedData: Record<string, any>;
  tokenUsage: any;
  jobsBooked: string[];
  metadata: Record<string, any>;
}

/**
 * Valid state transitions
 */
const VALID_TRANSITIONS: Record<SessionState, SessionEvent[]> = {
  [SessionState.INITIALIZING]: [
    SessionEvent.START_REQUESTED,
    SessionEvent.ERROR
  ],
  [SessionState.CONNECTING]: [
    SessionEvent.CONFIG_LOADED,
    SessionEvent.OPENAI_CONNECTED,
    SessionEvent.ERROR,
    SessionEvent.BROWSER_DISCONNECT
  ],
  [SessionState.CONNECTED]: [
    SessionEvent.FIRST_AUDIO,
    SessionEvent.ERROR,
    SessionEvent.BROWSER_DISCONNECT,
    SessionEvent.OPENAI_DISCONNECT
  ],
  [SessionState.ACTIVE]: [
    SessionEvent.USER_HANGUP,
    SessionEvent.AI_END_CALL,
    SessionEvent.ERROR,
    SessionEvent.BROWSER_DISCONNECT,
    SessionEvent.OPENAI_DISCONNECT
  ],
  [SessionState.ENDING]: [
    SessionEvent.DATA_SAVED,
    SessionEvent.CLEANUP_COMPLETE,
    SessionEvent.ERROR
  ],
  [SessionState.ENDED]: [
    SessionEvent.CLEANUP_COMPLETE
  ],
  [SessionState.FAILED]: [
    SessionEvent.CLEANUP_COMPLETE
  ],
  [SessionState.CLEANUP]: []
};

/**
 * Session State Service
 * Manages session lifecycle with state machine pattern
 * Ensures data persistence even during abnormal terminations
 */
export class SessionStateService {
  private sessionId: string;
  private state: SessionState = SessionState.INITIALIZING;
  private stateHistory: { state: SessionState; event: SessionEvent; timestamp: string }[] = [];
  private lastCheckpoint: SessionCheckpoint | null = null;
  
  // Health tracking
  private browserConnected: boolean = false;
  private openaiConnected: boolean = false;
  private audioFlowing: boolean = false;
  private lastAudioTime: number | null = null;
  private pendingFunctionCalls: Set<string> = new Set();
  private errors: string[] = [];

  // Callbacks for state transitions
  private onStateChange?: (oldState: SessionState, newState: SessionState, event: SessionEvent) => void;
  private onCriticalState?: (state: SessionState, reason: string) => Promise<void>;

  constructor(
    sessionId: string,
    callbacks?: {
      onStateChange?: (oldState: SessionState, newState: SessionState, event: SessionEvent) => void;
      onCriticalState?: (state: SessionState, reason: string) => Promise<void>;
    }
  ) {
    this.sessionId = sessionId;
    this.onStateChange = callbacks?.onStateChange;
    this.onCriticalState = callbacks?.onCriticalState;
  }

  /**
   * Get current state
   */
  getState(): SessionState {
    return this.state;
  }

  /**
   * Transition to a new state based on an event
   */
  async transition(event: SessionEvent, metadata?: Record<string, any>): Promise<boolean> {
    const oldState = this.state;
    const newState = this.getNextState(event);

    if (!newState) {
      logger.warn('transition', `Invalid transition: ${oldState} + ${event}`, {
        sessionId: this.sessionId,
        currentState: oldState,
        event,
        validEvents: VALID_TRANSITIONS[oldState]
      });
      return false;
    }

    // Record transition
    this.stateHistory.push({
      state: newState,
      event,
      timestamp: new Date().toISOString()
    });

    this.state = newState;

    logger.info('transition', `State: ${oldState} → ${newState}`, {
      sessionId: this.sessionId,
      event,
      metadata
    });

    // Trigger callback
    if (this.onStateChange) {
      this.onStateChange(oldState, newState, event);
    }

    // Handle critical states
    if (newState === SessionState.FAILED || newState === SessionState.ENDING) {
      await this.handleCriticalState(newState, event);
    }

    return true;
  }

  /**
   * Determine next state based on current state and event
   */
  private getNextState(event: SessionEvent): SessionState | null {
    const validEvents = VALID_TRANSITIONS[this.state];
    if (!validEvents.includes(event)) {
      return null;
    }

    // State transition logic
    switch (this.state) {
      case SessionState.INITIALIZING:
        if (event === SessionEvent.START_REQUESTED) return SessionState.CONNECTING;
        if (event === SessionEvent.ERROR) return SessionState.FAILED;
        break;

      case SessionState.CONNECTING:
        if (event === SessionEvent.OPENAI_CONNECTED) return SessionState.CONNECTED;
        if (event === SessionEvent.ERROR) return SessionState.FAILED;
        if (event === SessionEvent.BROWSER_DISCONNECT) return SessionState.FAILED;
        break;

      case SessionState.CONNECTED:
        if (event === SessionEvent.FIRST_AUDIO) return SessionState.ACTIVE;
        if (event === SessionEvent.ERROR) return SessionState.FAILED;
        if (event === SessionEvent.BROWSER_DISCONNECT) return SessionState.ENDING;
        if (event === SessionEvent.OPENAI_DISCONNECT) return SessionState.FAILED;
        break;

      case SessionState.ACTIVE:
        if (event === SessionEvent.USER_HANGUP) return SessionState.ENDING;
        if (event === SessionEvent.AI_END_CALL) return SessionState.ENDING;
        if (event === SessionEvent.BROWSER_DISCONNECT) return SessionState.ENDING;
        if (event === SessionEvent.OPENAI_DISCONNECT) return SessionState.ENDING;
        if (event === SessionEvent.ERROR) return SessionState.ENDING;
        break;

      case SessionState.ENDING:
        if (event === SessionEvent.DATA_SAVED) return SessionState.ENDED;
        if (event === SessionEvent.CLEANUP_COMPLETE) return SessionState.CLEANUP;
        if (event === SessionEvent.ERROR) return SessionState.FAILED;
        break;

      case SessionState.ENDED:
        if (event === SessionEvent.CLEANUP_COMPLETE) return SessionState.CLEANUP;
        break;

      case SessionState.FAILED:
        if (event === SessionEvent.CLEANUP_COMPLETE) return SessionState.CLEANUP;
        break;
    }

    return null;
  }

  /**
   * Handle critical state - ensure data is saved
   */
  private async handleCriticalState(state: SessionState, event: SessionEvent): Promise<void> {
    logger.warn('handleCriticalState', `Critical state reached: ${state}`, {
      sessionId: this.sessionId,
      event,
      pendingCalls: this.pendingFunctionCalls.size
    });

    if (this.onCriticalState) {
      await this.onCriticalState(state, event);
    }
  }

  /**
   * Create a checkpoint of current session state
   */
  createCheckpoint(
    capturedData: Record<string, any>,
    tokenUsage: any,
    jobsBooked: string[] = [],
    metadata: Record<string, any> = {}
  ): SessionCheckpoint {
    this.lastCheckpoint = {
      state: this.state,
      timestamp: new Date().toISOString(),
      capturedData,
      tokenUsage,
      jobsBooked,
      metadata
    };

    logger.info('createCheckpoint', 'Checkpoint created', {
      sessionId: this.sessionId,
      state: this.state,
      capturedFields: Object.keys(capturedData).length,
      jobsBooked: jobsBooked.length
    });

    return this.lastCheckpoint;
  }

  /**
   * Get last checkpoint for recovery
   */
  getLastCheckpoint(): SessionCheckpoint | null {
    return this.lastCheckpoint;
  }

  /**
   * Update health indicators
   */
  updateHealth(updates: Partial<{
    browserConnected: boolean;
    openaiConnected: boolean;
    audioFlowing: boolean;
  }>): void {
    if (updates.browserConnected !== undefined) {
      this.browserConnected = updates.browserConnected;
    }
    if (updates.openaiConnected !== undefined) {
      this.openaiConnected = updates.openaiConnected;
    }
    if (updates.audioFlowing !== undefined) {
      this.audioFlowing = updates.audioFlowing;
      if (updates.audioFlowing) {
        this.lastAudioTime = Date.now();
      }
    }
  }

  /**
   * Track pending function call
   */
  addPendingFunctionCall(callId: string): void {
    this.pendingFunctionCalls.add(callId);
  }

  /**
   * Complete pending function call
   */
  completeFunctionCall(callId: string): void {
    this.pendingFunctionCalls.delete(callId);
  }

  /**
   * Add error to tracking
   */
  addError(error: string): void {
    this.errors.push(error);
    // Keep only last 10 errors
    if (this.errors.length > 10) {
      this.errors = this.errors.slice(-10);
    }
  }

  /**
   * Get current health status
   */
  getHealth(): SessionHealth {
    const audioStale = this.lastAudioTime
      ? (Date.now() - this.lastAudioTime) > 30000 // 30 seconds
      : false;

    return {
      state: this.state,
      isHealthy: this.isHealthy(),
      browserConnected: this.browserConnected,
      openaiConnected: this.openaiConnected,
      audioFlowing: this.audioFlowing && !audioStale,
      lastAudioTime: this.lastAudioTime,
      functionCallsPending: this.pendingFunctionCalls.size,
      errors: [...this.errors]
    };
  }

  /**
   * Check if session is healthy
   */
  isHealthy(): boolean {
    // Not healthy if in failed state
    if (this.state === SessionState.FAILED) return false;

    // Must have connections if active
    if (this.state === SessionState.ACTIVE) {
      return this.browserConnected && this.openaiConnected;
    }

    // Healthy in other states
    return this.state !== SessionState.CLEANUP;
  }

  /**
   * Check if session is in a terminal state
   */
  isTerminal(): boolean {
    return [SessionState.ENDED, SessionState.FAILED, SessionState.CLEANUP].includes(this.state);
  }

  /**
   * Get state history
   */
  getStateHistory(): { state: SessionState; event: SessionEvent; timestamp: string }[] {
    return [...this.stateHistory];
  }

  /**
   * Check if we need to save data (abnormal termination check)
   */
  needsDataSave(): boolean {
    // Need to save if we have captured data and we're ending or failed
    return (
      this.state === SessionState.ENDING ||
      this.state === SessionState.FAILED ||
      (this.state === SessionState.ACTIVE && !this.browserConnected)
    );
  }

  /**
   * Get summary for logging
   */
  getSummary(): Record<string, any> {
    return {
      sessionId: this.sessionId,
      state: this.state,
      stateHistory: this.stateHistory.map(h => `${h.state}(${h.event})`).join(' → '),
      health: this.getHealth(),
      hasCheckpoint: !!this.lastCheckpoint,
      pendingFunctionCalls: Array.from(this.pendingFunctionCalls),
      errorCount: this.errors.length
    };
  }
}

