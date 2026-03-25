import { createLogger } from '../../../utils/logger.js';
import { createSentry } from '../../../utils/sentry.js';
import { calculateRealtimeCost, calculateDeepgramCost, calculateElevenLabsCost } from '../../../utils/pricing.js';
import { VoiceProviderFactory } from '../providers/voice-provider.factory.js';
import { VoiceProvider, VoiceProviderCallbacks, VoiceSessionConfig, FunctionOnlyResponseInfo, EmptyResponseInfo } from '../providers/types.js';
import { ConversationRecorderService } from '../services/recording/conversation-recorder.service.js';
import { TranscriptService } from '../services/transcript.service.js';
import { SummaryService } from '../services/summary.service.js';
import { JobService } from '../services/job/index.js';
import { CallHistoryRepository } from '../repository/call-history.repository.js';
import { ConversationErrorsRepository } from '../repository/conversation-errors.repository.js';
import { ErrorTrackingService, ErrorCategory, ErrorSeverity } from '../services/error-tracking.service.js';
import { SessionStateService, SessionState, SessionEvent } from '../services/session-state.service.js';
import {
  getCaptureCustomerDataTool,
  getEndCallTool,
  getCaptureGreetingDataTool,
  getAvailabilityTool,
  getCreateJobTool,
  getCaptureSlotSelectionTool,
  getCaptureConfirmationResponseTool,
  getCaptureAdditionalHelpResponseTool,
  // Dynamic tool filtering
  ToolCategory,
  getToolCategoryForStep,
  getToolsForCategory
} from '../function-tools.js';
import { FunctionTool } from '../types.js';
import { Env } from '../../../types/env';
import { ConversationStateEngine, SpeechControlEngine } from '../engine/index.js';
import { ElevenLabsTTSClient } from '../providers/elevenlabs/elevenlabs-tts.client.js';
import { ErrorRecoveryService } from '../services/error-recovery.service.js';
import { VoiceDeliveryService } from '../services/voice-delivery.service.js';
import { detectElectricalEmergency, getEmergencySafetyMessage } from '../orchestration/intent-resolver.js';
import { ResponseWatchdog } from '../services/response-watchdog.service.js';
import { getTimeGreeting } from '../orchestration/prompt-builder.js';
import { CallEventLogger } from '../services/call-event-logger.service.js';
import { TradeContextService, TradeContext, createEmptyTradeContext } from '../services/trade-context.service.js';
import { ServiceMatchingService, ServiceMatchResult } from '../services/service-matching.service.js';
import {
  OrchestrationEngine,
  TurnResult,
  UserInput,
  CollectedData as OrchCollectedData,
  Intent,
  Step,
  canExecuteCreateJob,
  getNextRequiredStep,
  getStepDefinition,
  buildValidationErrorPrompt
} from '../orchestration/index.js';

const FILE = 'features/call-session/durable-objects/call-session.do.ts';
const logger = createLogger(FILE);

/**
 * Check if post-call processing is enabled
 * Controls: audio recording, transcript generation, summary generation
 * Defaults: development = false (saves OpenAI tokens), production = true
 */
function isPostCallProcessingEnabled(env: Env): boolean {
  if (env.ENABLE_POST_CALL_PROCESSING !== undefined && env.ENABLE_POST_CALL_PROCESSING !== '') {
    return env.ENABLE_POST_CALL_PROCESSING.toLowerCase() === 'true';
  }
  // Default based on environment
  return env.ENVIRONMENT === 'production';
}

/**
 * Pre-cached filler phrases for immediate playback during LLM processing.
 * Played when Deepgram delivers a transcript — masks the 2-3s latency of
 * function call → process → second inference → TTS cycle.
 */
const FILLER_PHRASES = {
  brief: [
    'Got it.',
    'Sure.',
    'Thank you.',
    'Alright.',
    'Okay, perfect.',
  ],
  action: [
    'Let me check on that for you.',
    'One moment please.',
    'Let me take care of that.',
  ]
} as const;

/**
 * Default configuration for web calls
 */
const DEFAULT_CONFIG = {
  model: 'gpt-4o-realtime-preview-2024-12-17',
  voice: 'marin',
  temperature: 0.6,  // OpenAI Realtime API minimum is 0.6
  maxResponseOutputTokens: 4096,
  // Minimal fallback - the real prompt comes from orchestration engine
  systemPrompt: `You are a professional service coordinator. Help customers schedule service visits. Be professional and concise.`,
  turnDetection: {
    type: 'server_vad',
    threshold: 0.7,  // Increased from 0.65 to reduce false triggers from noise/echo
    prefix_padding_ms: 300,
    silence_duration_ms: 1000, // Fixed silence duration
    create_response: false
  }
};

/**
 * CallSession - Durable Object for managing browser-based WebSocket call sessions
 *
 * Handles direct WebSocket connections from browser clients,
 * connecting them to OpenAI Realtime API with PCM16 audio format.
 */
export class CallSession implements DurableObject {
  // Session identification
  private sessionId: string | null = null;
  private entityId: string | null = null;
  private organizationId: string | null = null;
  private callerTimezone: string | undefined;

  // Configuration
  private entity: any = null;
  private agent: any = null;

  // WebSocket connections
  private browserWs: WebSocket | null = null;

  // State flags
  private isWarmed: boolean = false;
  private isConnected: boolean = false;
  private isCleanedUp: boolean = false;

  // Call tracking
  private callStartTime: Date | null = null;

  // Services
  private voiceProvider: VoiceProvider | null = null;
  private conversationRecorder: any = null;
  private callHistoryRepository: any = null;
  private jobService: JobService | null = null;
  private errorTracker: ErrorTrackingService | null = null;
  private sessionState: SessionStateService | null = null;
  
  
  // Conversation State Engine - tracks customer emotional/cognitive state
  private conversationEngine: ConversationStateEngine | null = null;
  
  
  // Emergency state tracking
  private emergencyResponseCount: number = 0;
  private maxEmergencyResponses: number = 2; // After 2 emergency responses, resume normal flow
  
  // Error Recovery Service - calm error handling with escalation
  private errorRecovery: ErrorRecoveryService | null = null;
  
  // Voice Delivery Service - SSML pauses and timing
  private voiceDelivery: VoiceDeliveryService | null = null;
  
  // Response Watchdog - detects and recovers from "stuck" states
  private responseWatchdog: ResponseWatchdog | null = null;

  // Recovery mutex - prevents concurrent recoveries from different mechanisms
  // (function-only detection, silent response timer, stuck watchdog)
  private isRecoveryInProgress: boolean = false;
  private lastRecoveryTime: number = 0;
  private static readonly RECOVERY_COOLDOWN_MS = 5000; // 5 seconds between recoveries

  /** Tracks async function calls in progress (e.g., get_availability API call).
   *  Prevents checkForMissedFunctionCall from falsely detecting "missed" functions
   *  when response.done fires before an async handler completes. */
  private pendingAsyncFunctionCalls: number = 0;

  // Per-step turn tracking for confusion detection
  // Prevents false repeated_clarification events during normal Deepgram re-processing
  private lastConfusionCheckStep: string | null = null;
  private turnsAtCurrentStep: number = 0;

  // Speech Control Engine - Deepgram ASR + turn state machine (optional, enabled by DEEPGRAM_API_KEY)
  private speechControl: SpeechControlEngine | null = null;

  // ElevenLabs TTS Client - low-latency TTS (optional, enabled by ELEVENLABS_API_KEY)
  private elevenLabsTTS: ElevenLabsTTSClient | null = null;
  private isElevenLabsSpeaking: boolean = false;
  private elevenLabsMarkCounter: number = 0;
  private elevenLabsSpeakingTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private currentResponseMarkName: string | null = null; // Expected mark — stale marks are ignored

  // Pre-cached filler audio for latency masking
  private fillerAudioCache: Map<string, ArrayBuffer> = new Map();
  private lastFillerUsed: string = '';

  // Filler playback coordination
  private isFillerPlaying: boolean = false;
  private fillerAudioBuffer: string[] = [];
  private fillerMarkCounter: number = 0;
  private deferredResponseMark: string | null = null;

  // Call Event Logger - flight recorder for debugging (persisted at session end)
  private callEventLogger: CallEventLogger | null = null;

  // Trade Context - loaded at session start, source of truth for trade config
  private tradeContext: TradeContext = createEmptyTradeContext();
  private tradeContextService: TradeContextService | null = null;
  private serviceMatchingService: ServiceMatchingService = new ServiceMatchingService();

  // Orchestration Engine - deterministic flow control (backend-driven)
  private orchestrationEngine: OrchestrationEngine | null = null;
  
  // Flag to enable orchestration mode (can be toggled for A/B testing)
  private useOrchestration: boolean = true;
  
  // Dynamic tool filtering - reduces tools based on current step to speed up OpenAI function decisions
  private currentToolCategory: ToolCategory = 'FULL';
  private enableDynamicTools: boolean = true; // Can be disabled if issues arise
  
  
  // Session ready promise - resolves when OpenAI confirms session.updated
  private sessionReadyResolve: (() => void) | null = null;
  
  // Pending response delay from policy engine (applied before next response)
  private pendingResponseDelayMs: number = 0;
  
  
  // Farewell timeout - auto-end call if AI says goodbye but doesn't call end_call
  private farewellTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private farewellTimeoutMs: number = 4000; // 4 seconds after farewell
  
  // Track if end_call was requested (to prevent duplicate endings)
  private isEndCallRequested: boolean = false;

  // Semantic reason for call ending — used by all farewell paths (timeout, mark return, etc.)
  // Default 'completed'. Overridden to 'transferred' when end_call(reason="transferred") is called.
  private pendingEndReason: string = 'completed';

  // Booked jobs tracking (for checkpoint)
  private bookedJobs: string[] = [];

  // Sentry error tracking instance (created per-request when SENTRY_DSN is set)
  private sentry: import('toucan-js').Toucan | null = null;

  // Stored system prompt (for per-response instructions that need full context)
  private fullSystemPrompt: string = '';

  /** Prevents double-processing when both Deepgram and OpenAI fire for same utterance */
  private transcriptProcessedForCurrentTurn: boolean = false;

  /** Timestamp when agent stopped speaking — used for echo rejection cooldown */
  private lastAgentStoppedSpeakingAt: number = 0;

  /** Per-turn timing for latency tracking */
  private turnTimingMs: {
    deepgramFlush?: number;
    openaiTranscript?: number;
    orchStart?: number;
    orchEnd?: number;
    responseTrigger?: number;
  } = {};

  /** Tracks if we've warned about Deepgram disconnect (prevents log spam) */
  private deepgramDisconnectWarned: boolean = false;

  /** Listening timeout — re-prompt if user doesn't speak after AI finishes at interactive steps */
  private listeningTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private listeningTimeoutMs: number = 12000; // 12 seconds

  /** Performance metrics accumulator — collected during call, persisted at session end */
  private callPerformanceMetrics = {
    responseLatencies: [] as number[],
    bargeInCount: 0,
    functionCallDurations: [] as number[],
    watchdogRecoveryCount: 0,
    elevenLabsReconnectCount: 0,
  };

  constructor(private state: DurableObjectState, private env: Env) {
    // Properties already initialized above
  }

  /**
   * Handle incoming requests to this Durable Object
   */
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Extract sessionId from path
    const pathParts = url.pathname.split('/').filter(Boolean);
    this.sessionId = pathParts[pathParts.length - 1];

    // WebSocket upgrade request
    if (request.headers.get('Upgrade') === 'websocket') {
      // Extract entityId from query params (set by widget route)
      this.entityId = url.searchParams.get('entityId');
      this.organizationId = url.searchParams.get('organizationId');
      this.callerTimezone = url.searchParams.get('callerTimezone') || undefined;

      if (!this.entityId) {
        logger.error('fetch', 'Missing entityId', { sessionId: this.sessionId });
        return new Response('Bad Request - Missing entityId', { status: 400 });
      }

      // Initialize Sentry for this session (no-op when SENTRY_DSN not set)
      this.sentry = createSentry(this.env, request);
      if (this.sentry) {
        this.sentry.setTag('sessionId', this.sessionId || 'unknown');
        this.sentry.setTag('organizationId', this.organizationId || 'unknown');
        this.sentry.setTag('entityId', this.entityId || 'unknown');
        this.sentry.setTag('aiProvider', this.env.AI_PROVIDER || 'openai');
      }

      return this.handleWebSocketUpgrade(request);
    }

    // Status endpoint
    if (url.pathname.endsWith('/status')) {
      return this.handleStatus();
    }

    return new Response('Not Found', { status: 404 });
  }

  /**
   * Handle WebSocket upgrade from browser
   */
  async handleWebSocketUpgrade(_request: Request): Promise<Response> {
    try {
      logger.info('handleWebSocketUpgrade', 'Browser WebSocket connecting', {
        sessionId: this.sessionId as string,
        entityId: this.entityId
      });

      const webSocketPair = new WebSocketPair();
      const [client, server] = Object.values(webSocketPair);

      this.browserWs = server;
      this.browserWs.accept();

      this.browserWs.addEventListener('message', this.handleBrowserMessage.bind(this));
      this.browserWs.addEventListener('close', this.handleBrowserClose.bind(this));
      this.browserWs.addEventListener('error', (e) => {
        logger.error('handleWebSocketUpgrade', e as any, { message: 'Browser WebSocket error', sessionId: this.sessionId });
      });

      return new Response(null, {
        status: 101,
        webSocket: client
      });

    } catch (error) {
      logger.error('handleWebSocketUpgrade', error, {
        message: 'WebSocket upgrade failed',
        sessionId: this.sessionId
      });
      return new Response('WebSocket upgrade failed', { status: 500 });
    }
  }

  /**
   * Handle incoming messages from browser
   */
  async handleBrowserMessage(event: MessageEvent): Promise<void> {
    try {
      const message = JSON.parse(event.data);

      switch (message.type) {
        case 'session.start':
          await this.handleSessionStart(message);
          break;

        case 'audio.data':
          this.handleAudioData(message);
          break;

        case 'session.end':
          await this.handleSessionEnd(message);
          break;

        case 'mark':
          // Browser sends mark back when audio finishes playing
          this.handleBrowserMark(message.name);
          break;

        default:
          logger.warn('handleBrowserMessage', 'Unknown message type', {
            sessionId: this.sessionId as string,
            type: message.type
          });
      }
    } catch (error) {
      logger.error('handleBrowserMessage', error, {
        message: 'Failed to handle browser message',
        sessionId: this.sessionId
      });
      this.sendToBrowser({
        type: 'error',
        code: 'MESSAGE_ERROR',
        message: 'Failed to process message'
      });
    }
  }

  /**
   * Handle session start from browser
   */
  async handleSessionStart(_message: any) {
    this.callStartTime = new Date();
    this.isConnected = true;

    logger.info('handleSessionStart', 'Session starting', {
      sessionId: this.sessionId as string,
      entityId: this.entityId
    });

    try {
      // Initialize services FIRST (includes error tracker)
      await this.initializeServices();

      // Transition to connecting state
      if (this.sessionState) {
        await this.sessionState.transition(SessionEvent.START_REQUESTED);
        this.sessionState.updateHealth({ browserConnected: true });
      }

      // Load entity and agent configuration
      await this.loadConfiguration();

      // Start greeting pre-synthesis in parallel with voice provider init.
      // Uses ElevenLabs REST API to generate a deterministic greeting audio
      // so we can play it immediately when the session is ready (~50ms vs ~1.5s).
      let cachedGreetingAudio: ArrayBuffer | null = null;
      let greetingText: string | null = null;
      let greetingPromise: Promise<ArrayBuffer | null> | null = null;

      const elevenLabsEnabled = this.env.USE_ELEVENLABS !== 'false';
      if (elevenLabsEnabled && this.env.ELEVENLABS_API_KEY && this.env.ELEVENLABS_VOICE_ID) {
        greetingText = this.buildGreetingText();
        greetingPromise = ElevenLabsTTSClient.synthesize({
          apiKey: this.env.ELEVENLABS_API_KEY,
          voiceId: this.env.ELEVENLABS_VOICE_ID,
          modelId: this.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5',
          text: greetingText
        }).catch((err) => {
          logger.warn('handleSessionStart', 'Greeting pre-synthesis failed, will use LLM', {
            sessionId: this.sessionId,
            error: String(err)
          });
          return null;
        });
      }

      // Filler pre-synthesis disabled — filler injection caused disjointed audio experience.
      // Keeping FILLER_PHRASES and infrastructure intact for future iteration.

      // Connect to Voice Provider (OpenAI or Gemini based on AI_PROVIDER env)
      // This runs in parallel with the greeting + filler pre-synthesis above
      await this.connectToVoiceProvider();

      // Guard: session may have ended during voice provider connection
      if (this.isCleanedUp) {
        logger.warn('handleSessionStart', 'Session cleaned up during provider connect, aborting start', {
          sessionId: this.sessionId
        });
        return;
      }

      // Update session state
      if (this.sessionState) {
        await this.sessionState.transition(SessionEvent.OPENAI_CONNECTED);
        this.sessionState.updateHealth({ openaiConnected: true });
      }

      // Create call history record
      await this.createCallRecord();

      // Safety net: force cleanup if session doesn't end within 30 minutes
      try {
        this.state.storage.setAlarm(Date.now() + 30 * 60 * 1000);
      } catch (_) { /* ignore — alarm is best-effort safety net */ }

      // Send ready message to browser
      this.sendToBrowser({
        type: 'session.ready',
        sessionId: this.sessionId
      });

      // CRITICAL: Wait for OpenAI to confirm session is configured before greeting
      // This prevents race condition where response.create runs before session.update is processed
      // The session.update contains our system prompt - without this wait, AI uses default personality
      const sessionReady = new Promise<void>((resolve) => {
        this.sessionReadyResolve = resolve;
        // Fallback timeout in case session.updated never arrives
        setTimeout(resolve, 2000);
      });
      await sessionReady;

      // Resolve greeting pre-synthesis (should be done by now — ran in parallel with provider init)
      if (greetingPromise) {
        cachedGreetingAudio = await greetingPromise;
      }

      // Filler pre-synthesis resolution removed (filler disabled)

      // Trigger initial AI greeting
      if (this.voiceProvider?.isConnected()) {
        if (this.useOrchestration && this.orchestrationEngine) {
          // Update tools to GREETING category (latency optimization)
          this.updateToolsForStep('greeting');

          if (cachedGreetingAudio && greetingText) {
            // === PRE-CACHED GREETING PATH ===
            // Play pre-synthesized audio immediately (~50ms to first audio)
            // instead of LLM inference + TTS pipeline (~1.5s)
            logger.info('handleSessionStart', 'Playing pre-cached greeting', {
              sessionId: this.sessionId,
              audioBytes: cachedGreetingAudio.byteLength,
              greetingTextLength: greetingText.length
            });

            // 1. Inject greeting as assistant message in OpenAI conversation history
            //    so the LLM knows it already greeted (won't re-greet on next turn)
            this.voiceProvider.sendConversationItem({
              type: 'message',
              role: 'assistant',
              content: [{ type: 'text', text: greetingText }]
            });

            // 2. Send pre-cached audio to browser in chunks
            this.sendCachedAudioToBrowser(cachedGreetingAudio);

            // 3. Orchestration stays on 'greeting' step
            //    When customer responds, Turn 2 handles capture_greeting_data normally

          } else {
            // === LLM GREETING FALLBACK (current behavior, unchanged) ===
            const greetingPrompt = this.orchestrationEngine.buildCurrentPrompt();
            this.triggerOrchestrationResponse(greetingPrompt.instructions, false);

            logger.info('handleSessionStart', 'Triggering orchestrated greeting (LLM fallback)', {
              sessionId: this.sessionId,
              step: this.orchestrationEngine.getCurrentStep(),
              instructionLength: greetingPrompt.instructions.length
            });
          }
        } else {
          // Legacy mode - let LLM decide
          logger.info('handleSessionStart', 'Triggering initial AI greeting with configured prompt', {
            sessionId: this.sessionId,
            promptLength: this.fullSystemPrompt?.length
          });
          (this.voiceProvider as any).createResponse({ max_output_tokens: 150 }, 'handleSessionStart_legacy');
        }
      }

      logger.success('handleSessionStart', 'Session started', { sessionId: this.sessionId });

    } catch (error) {
      logger.error('handleSessionStart', error, {
        message: 'Session start failed',
        sessionId: this.sessionId as string,
        stack: (error as Error).stack
      });

      // Track error
      if (this.errorTracker) {
        await this.errorTracker.trackSessionError('start', error as Error, {
          entityId: this.entityId
        });
      }

      // Transition to failed state
      if (this.sessionState) {
        await this.sessionState.transition(SessionEvent.ERROR);
      }

      this.sendToBrowser({
        type: 'error',
        code: 'SESSION_START_FAILED',
        message: (error as Error).message || 'Failed to start session'
      });

      // Ensure call record doesn't stay stuck in 'in-progress'
      if (!this.isCleanedUp && this.callHistoryRepository) {
        try {
          await this.endSession('connection_error');
        } catch (endError) {
          logger.error('handleSessionStart', endError as Error, {
            message: 'endSession also failed during start recovery',
            sessionId: this.sessionId
          });
        }
      }
    }
  }

  /**
   * Load entity and agent configuration from database
   */
  async loadConfiguration() {
    if (!this.entityId) {
      logger.warn('loadConfiguration', 'No entityId - using defaults', { sessionId: this.sessionId });
      return;
    }

    try {
      // Load entity
      const entityResult = await this.env.DB.prepare(`
        SELECT e.*, a.prompt as agent_prompt, a.name as agent_name
        FROM entities e
        LEFT JOIN agents a ON a.organization_id = e.organization_id AND a.status = 'active'
        WHERE e.id = ?
      `).bind(this.entityId).first();

      if (entityResult) {
        this.entity = entityResult;
        this.organizationId = entityResult.organization_id as any;

        if (entityResult.agent_prompt) {
          this.agent = {
            name: entityResult.agent_name,
            prompt: entityResult.agent_prompt
          };
        }
      }

      // Load trade context (multi-trade configuration)
      this.tradeContextService = new TradeContextService(this.env.DB);
      this.tradeContext = await this.tradeContextService.loadForEntity(this.entityId);

      logger.success('loadConfiguration', 'Configuration loaded', {
        sessionId: this.sessionId as string,
        entityId: this.entityId,
        hasAgent: !!this.agent,
        tradeCount: this.tradeContext.availableTrades.length,
        resolvedTrade: this.tradeContext.resolvedTrade?.name || null,
      });

    } catch (error) {
      logger.error('loadConfiguration', error, { sessionId: this.sessionId });
    }
  }

  /**
   * Initialize services
   */
  async initializeServices() {
    // Initialize error tracking service FIRST (for capturing errors during init)
    this.errorTracker = new ErrorTrackingService(
      this.sessionId as string,
      async (error) => {
        logger.error('initializeServices', '🚨 ALERT: Critical error', {
          sessionId: this.sessionId,
          error: error.code,
          message: error.message
        });

        // Send to Sentry when available
        if (this.sentry) {
          this.sentry.setTag('errorCategory', error.category);
          this.sentry.setTag('errorSeverity', error.severity);
          this.sentry.setTag('provider', error.provider);
          if (error.step) this.sentry.setTag('step', error.step);
          this.sentry.captureException(
            new Error(`[${error.severity}] ${error.code}: ${error.message}`)
          );
        }
      }
    );

    // Initialize session state service
    this.sessionState = new SessionStateService(
      this.sessionId as string,
      {
        onStateChange: (oldState, newState, event) => {
          logger.info('initializeServices', `Session state: ${oldState} → ${newState}`, {
            sessionId: this.sessionId,
            event
          });
        },
        onCriticalState: async (state, reason) => {
          // Ensure data is saved on critical state
          await this.saveCheckpoint();
        }
      }
    );

    // Initialize repositories
    this.callHistoryRepository = new CallHistoryRepository(this.env.DB);


    // Initialize job service with D1 database for persistent storage
    const orgId = this.organizationId ? parseInt(this.organizationId as string, 10) : 1;
    this.jobService = new JobService(orgId, this.env.DB);


    // Initialize conversation state engine (tracks customer emotional/cognitive state)
    this.conversationEngine = new ConversationStateEngine(this.sessionId as string);
    
    
    // Initialize error recovery service (calm error handling with escalation)
    this.errorRecovery = new ErrorRecoveryService(this.sessionId as string);
    
    // Initialize voice delivery service (SSML pauses and timing)
    this.voiceDelivery = new VoiceDeliveryService(this.sessionId as string);
    
    // Initialize response watchdog (detects and recovers from stuck states)
    // With recovery mutex, we can use longer thresholds to avoid false triggers
    this.responseWatchdog = new ResponseWatchdog(
      this.sessionId as string,
      () => this.handleStuckRecovery(),
      {
        stuckThresholdMs: 4000,           // 4 seconds - main stuck detection after user speech
        silentResponseThresholdMs: 3500   // 3.5 seconds - balances function continuation (1-2s) with faster silence detection
      }
    );
    
    // Initialize call event logger (flight recorder for debugging)
    this.callEventLogger = new CallEventLogger(this.sessionId as string);
    if (this.errorTracker) {
      this.errorTracker.setEventLogger(this.callEventLogger);
    }

    // Initialize orchestration engine (deterministic flow control)
    // This replaces LLM-driven flow with backend-driven flow
    if (this.useOrchestration) {
      this.orchestrationEngine = new OrchestrationEngine(this.sessionId as string, this.tradeContext);
      this.orchestrationEngine.timezone = this.callerTimezone || this.entity?.timezone as string | undefined;
      logger.info('initializeServices', 'Orchestration engine initialized', {
        sessionId: this.sessionId,
        hasTradeContext: this.tradeContext.availableTrades.length > 0,
      });
    }

    // Initialize speech control engine (Deepgram ASR + turn state machine)
    // Optional: only enabled when DEEPGRAM_API_KEY is configured
    if (this.env.DEEPGRAM_API_KEY) {
      const deepgramModel = this.env.DEEPGRAM_MODEL || 'nova-2';
      const isFlux = deepgramModel.startsWith('flux');

      this.speechControl = new SpeechControlEngine(
        this.sessionId as string,
        {
          apiKey: this.env.DEEPGRAM_API_KEY,
          model: deepgramModel,
          sampleRate: 24000,
          encoding: 'linear16',
          channels: 1,
          // Nova-2 specific (ignored by Flux client)
          interimResults: true,
          punctuate: true,
          smartFormat: true,
          endpointing: 700,         // 700ms — tolerates natural mid-sentence pauses
          utteranceEndMs: 1000,     // Fires UtteranceEnd after 1000ms silence
          vadEvents: true,          // Enables SpeechStarted events for barge-in
          // Flux specific (ignored by Nova-2 client)
          // NOTE: Do NOT set eotThreshold — Flux's default works best for general speech.
          // A raised threshold (0.75) caused missed EndOfTurns and let OpenAI win the race.
          // For digit sequences (phone), accept occasional premature EndOfTurn + re-prompt.
          ...(isFlux ? {
            eotTimeoutMs: 5000,     // Max silence before forced turn end
          } : {}),
        },
        {
          onFinalTranscript: (transcript, confidence) => {
            const now = Date.now();

            // User spoke — clear listening timeout (they're engaged)
            this.clearListeningTimeout();

            // Skip if already processed (OpenAI was faster, or agent is speaking)
            if (this.transcriptProcessedForCurrentTurn) {
              logger.info('initializeServices', '⏭️ Deepgram skipped - OpenAI won the race', {
                sessionId: this.sessionId,
                deepgramArrival: now,
                openaiArrival: this.turnTimingMs.openaiTranscript,
                delta_ms: this.turnTimingMs.openaiTranscript
                  ? now - this.turnTimingMs.openaiTranscript : 0
              });
              return;
            }

            // Mark as processed before any work
            this.transcriptProcessedForCurrentTurn = true;
            this.turnTimingMs.deepgramFlush = now;

            // Check if this step needs LLM function calls for selection/confirmation.
            // Only steps where the user must CHOOSE from options or CONFIRM an action
            // go through the LLM function path (skip processTurn, inject + createResponse).
            //
            // DO NOT add phone/address here — they need processTurn to advance state.step.
            // Without processTurn, the stored step never advances, and handleDataCapture
            // rejects the LLM's function call as "skipping ahead".
            const currentStep = this.orchestrationEngine?.getState()?.step;
            let needsLLMFunction = false;
            let stepDef: ReturnType<typeof getStepDefinition> | null = null;
            if (currentStep) {
              stepDef = getStepDefinition(currentStep);
              // Note: validator === 'confirmation' intentionally excluded.
              // offer_additional_help has this validator but must go through processTurn()
              // so actionResults gets stripped (line 175-176 in orchestration.engine.ts).
              // final_confirmation is covered by isConfirmation instead.
              needsLLMFunction = !!(stepDef.isConfirmation ||
                stepDef.validator === 'slot');
            }

            if (needsLLMFunction) {
              // Send user transcript to browser for live display
              // (this path skips processUserTranscript which normally handles sendToBrowser)
              this.sendToBrowser({ type: 'transcript', role: 'user', text: transcript });

              logger.info('initializeServices', '🚀 Deepgram won the race — LLM-dependent step, triggering function call', {
                sessionId: this.sessionId,
                step: currentStep,
                transcript: transcript.substring(0, 80),
                confidence,
              });

              // Inject transcript for LLM context
              if (this.voiceProvider?.isConnected()) {
                this.voiceProvider.sendConversationItem({
                  type: 'message',
                  role: 'user',
                  content: [{ type: 'input_text', text: transcript }]
                });

                // Build step-specific instructions so the LLM knows exactly which
                // function to call and any constraints (e.g., "don't confirm verbally").
                // Prefix with extraction directive since the user already responded.
                let llmFunctionInstructions: any = {};
                if (this.orchestrationEngine) {
                  const stepPrompt = this.orchestrationEngine.buildCurrentPrompt();
                  llmFunctionInstructions = {
                    instructions: `⚠️ IMPORTANT: The customer has ALREADY answered in their last message. DO NOT re-ask. IMMEDIATELY call the appropriate function to capture their response. You may briefly acknowledge.\n\n${stepPrompt.instructions}`
                  };
                }
                // Filler audio injection disabled — caused disjointed "Got it... [silence]... question"
                // pattern that was worse than natural latency. Keeping infrastructure for future use.

                if (typeof (this.voiceProvider as any).createResponse === 'function') {
                  (this.voiceProvider as any).createResponse(llmFunctionInstructions, 'deepgram_llm_dependent_step');
                  // Notify watchdog that a function call is expected — prevents
                  // premature STUCK STATE when OpenAI takes >2s to process and
                  // call the function tool.
                  this.responseWatchdog?.onFunctionCallStarted();
                }
              }
            } else {
              logger.info('initializeServices', '🚀 Deepgram won the race — injecting transcript', {
                sessionId: this.sessionId,
                transcript: transcript.substring(0, 80),
                confidence,
                deepgramFlushTimestamp: now
              });

              // Inject transcript as text user message into OpenAI conversation.
              // This MUST happen BEFORE processUserTranscript, which eventually calls
              // response.create. The LLM needs the user's words to make function calls.
              if (this.voiceProvider?.isConnected()) {
                this.voiceProvider.sendConversationItem({
                  type: 'message',
                  role: 'user',
                  content: [{ type: 'input_text', text: transcript }]
                });
              }

              // Filler audio injection disabled — caused disjointed "Got it... [silence]... question"
              // pattern that was worse than natural latency. Keeping infrastructure for future use.

              // Run the same orchestration pipeline as OpenAI's onTranscript
              // Pass 'deepgram' source so the prompt gets an extraction prefix —
              // without it, the realtime mini model often re-asks instead of
              // calling capture_customer_data for the data already in the transcript.
              this.processUserTranscript(transcript, 'deepgram');
            }

            // Same side effects as the OpenAI onTranscript callback
            this.clearFarewellTimeout();
            this.responseWatchdog?.onUserSpeechComplete();
          },
          onInterimTranscript: (_transcript) => {
            // Available for future live captions
          },
          onBargeIn: () => {
            this.clearElevenLabsSpeakingTimeout();
            this.currentResponseMarkName = null; // Invalidate — browser may still send stale mark
            this.callEventLogger?.emitProviderEvent({ provider: 'deepgram', event: 'barge_in' });
            this.callPerformanceMetrics.bargeInCount++;
            // In text-only mode, OpenAI finishes text before ElevenLabs finishes audio.
            // Only cancel if OpenAI still has an active response.
            if (this.voiceProvider?.isResponseInProgress()) {
              this.voiceProvider.cancelResponse();
            }
            // Stop ElevenLabs audio generation (if active)
            if (this.elevenLabsTTS?.isConnected()) {
              this.elevenLabsTTS.interrupt();
              this.isElevenLabsSpeaking = false;
            }
            // Cancel filler if playing (discard buffered audio)
            if (this.isFillerPlaying) {
              this.onFillerComplete('barge_in');
            }
            // Reset turn state — the el-response-* mark will never arrive
            // because audio playback was interrupted by barge-in.
            // Without this, transcriptProcessedForCurrentTurn stays true
            // and all subsequent Deepgram transcripts are permanently skipped.
            this.transcriptProcessedForCurrentTurn = false;
            this.turnTimingMs = {};
            this.lastAgentStoppedSpeakingAt = Date.now();
            this.conversationRecorder?.setAISpeaking(false);
          },
          onError: (error) => {
            logger.error('initializeServices', error, {
              sessionId: this.sessionId,
              component: 'speechControl'
            });
            // Track for persistence to conversation_errors table
            const dgError = error instanceof Error ? error : new Error(String(error));
            const dgCode = this.extractDeepgramErrorCode(dgError.message);
            const dgSeverity = this.classifyDeepgramSeverity(dgError.message);
            this.errorTracker?.trackProviderError(
              'deepgram',
              dgError,
              dgCode,
              dgSeverity,
              { sessionId: this.sessionId },
              this.orchestrationEngine?.getCurrentStep()
            );
          }
        }
      );

      try {
        await this.speechControl.connect();
        logger.info('initializeServices', 'Speech control engine initialized (Deepgram ASR)', {
          sessionId: this.sessionId
        });
        this.callEventLogger?.emitProviderEvent({ provider: 'deepgram', event: 'connected' });
      } catch (error) {
        // Non-fatal: system works without Deepgram
        logger.error('initializeServices', error as Error, {
          sessionId: this.sessionId,
          component: 'speechControl',
          message: 'Deepgram connection failed - continuing without ASR'
        });
        this.callEventLogger?.emitProviderEvent({ provider: 'deepgram', event: 'error', details: { message: (error as Error).message?.substring(0, 200) } });
        this.speechControl = null;
      }
    }

    // Initialize ElevenLabs TTS client (optional — low-latency TTS)
    // When configured, agent audio is generated by ElevenLabs instead of OpenAI.
    // Falls back to OpenAI TTS if ElevenLabs connection fails.
    // Disabled when USE_ELEVENLABS = 'false' even if credentials are present.
    if (this.env.USE_ELEVENLABS !== 'false' && this.env.ELEVENLABS_API_KEY && this.env.ELEVENLABS_VOICE_ID) {
      this.elevenLabsTTS = new ElevenLabsTTSClient(
        {
          apiKey: this.env.ELEVENLABS_API_KEY,
          voiceId: this.env.ELEVENLABS_VOICE_ID,
          modelId: this.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5',
          outputFormat: 'pcm_24000',
          voiceSettings: {
            stability: 0.5,
            similarityBoost: 0.75,
            speed: 1.0
          }
        },
        {
          onAudioReceived: (audioBase64: string) => {
            // === FILLER BUFFERING ===
            // If filler audio is still playing in browser, buffer the real response
            // audio to prevent overlap. Buffered audio is flushed when filler mark arrives.
            if (this.isFillerPlaying) {
              this.fillerAudioBuffer.push(audioBase64);
              // Still track speaking state for first chunk (real response has started)
              if (!this.isElevenLabsSpeaking) {
                this.isElevenLabsSpeaking = true;
                if (this.conversationRecorder) {
                  this.conversationRecorder.setAISpeaking(true);
                }
                this.responseWatchdog?.onAIResponseStarted();
              }
              // Record buffered audio immediately (even though browser delivery is deferred)
              if (this.conversationRecorder) {
                this.conversationRecorder.addAIAudio(audioBase64);
              }
              // Reset speaking watchdog on buffered chunks too
              this.clearElevenLabsSpeakingTimeout();
              this.elevenLabsSpeakingTimeoutId = setTimeout(() => {
                this.forceResetElevenLabsSpeakingState();
              }, 15000);
              return; // Don't send to browser yet
            }
            // === END FILLER BUFFERING ===

            // First audio chunk — set speaking state
            if (!this.isElevenLabsSpeaking) {
              this.isElevenLabsSpeaking = true;
              this.clearListeningTimeout(); // AI is speaking, cancel any re-prompt timer
              if (this.conversationRecorder) {
                this.conversationRecorder.setAISpeaking(true);
              }
              this.responseWatchdog?.onAIResponseStarted();
              this.speechControl?.setAgentSpeaking(true);
              // Collect per-turn latency for performance metrics
              const latency = this.voiceProvider?.getLastTurnLatencyMs?.();
              if (latency != null) {
                this.callPerformanceMetrics.responseLatencies.push(latency);
              }
            }

            // Reset speaking watchdog on EVERY audio chunk (not just the first).
            // This ensures the watchdog fires 15s after the LAST chunk,
            // not 15s after the first — critical for long responses.
            this.clearElevenLabsSpeakingTimeout();
            this.elevenLabsSpeakingTimeoutId = setTimeout(() => {
              this.forceResetElevenLabsSpeakingState();
            }, 15000);

            // Send audio to browser (same format as OpenAI audio)
            this.sendToBrowser({
              type: 'audio.data',
              audio: audioBase64,
              sampleRate: 24000,
              timestamp: Date.now()
            });

            // Record AI audio
            if (this.conversationRecorder) {
              this.conversationRecorder.addAIAudio(audioBase64);
            }
          },
          onGenerationComplete: () => {
            // Generation done — audio fully sent to browser.
            // Shorten watchdog: now only waiting for browser mark return.
            this.clearElevenLabsSpeakingTimeout();
            this.elevenLabsSpeakingTimeoutId = setTimeout(() => {
              this.forceResetElevenLabsSpeakingState();
            }, 10000);

            logger.info('elevenLabsTTS', 'Generation complete, waiting for mark', {
              sessionId: this.sessionId,
              markTimeoutMs: 10000
            });

            // Audio generation finished — queue mark for playback completion tracking
            this.elevenLabsMarkCounter++;
            const isCallEnding = this.isEndCallRequested;
            const markName = isCallEnding
              ? `el-farewell-${this.elevenLabsMarkCounter}`
              : `el-response-${this.elevenLabsMarkCounter}`;

            // Track as the current valid mark — stale marks from interrupted responses are ignored
            this.currentResponseMarkName = markName;

            // CRITICAL: If filler is playing, real audio chunks are BUFFERED in the DO
            // and haven't been sent to browser yet. Sending the mark now would cause
            // the browser to receive it BEFORE the real audio → premature turn reset.
            // Defer the mark until after buffer flush in onFillerComplete.
            if (this.isFillerPlaying || this.fillerAudioBuffer.length > 0) {
              this.deferredResponseMark = markName;
              logger.info('elevenLabsTTS', 'Deferring response mark until filler completes', {
                sessionId: this.sessionId,
                deferredMark: markName,
                isFillerPlaying: this.isFillerPlaying,
                bufferedChunks: this.fillerAudioBuffer.length
              });
            } else {
              // Send mark to browser (browser sends it back when audio finishes playing)
              this.sendToBrowser({ type: 'mark', name: markName });
            }

            // If farewell, notify browser and start safety timeout
            if (isCallEnding) {
              this.sendToBrowser({ type: 'call.ending' });

              if (!this.farewellTimeoutId) {
                this.farewellTimeoutId = setTimeout(() => {
                  if (!this.isCleanedUp) {
                    logger.info('elevenLabsTTS', 'Farewell safety timeout — ending call', {
                      sessionId: this.sessionId
                    });
                    this.endSession(this.pendingEndReason);
                  }
                }, this.farewellTimeoutMs);
              }
            }
          },
          onError: (error: Error) => {
            // Non-fatal: system falls back to OpenAI TTS
            logger.warn('elevenLabsTTS', 'ElevenLabs error (non-fatal)', {
              sessionId: this.sessionId,
              error: error.message
            });
            // Track for persistence to conversation_errors table
            const errorCode = this.extractElevenLabsErrorCode(error.message);
            const elSeverity = this.classifyElevenLabsSeverity(error.message);
            this.errorTracker?.trackProviderError(
              'elevenlabs',
              error,
              errorCode,
              elSeverity,
              { sessionId: this.sessionId },
              this.orchestrationEngine?.getCurrentStep()
            );

            // Permanent failure: non-retryable errors (invalid_api_key, quota_exceeded)
            // or max reconnects exhausted. Switch OpenAI back to audio mode immediately.
            const NON_RETRYABLE = ['invalid_api_key', 'quota_exceeded', 'unauthorized'];
            const isPermanent = error.message.includes('max reconnect')
              || NON_RETRYABLE.some(e => error.message.includes(e));
            if (isPermanent) {
              logger.info('elevenLabsTTS', 'ElevenLabs permanently failed — falling back to OpenAI TTS', {
                sessionId: this.sessionId,
                reason: error.message.substring(0, 80)
              });
              this.elevenLabsTTS = null;
              this.voiceProvider?.setTextOnlyMode?.(false);
            }
          }
        }
      );

      try {
        await this.elevenLabsTTS.connect();
        logger.info('initializeServices', 'ElevenLabs TTS client initialized', {
          sessionId: this.sessionId,
          model: this.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5',
          voiceId: this.env.ELEVENLABS_VOICE_ID
        });
        this.callEventLogger?.emitProviderEvent({ provider: 'elevenlabs', event: 'connected' });
      } catch (error) {
        // Non-fatal: system works without ElevenLabs (falls back to OpenAI TTS)
        logger.warn('initializeServices', 'ElevenLabs connection failed — continuing with OpenAI TTS', {
          sessionId: this.sessionId,
          error: (error as Error).message
        });
        this.callEventLogger?.emitProviderEvent({ provider: 'elevenlabs', event: 'error', details: { message: (error as Error).message?.substring(0, 200) } });
        this.elevenLabsTTS = null;
      }
    }

    // Initialize conversation recorder (only if post-call processing is enabled)
    const postCallEnabled = isPostCallProcessingEnabled(this.env);
    if (postCallEnabled && this.env.R2_BUCKET) {
      this.conversationRecorder = new ConversationRecorderService(
        this.sessionId as string,
        this.env.R2_BUCKET,
        24000 // 24kHz sample rate for web calls
      );
      logger.info('initializeServices', 'Conversation recorder initialized', { sessionId: this.sessionId });
    } else {
      logger.info('initializeServices', 'Post-call processing disabled - skipping recorder', { 
        sessionId: this.sessionId,
        postCallEnabled,
        hasR2Bucket: !!this.env.R2_BUCKET,
        environment: this.env.ENVIRONMENT 
      });
    }

    logger.info('initializeServices', 'Services initialized', { sessionId: this.sessionId });
  }

  /**
   * Save checkpoint of current session data
   * Called on critical states to ensure data is not lost
   */
  private async saveCheckpoint(): Promise<void> {
    if (!this.sessionState) return;

    // Get data from orchestration engine (single source of truth)
    const orchestrationData = this.orchestrationEngine?.getState().collectedData || {};
    const capturedData = this.formatOrchestrationData(orchestrationData);
    const tokenUsage = this.voiceProvider?.getTokenUsage() || null;

    this.sessionState.createCheckpoint(
      capturedData,
      tokenUsage,
      this.bookedJobs,
      {
        entityId: this.entityId,
        organizationId: this.organizationId
      }
    );

    logger.info('saveCheckpoint', 'Checkpoint saved', {
      sessionId: this.sessionId,
      capturedFields: Object.keys(capturedData).length,
      hasTokenUsage: !!tokenUsage
    });
  }

  /**
   * Connect to Voice Provider (OpenAI or Gemini based on AI_PROVIDER env)
   */
  async connectToVoiceProvider() {
    // Create provider based on AI_PROVIDER environment variable
    this.voiceProvider = VoiceProviderFactory.fromEnv(this.env);

    logger.info('connectToVoiceProvider', 'Connecting to voice provider', {
      sessionId: this.sessionId,
      provider: this.voiceProvider.providerType
    });

    // Connect to the provider
    await this.voiceProvider.connect();
    this.isWarmed = true;

    // Guard: browser may have disconnected during the connect() await,
    // triggering endSession() which nulls voiceProvider
    if (!this.voiceProvider || this.isCleanedUp) {
      logger.warn('connectToVoiceProvider', 'Session ended during connect, aborting', {
        sessionId: this.sessionId
      });
      return;
    }

    // Initialize message handler with callbacks
    const callbacks: VoiceProviderCallbacks = {
      onAudioReceived: (audio: string, sampleRate: number) => {
        // Clear recovery flag - audio is flowing, recovery succeeded
        this.isRecoveryInProgress = false;

        // When ElevenLabs is active, suppress OpenAI audio
        // (ElevenLabs handles TTS; OpenAI audio is fallback only)
        if (this.elevenLabsTTS?.isConnected()) {
          return;
        }

        // Send audio to browser
        this.sendToBrowser({
          type: 'audio.data',
          audio: audio,
          sampleRate: sampleRate,
          timestamp: Date.now()
        });

        // Record AI audio
        if (this.conversationRecorder) {
          this.conversationRecorder.addAIAudio(audio);
        }
      },
      onFunctionCall: async (call) => {
        await this.handleFunctionCall(call.name, call.arguments, call.callId);
      },
      onDataCaptured: (field: string, value: string, callId: string) => {
        this.handleDataCapture(field, value, callId);
      },
      onTranscript: (text: string, role: 'user' | 'assistant') => {
        if (role === 'user') {
          const now = Date.now();
          this.turnTimingMs.openaiTranscript = now;

          // Echo rejection: skip transcripts arriving too soon after agent stopped speaking.
          // The user's microphone picks up the agent's audio, and OpenAI transcribes it
          // as user speech. This typically arrives 200-800ms after the speaking state ends.
          const msSinceAgentStopped = this.lastAgentStoppedSpeakingAt > 0
            ? now - this.lastAgentStoppedSpeakingAt : Infinity;
          if (msSinceAgentStopped < 1000) {
            logger.info('connectToVoiceProvider', '⏭️ OpenAI transcript rejected — likely echo (too soon after agent stopped)', {
              sessionId: this.sessionId,
              transcript: text?.substring(0, 50),
              msSinceAgentStopped
            });
            return;
          }

          // Dedup: if Deepgram already processed this turn, skip OpenAI's transcript
          if (this.transcriptProcessedForCurrentTurn) {
            logger.info('connectToVoiceProvider', '⏭️ OpenAI transcript skipped - Deepgram won the race', {
              sessionId: this.sessionId,
              transcript: text?.substring(0, 50),
              openaiArrival: now,
              deepgramArrival: this.turnTimingMs.deepgramFlush,
              deepgramWonBy_ms: this.turnTimingMs.deepgramFlush
                ? now - this.turnTimingMs.deepgramFlush : 0
            });
            return;
          }

          // OpenAI-driven fallback (Deepgram didn't fire first)
          this.transcriptProcessedForCurrentTurn = true;
          logger.info('connectToVoiceProvider', '🐢 OpenAI won the race (Deepgram was slower)', {
            sessionId: this.sessionId,
            openaiArrival: now
          });
          this.processUserTranscript(text);
          // User spoke - clear farewell timeout (they might have a follow-up)
          this.clearFarewellTimeout();
          // Notify watchdog - expecting AI response
          this.responseWatchdog?.onUserSpeechComplete();
        } else if (role === 'assistant') {
          // Send AI transcript to browser for live display
          this.sendToBrowser({ type: 'transcript', role: 'assistant', text });
          // Check if AI said a farewell message - start fallback timeout
          this.checkForFarewellAndStartTimeout(text);
          // Notify watchdog - AI responded
          this.responseWatchdog?.onAIResponseComplete();
        }
      },
      onCallEndRequested: (reason: string | null) => {
        logger.info('connectToVoiceProvider', 'AI requested call end', {
          sessionId: this.sessionId as string,
          reason,
          isEndCallRequested: this.isEndCallRequested
        });
        
        // Clear farewell timeout - end_call was properly called
        this.clearFarewellTimeout();
        
        // SAFETY GUARD: Block end_call during emergencies or high-urgency situations
        const state = this.conversationEngine?.getState();
        if (state && state.urgency === 'high') {
          logger.warn('connectToVoiceProvider', '🚫 BLOCKED end_call during emergency - customer safety', {
            sessionId: this.sessionId as string,
            urgency: state.urgency,
            emotion: state.emotion,
            reason,
            turnCount: state.turnCount
          });
          
          // Send safety response instead of ending
          this.sendEmergencySafetyResponse();
          return; // DO NOT end the call
        }
        
        // Also block if customer is distressed and asking for help
        if (state && state.emotion === 'distressed' && state.turnCount <= 3) {
          logger.warn('connectToVoiceProvider', '🚫 BLOCKED end_call - distressed customer needs help', {
            sessionId: this.sessionId as string,
            emotion: state.emotion,
            turnCount: state.turnCount,
            reason
          });
          
          // Send supportive response instead
          this.sendDistressedCustomerResponse();
          return; // DO NOT end the call
        }
        
        // Add buffer to ensure farewell audio finishes playing
        // The farewell message "Thank you so much for calling! Have a wonderful day. Goodbye!"
        // takes about 3 seconds to speak, so we wait before ending the session
        setTimeout(() => {
          if (!this.isCleanedUp) {
            this.endSession(this.pendingEndReason);
          }
        }, 3000); // 3 seconds buffer for farewell audio to finish
      },
      onMarkQueued: (markName: string) => {
        // When ElevenLabs is active, it queues its own marks (el-response-*, el-farewell-*)
        // Suppress OpenAI marks to avoid duplicate speaking state changes
        if (this.elevenLabsTTS?.isConnected()) {
          return;
        }

        // Send mark to browser
        this.sendToBrowser({ type: 'mark', name: markName });
        if (markName && markName.startsWith('farewell-')) {
          this.sendToBrowser({ type: 'call.ending' });
          
          // Start safety timeout - end call if mark never comes back from browser
          // This ensures call ends even if browser doesn't confirm audio playback
          if (this.isEndCallRequested && !this.farewellTimeoutId) {
            this.farewellTimeoutId = setTimeout(() => {
              if (!this.isCleanedUp) {
                logger.info('onMarkQueued', '⏱️ Farewell safety timeout - ending call', {
                  sessionId: this.sessionId
                });
                this.endSession(this.pendingEndReason);
              }
            }, this.farewellTimeoutMs);
          }
        }
      },
      onSpeakingStateChanged: (isSpeaking: boolean) => {
        // When ElevenLabs is active, it controls speaking state directly
        // OpenAI's speaking state is irrelevant (its audio is suppressed)
        if (this.elevenLabsTTS?.isConnected()) {
          return;
        }

        if (this.conversationRecorder) {
          this.conversationRecorder.setAISpeaking(isSpeaking);
        }
        // Notify watchdog - AI is speaking (or stopped)
        if (isSpeaking) {
          this.responseWatchdog?.onAIResponseStarted();
          // Collect per-turn latency for performance metrics (OpenAI direct audio path)
          const latency = this.voiceProvider?.getLastTurnLatencyMs?.();
          if (latency != null) {
            this.callPerformanceMetrics.responseLatencies.push(latency);
          }
        } else {
          // New turn begins — reset dedup flag and timing for next user utterance
          this.transcriptProcessedForCurrentTurn = false;
          this.turnTimingMs = {};
          // Record when agent stopped speaking — used to reject echo transcripts
          this.lastAgentStoppedSpeakingAt = Date.now();
          // Start listening timeout — re-prompt if user stays silent
          this.startListeningTimeout();
        }
        // Sync turn state with SpeechControlEngine (for barge-in detection)
        this.speechControl?.setAgentSpeaking(isSpeaking);
      },
      onError: async (error: Error) => {
        logger.error('connectToVoiceProvider', error, { sessionId: this.sessionId });
        this.callEventLogger?.emitProviderEvent({ provider: 'openai', event: 'error', details: { message: error.message?.substring(0, 200) } });

        // Track provider errors
        if (this.errorTracker) {
          await this.errorTracker.trackOpenAIError(error, {
            sessionId: this.sessionId,
            phase: 'message_handling',
            provider: this.voiceProvider?.providerType
          });
        }
      },
      onSessionReady: () => {
        logger.info('connectToVoiceProvider', 'Session connected (session.created)', { sessionId: this.sessionId });
        this.callEventLogger?.emitProviderEvent({ provider: 'openai', event: 'connected' });
      },
      onSessionConfigured: () => {
        logger.info('connectToVoiceProvider', '✅ Session configured with prompt (session.updated)', { sessionId: this.sessionId });
        this.callEventLogger?.emitProviderEvent({ provider: 'openai', event: 'configured' });
        // Resolve the promise so greeting can proceed - only after our prompt is applied
        if (this.sessionReadyResolve) {
          this.sessionReadyResolve();
          this.sessionReadyResolve = null;
        }
      },
      onTurnComplete: () => {
        // Safety net for ElevenLabs mark system.
        // When OpenAI finishes a response (response.done), text was already forwarded
        // to ElevenLabs. Reset turn state so the next Deepgram transcript isn't blocked.
        // The el-response-* mark handles speaking state (isElevenLabsSpeaking) separately.
        if (this.elevenLabsTTS?.isConnected()) {
          this.transcriptProcessedForCurrentTurn = false;
          this.turnTimingMs = {};
        }

        // Detect missed function calls at steps that require them
        this.checkForMissedFunctionCall();
      },
      onResponseCreated: () => {
        // Notify watchdog that response was acknowledged but audio hasn't started yet
        // This allows detection of "silent responses" (response created but no audio follows)
        this.responseWatchdog?.onResponseCreated();
      },
      onFunctionOnlyResponse: (info) => {
        // Handle function-only response (hallucination recovery)
        // This fires when OpenAI generates function calls but NO audio output
        this.handleFunctionOnlyResponse(info);
      },
      onEmptyResponse: (info) => {
        // Handle pure empty response (no text, no audio, no functions)
        // Immediate recovery — much faster than waiting for watchdog timer
        this.handleEmptyResponse(info);
      },
      onTextDelta: (text: string) => {
        // Forward text chunks to ElevenLabs for TTS
        if (this.elevenLabsTTS?.isConnected()) {
          this.elevenLabsTTS.sendText(text);
        }
      },
      onTextDone: (_fullText: string) => {
        // Flush ElevenLabs buffer to generate remaining audio
        if (this.elevenLabsTTS?.isConnected()) {
          this.elevenLabsTTS.flush();
        }
      },
      onConnectionIssue: (status: 'retrying' | 'failed') => {
        // Handle AI provider connection issues gracefully
        // NEVER expose technical details to users
        if (status === 'retrying') {
          logger.warn('connectToVoiceProvider', '🔄 AI connection issue - retrying', {
            sessionId: this.sessionId
          });
          // Notify browser with generic status (user sees "connecting...")
          this.sendToBrowser({ type: 'status', status: 'connecting' });
        } else if (status === 'failed') {
          logger.error('connectToVoiceProvider', new Error('AI connection failed after retries'), {
            sessionId: this.sessionId
          });
          // Notify browser - user sees friendly message, no technical details
          // Show message BEFORE ending so user can see it
          this.sendToBrowser({ 
            type: 'connection_issue', 
            message: 'We\'re experiencing a brief technical issue. Please try again in a moment.',
            canRetry: true,
            showRetryButton: true
          });
          
          // Give browser 3 seconds to display the message before closing
          // This ensures user sees the friendly message
          setTimeout(() => {
            if (!this.isCleanedUp) {
              this.endSession('connection_error');
            }
          }, 3000);
        }
      }
    };

    this.voiceProvider.initMessageHandler(callbacks);

    // Configure session
    await this.configureVoiceSession();

    // Switch to text-only mode if ElevenLabs TTS is configured
    // OpenAI generates text → ElevenLabs converts to audio
    // Use null check (not isConnected) — ElevenLabs may be mid-reconnect when OpenAI connects
    if (this.elevenLabsTTS) {
      this.voiceProvider?.setTextOnlyMode?.(true);
      logger.info('connectToVoiceProvider', 'ElevenLabs configured — switched OpenAI to text-only mode');
    }

    logger.success('connectToVoiceProvider', 'Voice provider connected', {
      sessionId: this.sessionId,
      provider: this.voiceProvider.providerType
    });
  }

  /**
   * Configure voice session with system prompt and tools
   * Injects behavioral controls and safety instructions
   */
  async configureVoiceSession() {
    if (!this.voiceProvider) return;

    // Session-level system prompt resolution (3-tier):
    // 1. DB prompt template from tradeContext (org override → trade → universal)
    // 2. Agent's custom prompt from DB
    // 3. DEFAULT_CONFIG fallback
    // Per-turn instructions from prompt-builder.ts refine each turn
    let basePrompt: string;
    const dbSystemTemplate = this.tradeContext?.promptTemplates?.['system_prompt'];
    if (dbSystemTemplate && this.tradeContext) {
      const { interpolateTemplate, buildTemplateVariables } = await import('../orchestration/template-interpolator.js');
      const { getTimeGreeting } = await import('../orchestration/prompt-builder.js');
      const vars = buildTemplateVariables(this.tradeContext, {
        timeGreeting: getTimeGreeting(this.callerTimezone || this.entity?.timezone as string | undefined),
      });
      basePrompt = interpolateTemplate(dbSystemTemplate, vars);
    } else {
      basePrompt = this.agent?.prompt || DEFAULT_CONFIG.systemPrompt;
    }

    // CRITICAL: Inject current date into system prompt so AI can calculate correct dates
    const now = new Date();
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const todayStr = now.toISOString().split('T')[0];
    const todayFormatted = `${dayNames[now.getUTCDay()]}, ${monthNames[now.getUTCMonth()]} ${now.getUTCDate()}, ${now.getUTCFullYear()}`;

    // Build complete system prompt with behavioral injections
    const systemPrompt = this.buildEnhancedSystemPrompt(basePrompt, todayFormatted, todayStr);
    
    // Store for per-response instructions (response.create needs full context)
    this.fullSystemPrompt = systemPrompt;

    // Log base prompt preview for debugging (first 100 chars)
    const basePromptPreview = basePrompt.substring(0, 100).replace(/\n/g, ' ');
    
    logger.info('configureVoiceSession', 'Configuring voice session', {
      sessionId: this.sessionId as string,
      hasAgent: !!this.agent,
      basePromptLength: basePrompt.length,
      basePromptPreview: basePromptPreview + (basePrompt.length > 100 ? '...' : ''),
      finalPromptLength: systemPrompt?.length,
      provider: this.voiceProvider.providerType,
      currentDate: todayStr,
      hasSafetyInjection: false, // Electrical safety handled by orchestration engine
      useOrchestration: this.useOrchestration,
      promptMode: this.useOrchestration ? 'orchestrated' : 'agent-driven'
    });

    // When Deepgram is available, disable OpenAI's VAD entirely.
    // This prevents false "turn_detected" cancellations from echo.
    // Deepgram becomes the SOLE turn detector (single source of truth).
    // Fallback to OpenAI VAD only when Deepgram is not configured.
    const vadConfig = this.speechControl
      ? null  // Deepgram available → disable OpenAI VAD
      : {     // No Deepgram → fallback to OpenAI VAD
          enabled: true,
          speechThreshold: DEFAULT_CONFIG.turnDetection.threshold,
          prefixPaddingMs: DEFAULT_CONFIG.turnDetection.prefix_padding_ms,
          silenceDurationMs: DEFAULT_CONFIG.turnDetection.silence_duration_ms,
          createResponse: DEFAULT_CONFIG.turnDetection.create_response
        };

    logger.info('configureVoiceSession', 'VAD configuration', {
      sessionId: this.sessionId,
      deepgramAvailable: !!this.speechControl,
      vadEnabled: vadConfig !== null
    });

    const sessionConfig: VoiceSessionConfig = {
      systemPrompt: systemPrompt,
      temperature: DEFAULT_CONFIG.temperature,
      maxOutputTokens: DEFAULT_CONFIG.maxResponseOutputTokens,
      vadConfig,
      tools: this.buildFunctionTools()
    };

    await this.voiceProvider.configureSession(sessionConfig);
  }

  /**
   * Build enhanced system prompt - minimal additions to base prompt
   * Only adds: date context (required for scheduling)
   * All other rules are in the base prompt to avoid duplication
   */
  private buildEnhancedSystemPrompt(
    basePrompt: string,
    todayFormatted: string,
    todayStr: string
  ): string {
    // Only add date context - everything else is in the base prompt
    const dateContext = `[TODAY: ${todayFormatted} (${todayStr})]`;
    return `${dateContext}\n\n${basePrompt}`;
  }


  /**
   * Build function tools for OpenAI
   * Returns ALL tools to ensure LLM always has what it needs
   * Note: Dynamic tool injection was attempted but caused instability
   */
  buildFunctionTools(): FunctionTool[] {
    return [
      getCaptureGreetingDataTool(this.tradeContext),
      getCaptureCustomerDataTool(),
      getEndCallTool(),
      getAvailabilityTool(),
      getCreateJobTool(this.tradeContext),
      getCaptureSlotSelectionTool(),
      getCaptureConfirmationResponseTool(),
      getCaptureAdditionalHelpResponseTool()
    ];
  }
  
  /**
   * Update tools dynamically based on current orchestration step
   * LATENCY OPTIMIZATION: Reduces OpenAI's function evaluation time (T1→TF)
   * 
   * SAFETY: 
   * - Only updates if category actually changes
   * - Falls back to FULL tools if anything goes wrong
   * - Can be disabled via enableDynamicTools flag
   */
  private extractElevenLabsErrorCode(message: string): string {
    if (message.includes('invalid_api_key')) return 'invalid_api_key';
    if (message.includes('quota_exceeded')) return 'quota_exceeded';
    if (message.includes('unauthorized')) return 'unauthorized';
    if (message.includes('max reconnect')) return 'max_reconnect_exhausted';
    if (message.includes('system_busy')) return 'system_busy';
    if (message.includes('input_timeout_exceeded')) return 'input_timeout_exceeded';
    if (message.includes('too_many_concurrent')) return 'too_many_concurrent_requests';
    if (message.includes('invalid_generation')) return 'invalid_generation_config';
    if (message.includes('connection') || message.includes('WebSocket')) return 'connection_failed';
    if (message.includes('timeout')) return 'timeout';
    if (message.includes('rate limit') || message.includes('429')) return 'rate_limited';
    return 'unknown_error';
  }

  private classifyElevenLabsSeverity(message: string): ErrorSeverity {
    // Critical: permanent failures that disable ElevenLabs entirely
    if (message.includes('invalid_api_key') || message.includes('quota_exceeded')
      || message.includes('unauthorized') || message.includes('max reconnect')) {
      return ErrorSeverity.CRITICAL;
    }
    // High: service disruptions that may recover
    if (message.includes('too_many_concurrent') || message.includes('rate limit')
      || message.includes('429') || message.includes('connection')
      || message.includes('WebSocket') || message.includes('system_busy')) {
      return ErrorSeverity.HIGH;
    }
    // Medium: transient issues
    return ErrorSeverity.MEDIUM;
  }

  private extractDeepgramErrorCode(message: string): string {
    if (message.includes('connection') || message.includes('WebSocket')) return 'connection_failed';
    if (message.includes('auth') || message.includes('401') || message.includes('403')) return 'auth_error';
    if (message.includes('rate limit') || message.includes('429')) return 'rate_limited';
    if (message.includes('timeout')) return 'timeout';
    if (message.includes('quota')) return 'quota_exceeded';
    return 'asr_error';
  }

  private classifyDeepgramSeverity(message: string): ErrorSeverity {
    // Critical: auth failures, quota — Deepgram won't work
    if (message.includes('auth') || message.includes('401') || message.includes('403')
      || message.includes('quota')) {
      return ErrorSeverity.CRITICAL;
    }
    // High: connection failures, rate limits
    if (message.includes('connection') || message.includes('WebSocket')
      || message.includes('rate limit') || message.includes('429')) {
      return ErrorSeverity.HIGH;
    }
    return ErrorSeverity.MEDIUM;
  }

  private updateToolsForStep(step: string, intent?: string): void {
    // 1. Notify SpeechControlEngine of step change (for logging only)
    // UNIVERSAL TIMING: SpeechControlEngine uses the same timing for ALL steps.
    // Deepgram Flux's semantic detection handles "when is user done?"
    try {
      const stepDef = getStepDefinition(step as Step);
      this.speechControl?.updateStepConfig(stepDef);
    } catch {
      // Unknown step — non-fatal
    }

    // 2. Get tools for step (if dynamic tools enabled)
    let newTools: any[] | undefined;
    if (this.enableDynamicTools && this.voiceProvider) {
      const newCategory = getToolCategoryForStep(step, intent);
      if (newCategory !== this.currentToolCategory) {
        newTools = getToolsForCategory(newCategory, intent, this.tradeContext);

        logger.info('updateToolsForStep', '🔧 Updating tool category', {
          sessionId: this.sessionId,
          previousCategory: this.currentToolCategory,
          newCategory,
          step,
          toolCount: newTools.length
        });

        this.currentToolCategory = newCategory;
      }
    }

    // 3. Update tools only (VAD is disabled when Deepgram is active)
    // When Deepgram is active: OpenAI VAD is disabled, Deepgram handles turns
    // When Deepgram is NOT active: OpenAI VAD uses default settings from initial config
    if (newTools) {
      if (typeof (this.voiceProvider as any)?.updateSessionTools === 'function') {
        (this.voiceProvider as any).updateSessionTools(newTools);
      }
    }
  }

  /**
   * Handle audio data from browser
   */
  // Audio packet counter for debugging
  private audioPacketCount: number = 0;
  private firstAudioReceived: boolean = false;
  private droppedAudioCount: number = 0;

  handleAudioData(message: any) {
    if (!this.voiceProvider?.isConnected() || !this.isWarmed) {
      this.droppedAudioCount++;
      // Only log once to avoid spam
      if (this.droppedAudioCount === 1) {
        logger.warn('handleAudioData', 'Audio received but not ready (further drops silenced)', {
          sessionId: this.sessionId,
          hasVoiceProvider: !!this.voiceProvider,
          isConnected: this.voiceProvider?.isConnected(),
          isWarmed: this.isWarmed
        });
      }
      return;
    }

    const base64Audio = message.audio;
    if (base64Audio) {
      this.audioPacketCount++;

      // Transition to ACTIVE on first audio
      if (!this.firstAudioReceived && this.sessionState) {
        this.firstAudioReceived = true;
        this.sessionState.transition(SessionEvent.FIRST_AUDIO);
        this.sessionState.updateHealth({ audioFlowing: true });
      }

      // Update audio health status
      if (this.sessionState) {
        this.sessionState.updateHealth({ audioFlowing: true });
      }

      // Log every 500 packets (~10 seconds) to reduce noise but confirm audio flowing
      // Commented out for cleaner logs - uncomment for audio debugging
      // if (this.audioPacketCount % 500 === 1) {
      //   logger.info('handleAudioData', '🎤 User audio flowing', {
      //     sessionId: this.sessionId,
      //     packetCount: this.audioPacketCount,
      //     audioLength: base64Audio.length
      //   });
      // }

      // Send audio to OpenAI for transcription.
      // Note: When Deepgram is active, OpenAI's VAD is disabled (turn_detection: null),
      // so echo won't cause false turn_detected cancellations.
      // When Deepgram is NOT active (fallback), VAD is enabled but we accept some
      // echo sensitivity as the tradeoff for simpler architecture.
      this.voiceProvider.sendAudio(base64Audio);

      // Fork audio to Deepgram ASR (parallel speech recognition)
      // Check connection health before sending — helps diagnose "stuck" issues
      if (this.speechControl) {
        if (this.speechControl.isDeepgramConnected()) {
          this.speechControl.sendAudio(base64Audio);
          this.deepgramDisconnectWarned = false;  // Reset warning flag
        } else if (!this.deepgramDisconnectWarned) {
          // Log once per disconnection to help diagnose "agent not responding" issues
          logger.warn('handleAudioData', '⚠️ Deepgram disconnected - audio not sent to ASR (turn detection may fail)', {
            sessionId: this.sessionId,
            step: this.orchestrationEngine?.getCurrentStep()
          });
          this.deepgramDisconnectWarned = true;
        }
      }

      // Record user audio
      if (this.conversationRecorder) {
        this.conversationRecorder.addUserAudio(base64Audio);
      }
    }
  }

  /**
   * Handle data capture from AI
   * Uses OrchestrationEngine as single source of truth for data capture
   */
  async handleDataCapture(field: string, value: string, callId: string) {
    // Notify watchdog — capture_customer_data bypasses handleFunctionCall,
    // so onFunctionCallStarted() never fires there. Reset the timer here to
    // prevent false stuck detection while processing the capture + response.
    this.responseWatchdog?.onFunctionCallStarted();

    logger.info('handleDataCapture', '📝 Capturing data', {
      sessionId: this.sessionId,
      field,
      value,
      callId,
      useOrchestration: this.useOrchestration
    });
    
    // SANITY CHECK: Detect potentially invented data
    // These checks help identify when LLM might be making up responses
    if (!value || value.trim() === '') {
      logger.warn('handleDataCapture', '⚠️ Empty value captured - possible LLM error', {
        sessionId: this.sessionId,
        field,
        callId
      });
    }
    
    // Check for suspiciously long values (might be LLM generating a narrative)
    if (value.length > 100 && field !== 'visit_reason') {
      logger.warn('handleDataCapture', '⚠️ Suspiciously long value - possible LLM invention', {
        sessionId: this.sessionId,
        field,
        valueLength: value.length,
        valueSample: value.substring(0, 50)
      });
    }
    
    // Check for common LLM hallucination patterns (like placeholder text)
    const suspiciousPatterns = ['example', 'sample', 'placeholder', 'test', '[', ']', '<', '>'];
    const lowerValue = value.toLowerCase();
    if (suspiciousPatterns.some(p => lowerValue.includes(p))) {
      logger.warn('handleDataCapture', '⚠️ Value contains suspicious pattern - possible placeholder', {
        sessionId: this.sessionId,
        field,
        value
      });
    }
    
    // Update orchestration engine with captured data (single source of truth)
    if (this.useOrchestration && this.orchestrationEngine) {
      const currentStep = this.orchestrationEngine.getCurrentStep();
      const orchField = this.mapToOrchestrationField(field);
      
      // STRICT STEP ENFORCEMENT: Only accept data for the CURRENT step
      // This prevents the LLM from skipping ahead or asking out of order
      const expectedFields = this.getExpectedFieldsForStep(currentStep);
      const isExpectedField = orchField && expectedFields.includes(orchField);
      
      
      // Data collection fields that can be captured out-of-order (customer may provide info early)
      const DATA_COLLECTION_FIELDS = new Set([
        'service_type', 'problem_description', 'full_name',
        'first_name', 'last_name', 'phone', 'service_address', 'preferred_time',
        'appointment_action'
      ]);

      if (!isExpectedField && orchField) {
        // Special case: Phone re-capture with same value — treat as confirmation
        if (orchField === 'phone') {
          const state = this.orchestrationEngine!.getState();
          const existingPhone = state.collectedData.phone;
          if (existingPhone) {
            const normalizedValue = value.replace(/\D/g, '');
            const normalizedExisting = existingPhone.replace(/\D/g, '');
            if (normalizedValue && normalizedExisting && normalizedValue === normalizedExisting) {
              logger.info('handleDataCapture', '✅ Phone re-capture — treating as confirmation', {
                sessionId: this.sessionId
              });
              if (this.voiceProvider?.isConnected()) {
                this.voiceProvider.sendFunctionResult(callId, {
                  success: true,
                  message: 'Phone confirmed.'
                }, { instructions: `Phone number confirmed. Continue to the next question.`, continuationType: 'brief' });
              }
              return;
            }
          }
        }

        // DATA COLLECTION FIELDS: Accept out-of-order (customer provided info early)
        if (DATA_COLLECTION_FIELDS.has(orchField)) {
          logger.info('handleDataCapture', '📦 Accepted early data capture', {
            sessionId: this.sessionId,
            field: orchField,
            currentStep,
            note: 'Data field accepted out-of-order — customer provided info early'
          });
          // Fall through to normal captureField() processing below
        } else {
          // CONTROL FIELDS: Reject out-of-order capture (confirmation, slot selection, etc.)
          logger.warn('handleDataCapture', '🚫 REJECTED out-of-order capture (control field)', {
            sessionId: this.sessionId,
            attemptedField: orchField,
            currentStep,
            expectedFields,
            message: 'LLM tried to skip ahead on a control step'
          });

          const currentPrompt = this.orchestrationEngine!.buildCurrentPrompt();
          if (this.voiceProvider?.isConnected()) {
            const recoveryInstruction = `
⚠️ IGNORE the data you just tried to capture - we're not at that step yet.
⛔ Do NOT acknowledge or confirm what the customer said about that.

INSTEAD: Ask the current question and wait for their answer.

${currentPrompt.instructions}
`;
            this.voiceProvider.sendFunctionResult(callId, {
              success: false,
              field: field,
              error: 'Wrong step - data not captured'
            }, { instructions: recoveryInstruction, continuationType: currentPrompt.continuationType });
          }
          return; // EXIT - don't capture this control field out-of-order
        }
      }
      
      // AUTO-CORRECT: When current step is full_name but LLM calls first_name,
      // treat it as full_name to properly parse the name
      let effectiveField = field;
      if (currentStep === 'full_name' && (field === 'first_name' || field === 'last_name')) {
        // LLM is calling first_name/last_name but we're on full_name step
        // Force it through full_name processing which will parse correctly
        effectiveField = 'full_name';
        logger.info('handleDataCapture', '🔄 Auto-correcting to full_name', {
          sessionId: this.sessionId,
          originalField: field,
          value,
          reason: 'Current step is full_name, LLM used wrong field'
        });
      }
      
      // Re-map field if it was auto-corrected (e.g., first_name → full_name)
      const finalOrchField = effectiveField !== field 
        ? this.mapToOrchestrationField(effectiveField) 
        : orchField;
      
      if (finalOrchField) {
        const captureResult = this.orchestrationEngine.captureField(finalOrchField, value);
        const newStep = this.orchestrationEngine.getCurrentStep();


        logger.info('handleDataCapture', '🎯 Orchestration capture result', {
          sessionId: this.sessionId,
          field: finalOrchField,
          valid: captureResult.valid,
          error: captureResult.error
        });
        this.callEventLogger?.emitValidation({ field: finalOrchField, value, passed: captureResult.valid, error: captureResult.error });

        // Trade resolution: match service_type to a trade (if not yet resolved)
        if (finalOrchField === 'service_type' && captureResult.valid && !this.tradeContext.resolvedTradeId) {
          const serviceMatch = this.serviceMatchingService.matchFromText(value, this.tradeContext);
          if (serviceMatch && this.tradeContextService) {
            await this.tradeContextService.resolveTrade(this.tradeContext, serviceMatch.tradeId);
            this.orchestrationEngine.setTradeId(serviceMatch.tradeId, serviceMatch.organizationServiceId);
            logger.info('handleDataCapture', '🔧 Trade resolved from service_type capture', {
              sessionId: this.sessionId,
              tradeId: serviceMatch.tradeId,
              tradeName: serviceMatch.tradeName,
              confidence: serviceMatch.confidence,
            });
          }
        }
        
        // Send result through voice provider with next step instructions
        if (this.voiceProvider?.isConnected()) {
          // Build next prompt ONCE and include it with function result
          const nextPrompt = this.orchestrationEngine!.buildCurrentPrompt();
          
          // CRITICAL FIX: Update tools based on CALCULATED next step, not stored step
          // This ensures the AI has the right tools for the next action
          const currentIntent = this.orchestrationEngine!.getIntent();
          const { step: calculatedNextStep } = getNextRequiredStep(this.orchestrationEngine!.getState());
          this.updateToolsForStep(calculatedNextStep, currentIntent);

          if (captureResult.valid) {
            // Build specific acknowledgment context for the continuation directive
            let lastCapturedContext: string | undefined;
            if (finalOrchField === 'service_type') {
              lastCapturedContext = `the service type (${value})`;
            } else if (finalOrchField === 'problem_description') {
              lastCapturedContext = `the problem description`;
            } else if (finalOrchField === 'full_name') {
              lastCapturedContext = `their name`;
            } else if (finalOrchField === 'first_name') {
              lastCapturedContext = `their first name`;
            } else if (finalOrchField === 'last_name') {
              lastCapturedContext = `their last name`;
            } else if (finalOrchField === 'phone') {
              const digits = value.replace(/\D/g, '');
              const formatted = digits.length === 10
                ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
                : value;
              lastCapturedContext = `their phone number (${formatted}). Read it back briefly to confirm, then move to the next question`;
            } else if (finalOrchField === 'service_address') {
              lastCapturedContext = `the service address`;
            } else if (finalOrchField === 'preferred_time') {
              lastCapturedContext = `their preferred time`;
            }

            // Pass instructions with function result - LLM will respond with next question
            this.voiceProvider.sendFunctionResult(callId, {
              success: true,
              field: field,
              message: `Captured ${field}`
            }, { instructions: nextPrompt.instructions, continuationType: nextPrompt.continuationType, lastCapturedContext });

            // NOTE: Don't call onAIResponseStarted() here - it's premature.
            // The actual audio delta from the follow-up response will trigger it.
            // Calling it here clears the watchdog before audio actually starts,
            // which breaks silent response detection for the follow-up response.

            logger.info('handleDataCapture', '➡️ Captured field, next step instructions included', {
              sessionId: this.sessionId,
              capturedField: finalOrchField,
              calculatedNextStep,
              storedStep: this.orchestrationEngine!.getCurrentStep()
            });
          } else {
            // Validation error — prepend error context so LLM knows what went wrong
            const retryCount = this.orchestrationEngine!.getRetryCount(finalOrchField);
            const errorPreamble = buildValidationErrorPrompt(finalOrchField, {
              error: captureResult.error || 'Invalid input',
              calmMessage: captureResult.calmMessage || "I didn't quite catch that.",
              retryCount
            });
            const errorInstructions = `${errorPreamble}\n\n${nextPrompt.instructions}`;

            this.voiceProvider.sendFunctionResult(callId, {
              success: false,
              field: field,
              error: captureResult.error,
              message: captureResult.calmMessage || captureResult.error
            }, { instructions: errorInstructions, continuationType: nextPrompt.continuationType });
          }
        }
        return; // Orchestration handled the response
      }
    }
    
    // Fallback: Orchestration should always handle data capture
    // This code path should not be reached with proper orchestration setup
    logger.warn('handleDataCapture', '⚠️ Orchestration did not handle capture - falling back', {
      sessionId: this.sessionId,
      field,
      useOrchestration: this.useOrchestration,
      hasOrchestrationEngine: !!this.orchestrationEngine
    });
    
    // Send basic success response to prevent hanging
    if (this.voiceProvider?.isConnected()) {
      this.voiceProvider.sendFunctionResult(callId, {
        success: true,
        field: field,
        message: `Captured ${field}`
      });
    }
  }

  /**
   * Handle function-only response (hallucination recovery)
   * Called immediately when OpenAI generates functions without audio
   *
   * This is a PRODUCTION-GRADE defense against LLM hallucination where
   * OpenAI calls capture functions but generates no audio output.
   * The customer hears silence while LLM invents data.
   */
  private handleFunctionOnlyResponse(info: FunctionOnlyResponseInfo): void {
    // CHECK RECOVERY MUTEX - prevent double recovery from concurrent mechanisms
    const now = Date.now();
    const timeSinceLastRecovery = now - this.lastRecoveryTime;

    if (this.isRecoveryInProgress || timeSinceLastRecovery < CallSession.RECOVERY_COOLDOWN_MS) {
      logger.info('handleFunctionOnlyResponse', '⏭️ Recovery skipped - already in progress or cooldown', {
        sessionId: this.sessionId,
        isRecoveryInProgress: this.isRecoveryInProgress,
        timeSinceLastRecovery,
        cooldownMs: CallSession.RECOVERY_COOLDOWN_MS
      });
      return;
    }

    // Set recovery mutex
    this.isRecoveryInProgress = true;
    this.lastRecoveryTime = now;

    logger.warn('handleFunctionOnlyResponse', '🔄 RECOVERING from function-only response', {
      sessionId: this.sessionId,
      responseId: info.responseId,
      functionCalls: info.functionCalls.map(f => f.name),
      affectedFields: info.functionCalls.map(f => f.field).filter(Boolean)
    });

    // Step 1: Clear ALL watchdog timers and state
    this.responseWatchdog?.onAIResponseComplete();

    // Step 2: Cancel any in-progress response
    if (this.voiceProvider?.isResponseInProgress()) {
      this.voiceProvider.cancelResponse();
    }

    // Step 3: Rollback captured fields from this response
    // These were likely hallucinated since the LLM didn't speak first
    if (this.orchestrationEngine) {
      const capturedFields = info.functionCalls
        .filter(fc => fc.field && this.isCaptureFunction(fc.name))
        .map(fc => fc.field as string);

      for (const field of capturedFields) {
        logger.info('handleFunctionOnlyResponse', '🔙 Rolling back hallucinated field', {
          sessionId: this.sessionId,
          field
        });
        this.orchestrationEngine.clearField(field as any);
      }
    }

    // Step 4: Create recovery response with explicit audio instruction
    setTimeout(() => {
      if (this.orchestrationEngine && this.voiceProvider?.isConnected()) {
        const prompt = this.orchestrationEngine.buildCurrentPrompt();

        const recoveryInstructions = `
⚠️ AUDIO REQUIRED - YOUR LAST RESPONSE HAD NO AUDIO OUTPUT:
You called a function without speaking first. The customer heard NOTHING.
You MUST generate spoken audio NOW before calling any functions.

${prompt.instructions}

⛔ CRITICAL: Speak the question OUT LOUD. Do not just call functions.
`;

        (this.voiceProvider as any).createResponse(
          { instructions: recoveryInstructions, max_output_tokens: 150 },
          'functionOnlyRecovery'
        );

        logger.info('handleFunctionOnlyResponse', '🎤 Recovery response created', {
          sessionId: this.sessionId,
          currentStep: this.orchestrationEngine.getCurrentStep()
        });
      }

      // Clear recovery flag after response is created (backup - also cleared on audio received)
      setTimeout(() => {
        this.isRecoveryInProgress = false;
      }, 2000);
    }, 100);
  }

  /**
   * Handle pure empty response (no text, no audio, no functions)
   * Simpler than handleFunctionOnlyResponse — no field rollback needed
   */
  private handleEmptyResponse(info: EmptyResponseInfo): void {
    const now = Date.now();
    const timeSinceLastRecovery = now - this.lastRecoveryTime;

    if (this.isRecoveryInProgress || timeSinceLastRecovery < CallSession.RECOVERY_COOLDOWN_MS) {
      logger.info('handleEmptyResponse', '⏭️ Recovery skipped - already in progress or cooldown', {
        sessionId: this.sessionId,
        isRecoveryInProgress: this.isRecoveryInProgress,
        timeSinceLastRecovery
      });
      return;
    }

    this.isRecoveryInProgress = true;
    this.lastRecoveryTime = now;

    logger.warn('handleEmptyResponse', '🔇 RECOVERING from empty response', {
      sessionId: this.sessionId,
      responseId: info.responseId,
      currentStep: this.orchestrationEngine?.getCurrentStep()
    });

    // Clear watchdog state (prevent double-fire from watchdog timer)
    this.responseWatchdog?.onAIResponseComplete();

    // Small delay then re-prompt with current step instructions
    setTimeout(() => {
      if (this.orchestrationEngine && this.voiceProvider?.isConnected()) {
        const prompt = this.orchestrationEngine.buildCurrentPrompt();

        const recoveryInstructions = `
⚠️ SPEAK NOW — your previous response was silent.
Say "Sorry about that" or "Let me continue" then ask the question below.

${prompt.instructions}
`;

        (this.voiceProvider as any).createResponse(
          { instructions: recoveryInstructions, max_output_tokens: 150 },
          'emptyResponseRecovery'
        );

        logger.info('handleEmptyResponse', '🎤 Recovery response created', {
          sessionId: this.sessionId,
          currentStep: this.orchestrationEngine.getCurrentStep()
        });
      }

      // Clear recovery flag after response is created
      setTimeout(() => {
        this.isRecoveryInProgress = false;
      }, 2000);
    }, 100);
  }

  /**
   * Detect when a response completes at a step that requires a function call
   * but the LLM didn't call it. Re-prompt with tighter instructions.
   */
  private checkForMissedFunctionCall(): void {
    if (!this.orchestrationEngine || !this.voiceProvider?.isConnected()) return;

    // Skip if a response is already in progress (e.g., sendFunctionResult just triggered one)
    // The in-progress response likely contains instructions for the expected function call.
    if (this.voiceProvider.isResponseInProgress()) return;

    // Skip if async function calls are still in progress (e.g., get_availability API call
    // hasn't completed yet). response.done can fire before async handlers finish, causing false
    // "missed function" detection that collides with the real API result.
    if (this.pendingAsyncFunctionCalls > 0) return;

    const state = this.orchestrationEngine.getState();
    if (!state) return;

    // Check if current step needs a function call that wasn't made
    let missedFunction: string | null = null;

    if (state.step === 'slot_selection' && !state.collectedData.available_slots) {
      missedFunction = 'get_availability';
    }
    // Can extend to other needsLLMFunction steps in the future

    if (!missedFunction) return;

    // Check recovery mutex to prevent cascade
    const now = Date.now();
    const timeSinceLastRecovery = now - this.lastRecoveryTime;
    if (this.isRecoveryInProgress || timeSinceLastRecovery < CallSession.RECOVERY_COOLDOWN_MS) {
      return;
    }

    this.isRecoveryInProgress = true;
    this.lastRecoveryTime = now;

    logger.warn('checkForMissedFunctionCall', '⚠️ LLM did not call expected function — re-prompting', {
      sessionId: this.sessionId,
      step: state.step,
      missedFunction
    });

    // Clear watchdog state
    this.responseWatchdog?.onAIResponseComplete();

    setTimeout(() => {
      if (this.orchestrationEngine && this.voiceProvider?.isConnected()) {
        const prompt = this.orchestrationEngine.buildCurrentPrompt();

        const recoveryInstructions = `
⚠️ You forgot to call ${missedFunction}. Call it NOW.
Do NOT speak — just call the function immediately.

${prompt.instructions}
`;

        (this.voiceProvider as any).createResponse(
          { instructions: recoveryInstructions },
          'missedFunctionRecovery'
        );

        logger.info('checkForMissedFunctionCall', '🔄 Recovery response created', {
          sessionId: this.sessionId,
          missedFunction,
          currentStep: state.step
        });
      }

      setTimeout(() => {
        this.isRecoveryInProgress = false;
      }, 2000);
    }, 150);
  }

  /**
   * Check if a function name is a data capture function
   * Used for rollback during function-only response recovery
   */
  private isCaptureFunction(name: string): boolean {
    return [
      'capture_customer_data',
      'capture_batch_data',
      'capture_greeting_data',
      'capture_slot_selection',
      'capture_confirmation_response'
    ].includes(name);
  }

  /**
   * Format orchestration data for checkpoint/database storage
   * Converts OrchestrationEngine's CollectedData to a flat key-value format
   */
  private formatOrchestrationData(data: OrchCollectedData): Record<string, string> {
    const formatted: Record<string, string> = {};
    if (data.service_type) formatted.service_type = data.service_type;
    if (data.problem_description) formatted.problem_description = data.problem_description;
    if (data.first_name) formatted.first_name = data.first_name;
    if (data.last_name) formatted.last_name = data.last_name;
    if (data.full_name) formatted.full_name = data.full_name;
    if (data.phone) formatted.phone_number = data.phone;
    if (data.service_address) formatted.service_address = data.service_address;
    if (data.preferred_time) formatted.preferred_time = data.preferred_time;
    return formatted;
  }

  /**
   * Get a calm recovery response using ErrorRecoveryService
   * STEP 7: Error and Recovery implementation
   */
  private getRecoveryResponse(
    category: 'validation' | 'missing_data' | 'format' | 'system',
    field?: string
  ): { message: string; clarificationQuestion?: string; offerEscalation: boolean } {
    if (!this.errorRecovery) {
      return {
        message: 'Could you help me with that information again?',
        offerEscalation: false
      };
    }

    const convState = this.conversationEngine?.getState();
    const response = this.errorRecovery.getRecoveryResponse(category, {
      field,
      occurrenceCount: 1, // Could track per-field
      conversationState: convState,
      humanEscalationAllowed: true
    });

    return {
      message: response.message,
      clarificationQuestion: response.clarificationQuestion,
      offerEscalation: response.offerEscalation
    };
  }
  
  /**
   * Get the expected fields that can be captured for a given step
   * This enforces the BOOK_FLOW order - only accept data for the current step
   */
  private getExpectedFieldsForStep(step: string): string[] {
    const stepFieldMap: Record<string, string[]> = {
      'greeting': [],  // No data capture during greeting
      'clarify_intent': [],  // Intent detected from transcript, not captured
      'service_type': ['service_type'],
      'problem_description': ['problem_description'],
      'full_name': ['full_name', 'first_name', 'last_name'],  // Accept any name field
      'first_name': ['first_name'],
      'last_name': ['last_name'],
      'phone': ['phone'],
      'service_address': ['service_address'],
      'preferred_time': ['preferred_time'],
      'slot_selection': ['selected_slot'],
      'final_confirmation': [],  // Confirmation handled separately
      'create_job': [],  // No data capture during job creation action
      'offer_additional_help': ['needs_more_help'],  // Capture yes/no response
      'end_call': [],
      // MANAGE_APPOINTMENT steps
      'appointment_lookup': ['phone'],
      'appointment_select': ['selected_appointment'],
      'appointment_action': ['appointment_action'],
      'reschedule_time': ['preferred_time'],
      'reschedule_slot_selection': ['reschedule_selected_slot'],
      'confirm_reschedule': [],
      'execute_reschedule': [],
      'confirm_cancel': [],
      'execute_cancel': [],
      'appointment_post_action': ['needs_more_help'],
    };
    return stepFieldMap[step] || [];
  }
  
  /**
   * Map field names from function calls to orchestration field names
   */
  private mapToOrchestrationField(field: string): keyof OrchCollectedData | null {
    const normalized = field.toLowerCase().replace(/[_-]/g, '');
    
    // Handle full_name - maps to the full_name field for parsing
    if (normalized === 'fullname' || normalized === 'full_name') {
      return 'full_name';
    }
    if (normalized.includes('firstname') || normalized === 'first_name') {
      return 'first_name';
    }
    if (normalized.includes('lastname') || normalized === 'last_name') {
      return 'last_name';
    }
    if (normalized.includes('phone') || normalized.includes('mobile') || normalized.includes('cell')) {
      return 'phone';
    }
    if (normalized.includes('servicetype') || normalized.includes('service_type')) {
      return 'service_type';
    }
    if (normalized.includes('problemdescription') || normalized.includes('problem_description')) {
      return 'problem_description';
    }
    if (normalized.includes('serviceaddress') || normalized.includes('service_address') || normalized.includes('address')) {
      return 'service_address';
    }
    if (normalized.includes('preferredtime') || normalized.includes('preferred_time') || normalized.includes('scheduling')) {
      return 'preferred_time';
    }
    if (normalized.includes('appointmentaction') || normalized === 'appointment_action') {
      return 'appointment_action';
    }

    return null;
  }

  /**
   * Handle function calls from OpenAI
   * OPTIMIZED: Simplified outputs to reduce token usage
   */
  async handleFunctionCall(name, args, callId) {
    this.pendingAsyncFunctionCalls++;
    try {
    // ⏱️ LATENCY: Track function call processing time
    const funcStartTime = Date.now();
    logger.info('handleFunctionCall', '⏱️ [FUNC_START] Function call started', {
      sessionId: this.sessionId as string,
      name,
      args,
      funcStartTime
    });

    // Notify watchdog - function calls take time, extend the timeout
    this.responseWatchdog?.onFunctionCallStarted();

    // NOTE: Validation is now handled by orchestration engine's canExecuteCreateJob
    // in the specific function handlers below

    // Guard: reject function calls the LLM hallucinated outside the current tool set.
    // OpenAI's Realtime API occasionally calls functions not in the active session tools
    // (e.g., calling unavailable tools during wrong step). This prevents flow derailment.
    if (this.enableDynamicTools && this.currentToolCategory) {
      const allowedTools = getToolsForCategory(
        this.currentToolCategory, this.orchestrationEngine?.getIntent()
      );
      const isAllowed = allowedTools.some(t => t.name === name);
      if (!isAllowed) {
        logger.warn('handleFunctionCall', '⚠️ Rejected function not in current tool category', {
          sessionId: this.sessionId,
          function: name,
          currentToolCategory: this.currentToolCategory,
          allowedFunctions: allowedTools.map(t => t.name)
        });
        // Acknowledge but reject — re-prompt with current step instructions.
        // IMPORTANT: The rejection message must clearly tell the LLM the action
        // was already handled by the system to prevent retry loops.
        if (this.voiceProvider?.isConnected() && this.orchestrationEngine) {
          const nextPrompt = this.orchestrationEngine.buildCurrentPrompt();
          const isActionTool = ['create_job'].includes(name);
          const availableNames = allowedTools.map(t => t.name).join(', ');
          const rejectionMessage = isActionTool
            ? `STOP. ${name} was already completed successfully by the system. Do NOT call it again. Your available tools are: ${availableNames}. Speak to the customer now.`
            : `${name} is not available in this step. Available tools: ${availableNames}. Focus on the current question.`;
          this.voiceProvider.sendFunctionResult(callId, {
            success: false,
            message: rejectionMessage
          }, { instructions: nextPrompt.instructions, continuationType: nextPrompt.continuationType });
        }
        return;
      }
    }

    let result: any = { success: false, message: 'Unknown function' };
    let simplifiedOutput: any = null; // Simplified version for OpenAI
    let lastCapturedContext: string | undefined; // Context for continuation directive acknowledgment

    switch (name) {
      case 'capture_greeting_data': {
        // Guard: reject if no user has spoken yet.
        // The LLM sometimes calls this during the greeting response itself,
        // hallucinating the user's intent before they actually speak.
        // turnCount is 0 until processTurn() runs (requires a real transcript).
        if (this.orchestrationEngine && this.orchestrationEngine.getState().turnCount === 0) {
          logger.warn('handleFunctionCall', '⚠️ Rejected premature capture_greeting_data — no user input yet', {
            sessionId: this.sessionId,
            hallucinated_intent: args.intent
          });
          // Acknowledge the function call silently (prevents OpenAI from hanging)
          // but do NOT trigger response.create — let the greeting audio finish.
          if (this.voiceProvider?.isConnected()) {
            this.voiceProvider.sendConversationItem({
              type: 'function_call_output',
              call_id: callId,
              output: JSON.stringify({
                success: false,
                message: 'Wait for customer to respond before extracting data.'
              })
            });
          }
          return;
        }

        // Handle greeting extraction - first user response
        logger.info('handleFunctionCall', '🎯 Processing greeting extraction', {
          sessionId: this.sessionId,
          intent: args.intent,
          hasServiceType: !!args.service_type,
          hasName: !!args.customer_name
        });

        // Infer intent: if customer mentioned an electrical service but LLM sent "unclear",
        // they obviously want to book a job. Backend inference is more reliable.
        let effectiveIntent = args.intent;
        const hasServiceType = args.service_type && typeof args.service_type === 'string' && args.service_type.trim().length > 2;
        if (effectiveIntent === 'unclear' && hasServiceType) {
          effectiveIntent = 'book_job';
          logger.info('handleFunctionCall', '🧠 Backend inferred BOOK_JOB intent from service_type', {
            sessionId: this.sessionId,
            serviceType: args.service_type,
            originalIntent: args.intent
          });
        }

        // Set intent if detected
        if (effectiveIntent && effectiveIntent !== 'unclear' && this.orchestrationEngine) {
          const intentMap: Record<string, string> = {
            'book_job': 'BOOK_JOB',
            'manage_appointment': 'MANAGE_APPOINTMENT',
          };
          const mappedIntent = intentMap[effectiveIntent];
          if (mappedIntent) {
            this.orchestrationEngine.setIntent(mappedIntent as any, true);
            logger.info('handleFunctionCall', '✅ Intent set from greeting', { intent: mappedIntent });
            this.callEventLogger?.emitIntentResolved({
              intent: mappedIntent,
              confidence: effectiveIntent === args.intent ? 'llm' : 'backend_inferred',
              wasLocked: false,
              transcriptSnippet: (args.service_type || args.customer_name || '').substring(0, 100)
            });
          }
        }

        // Capture volunteered data (validate non-empty, min length)
        if (hasServiceType) {
          const captureResult = this.orchestrationEngine?.captureField('service_type', args.service_type.trim());
          logger.info('handleFunctionCall', '✅ Extracted service_type from greeting', {
            value: args.service_type,
            valid: captureResult?.valid
          });
          this.callEventLogger?.emitValidation({ field: 'service_type', value: args.service_type.trim(), passed: captureResult?.valid !== false });

          // Trade resolution: match customer's service description to a trade
          if (!this.tradeContext.resolvedTradeId) {
            const serviceMatch = this.serviceMatchingService.matchFromText(
              args.service_type.trim(),
              this.tradeContext
            );
            if (serviceMatch && this.tradeContextService) {
              await this.tradeContextService.resolveTrade(this.tradeContext, serviceMatch.tradeId);
              // Update orchestration state with resolved trade
              if (this.orchestrationEngine) {
                this.orchestrationEngine.setTradeId(serviceMatch.tradeId, serviceMatch.organizationServiceId);
              }
              logger.info('handleFunctionCall', '🔧 Trade resolved from service_type', {
                sessionId: this.sessionId,
                tradeId: serviceMatch.tradeId,
                tradeName: serviceMatch.tradeName,
                confidence: serviceMatch.confidence,
                organizationServiceId: serviceMatch.organizationServiceId,
              });
            }
          }
        }

        if (args.customer_name && typeof args.customer_name === 'string' && args.customer_name.trim().length > 2) {
          const captureResult = this.orchestrationEngine?.captureField('full_name', args.customer_name.trim());
          logger.info('handleFunctionCall', '✅ Extracted name from greeting', {
            value: args.customer_name,
            valid: captureResult?.valid
          });
          this.callEventLogger?.emitValidation({ field: 'full_name', value: args.customer_name.trim(), passed: captureResult?.valid !== false });
        }

        // Handle appointment action if MANAGE_APPOINTMENT intent
        // Only set definitive actions (reschedule/cancel) from greeting.
        // 'lookup' is the default — don't set it early, as it pollutes collectedData
        // and the user should explicitly choose at the appointment_action step.
        if (effectiveIntent === 'manage_appointment' && args.appointment_action && this.orchestrationEngine) {
          const definitiveActions = ['reschedule', 'cancel'];
          if (definitiveActions.includes(args.appointment_action)) {
            this.orchestrationEngine.setAppointmentAction(args.appointment_action as any);
            logger.info('handleFunctionCall', '✅ Appointment action set from greeting', {
              sessionId: this.sessionId,
              action: args.appointment_action
            });
          }
        }

        // Update tools for the next step (greeting has early return, so must update here)
        if (this.orchestrationEngine) {
          const nextStep = this.orchestrationEngine.getCurrentStep();
          const intent = this.orchestrationEngine.getIntent();
          this.updateToolsForStep(nextStep, intent);
        }

        // Build prompt for next required step (backend determines what's missing)
        const prompt = this.orchestrationEngine?.buildCurrentPrompt();
        
        // Send function result with next step instructions
        if (this.voiceProvider?.isConnected()) {
          this.voiceProvider.sendFunctionResult(callId, {
            success: true,
            message: 'Greeting data processed'
          }, { instructions: prompt?.instructions || '', continuationType: prompt?.continuationType || 'brief' });
          
          logger.info('handleFunctionCall', '➡️ Greeting processed, next step triggered', {
            sessionId: this.sessionId,
            nextStep: this.orchestrationEngine?.getCurrentStep()
          });
        }

        return; // Early return - we've handled everything
      }

      case 'capture_batch_data': {
        // Multi-field capture — accepts multiple data fields from a single customer turn
        if (!this.orchestrationEngine || !args.fields || !Array.isArray(args.fields)) {
          result = { success: false, message: 'Invalid batch data' };
          break;
        }

        const DATA_FIELDS = new Set([
          'service_type', 'problem_description', 'full_name',
          'first_name', 'last_name', 'phone', 'service_address', 'preferred_time'
        ]);

        const batchResults: Array<{field: string, valid: boolean, error?: string}> = [];
        const capturedLabels: string[] = [];

        for (const entry of args.fields) {
          if (!entry.field || !entry.value) continue;
          const orchField = this.mapToOrchestrationField(entry.field);
          if (!orchField || !DATA_FIELDS.has(orchField)) {
            batchResults.push({ field: entry.field, valid: false, error: 'Not a data field' });
            continue;
          }

          const captureResult = this.orchestrationEngine.captureField(orchField, entry.value.trim());
          batchResults.push({ field: entry.field, valid: captureResult.valid, error: captureResult.error });
          if (captureResult.valid) {
            capturedLabels.push(entry.field.replace(/_/g, ' '));
          }

          this.callEventLogger?.emitValidation({ field: orchField, value: entry.value, passed: captureResult.valid, error: captureResult.error });
        }

        // Trade resolution if service_type was captured
        const capturedServiceType = args.fields.find((f: any) => f.field === 'service_type' && batchResults.find(r => r.field === 'service_type' && r.valid));
        if (capturedServiceType && !this.tradeContext.resolvedTradeId) {
          const serviceMatch = this.serviceMatchingService.matchFromText(capturedServiceType.value, this.tradeContext);
          if (serviceMatch && this.tradeContextService) {
            this.tradeContext = await this.tradeContextService.resolveTradeFromMatch(serviceMatch, this.tradeContext);
            if (this.orchestrationEngine) {
              this.orchestrationEngine.tradeContext = this.tradeContext;
            }
          }
        }

        // Update tools and build prompt for next step
        const currentIntent = this.orchestrationEngine.getIntent();
        const batchNextStep = this.orchestrationEngine.getCurrentStep();
        this.updateToolsForStep(batchNextStep, currentIntent);

        const batchPrompt = this.orchestrationEngine.buildCurrentPrompt();
        const batchContext = capturedLabels.length > 0
          ? `${capturedLabels.join(', ')}`
          : undefined;

        logger.info('handleFunctionCall', '📦 Batch capture processed', {
          sessionId: this.sessionId,
          captured: batchResults.filter(r => r.valid).map(r => r.field),
          failed: batchResults.filter(r => !r.valid).map(r => r.field),
          nextStep: batchNextStep
        });

        if (this.voiceProvider?.isConnected()) {
          this.voiceProvider.sendFunctionResult(callId, {
            success: true,
            captured: batchResults.filter(r => r.valid).map(r => r.field),
            message: `Captured ${capturedLabels.length} field(s)`
          }, {
            instructions: batchPrompt.instructions,
            continuationType: batchPrompt.continuationType,
            lastCapturedContext: batchContext
          });
        }

        return; // Early return - handled everything
      }

      case 'end_call': {
        // Handle end_call through orchestration for proper tracking
        const endReason = args.reason || 'completed';

        logger.info('handleFunctionCall', '👋 End call requested via orchestration', {
          sessionId: this.sessionId,
          reason: endReason,
          step: this.orchestrationEngine?.getCurrentStep()
        });

        // Safety guard: Prevent end_call with action-specific reasons when
        // no corresponding action was actually executed. The LLM sometimes
        // hallucinates that an action completed when it hasn't.
        if (this.orchestrationEngine) {
          const endState = this.orchestrationEngine.getState();
          const actionReasonMap: Record<string, string> = {
            'job_booked': 'create_job',
          };
          const expectedAction = actionReasonMap[endReason];
          if (expectedAction) {
            const actionExecuted = endState.actionResults?.actionType === expectedAction
                                && endState.actionResults?.success === true;
            if (!actionExecuted) {
              logger.warn('handleFunctionCall', `end_call(${endReason}) rejected — action not executed`, {
                sessionId: this.sessionId,
                currentStep: endState.step,
                hasActionResults: !!endState.actionResults
              });

              const prompt = this.orchestrationEngine.buildCurrentPrompt();
              this.voiceProvider?.sendFunctionResult(callId, {
                success: false,
                message: `The service job has NOT been booked yet. You must complete the process first.`
              }, {
                instructions: prompt.instructions
              });
              return;
            }
          }
        }

        // Track in orchestration state
        if (this.orchestrationEngine) {
          this.orchestrationEngine.completeFlow();
        }
        
        // Notify browser
        this.sendToBrowser({ type: 'call.ending', reason: endReason });
        this.isEndCallRequested = true;
        this.pendingEndReason = endReason === 'transferred' ? 'transferred' : 'completed';
        
        // IMPORTANT: Send function result but do NOT request another response
        // The farewell speech should already be in the same response as this end_call
        // We just acknowledge the function call and let the audio finish
        if (this.voiceProvider?.isConnected()) {
          // Send function output directly without triggering response.create
          // Using sendConversationItem which wraps in conversation.item.create
          this.voiceProvider.sendConversationItem({
            type: 'function_call_output',
            call_id: callId,
            output: JSON.stringify({ success: true, message: 'Call ending' })
          });
          
          logger.info('handleFunctionCall', '✅ Acknowledged end_call, waiting for farewell audio', {
            sessionId: this.sessionId,
            callId
          });
        }
        
        // Wait for farewell audio to finish before ending call
        // Safety timeout: 8 seconds should be enough for farewell message
        setTimeout(() => {
          if (!this.isCleanedUp) {
            logger.info('handleFunctionCall', '⏰ Farewell timeout reached, ending session', {
              sessionId: this.sessionId
            });
            this.endSession(this.pendingEndReason);
          }
        }, 8000);
        
        return; // Early return - don't send another response.create
      }

      case 'get_availability':
        if (this.jobService) {
          try {
            // Resolve relative date expressions (tomorrow, monday, asap, etc.)
            // before format validation — prevents silent fallback to today
            const resolveRelativeDate = (input: string | undefined): string | undefined => {
              if (!input) return undefined;
              // Already valid YYYY-MM-DD — pass through
              if (/^\d{4}-\d{2}-\d{2}$/.test(input)) return input;

              const lower = input.toLowerCase().trim();
              const ref = new Date();
              const refDate = new Date(ref);
              refDate.setUTCHours(0, 0, 0, 0);

              if (lower === 'today' || lower === 'now' || lower === 'asap') {
                return refDate.toISOString().split('T')[0];
              }
              if (lower === 'tomorrow') {
                const d = new Date(refDate.getTime() + 86400000);
                return d.toISOString().split('T')[0];
              }
              // "next week" — next Monday
              if (lower === 'next week') {
                const currentDay = refDate.getUTCDay();
                const daysUntilMonday = currentDay === 0 ? 1 : (8 - currentDay);
                const d = new Date(refDate.getTime() + daysUntilMonday * 86400000);
                return d.toISOString().split('T')[0];
              }
              // Day names: "monday", "tuesday", etc.
              const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
              const dayIndex = days.indexOf(lower);
              if (dayIndex >= 0) {
                const currentDay = refDate.getUTCDay();
                let daysUntil = dayIndex - currentDay;
                if (daysUntil <= 0) daysUntil += 7; // Next occurrence
                const d = new Date(refDate.getTime() + daysUntil * 86400000);
                return d.toISOString().split('T')[0];
              }
              return undefined; // Not a recognized expression
            };

            const todayStr = new Date().toISOString().split('T')[0];
            let startDate = resolveRelativeDate(args.start_date) || args.start_date;
            let endDate = resolveRelativeDate(args.end_date) || args.end_date;

            // Validate date format (must be YYYY-MM-DD after resolution)
            const datePattern = /^\d{4}-\d{2}-\d{2}$/;
            if (!startDate || !datePattern.test(startDate)) {
              logger.warn('handleFunctionCall', 'Invalid start_date after resolution, defaulting to today', {
                sessionId: this.sessionId,
                received: args.start_date,
                resolved: startDate,
                defaulting: todayStr
              });
              startDate = todayStr;
            }
            if (!endDate || !datePattern.test(endDate)) {
              // Default end_date = same as start_date (single day query)
              logger.warn('handleFunctionCall', 'Invalid end_date after resolution, defaulting to start_date', {
                sessionId: this.sessionId,
                received: args.end_date,
                resolved: endDate,
                defaulting: startDate
              });
              endDate = startDate;
            }
            
            const fullResult = await this.jobService.getAvailability({
              startDate,
              endDate,
              minTime: args.min_time,
              maxTime: args.max_time,
              timePreference: args.time_preference || 'any',
              tradeId: this.tradeContext?.resolvedTradeId || undefined
            });
            result = fullResult;

            // SIMPLIFIED: Only send what AI needs to speak
            simplifiedOutput = {
              success: fullResult.success,
              slots: fullResult.slots?.map(s => ({
                slotId: s.slotId,
                displayDate: s.displayDate,
                displayTime: s.displayTime
              })) || [],
              message: fullResult.message
            };

            // Store available slots in orchestration state for slot selection
            if (this.useOrchestration && this.orchestrationEngine) {
              const slotsForState = (fullResult.slots || []).map(s => ({
                slotId: s.slotId,
                date: s.date,
                time: s.displayTime,
                displayDate: s.displayDate,
                displayTime: s.displayTime
              }));

              // Use reschedule_availability type when in MANAGE_APPOINTMENT reschedule flow
              const orchState = this.orchestrationEngine.getState();
              const lookupType = (orchState.intent === 'MANAGE_APPOINTMENT' && orchState.appointmentAction === 'reschedule')
                ? 'reschedule_availability' as const
                : 'availability' as const;

              // ALWAYS update the state - even with 0 slots
              this.orchestrationEngine.recordLookupResult(lookupType, slotsForState);

              if (slotsForState.length > 0) {
                logger.info('handleFunctionCall', '📅 Stored available slots in orchestration state', {
                  sessionId: this.sessionId,
                  slotCount: slotsForState.length,
                  slots: slotsForState.map(s => `${s.displayDate} ${s.time}`)
                });
              } else {
                logger.warn('handleFunctionCall', '📅 No slots available - staying at preferred_time for retry', {
                  sessionId: this.sessionId,
                  requestedStart: startDate,
                  requestedEnd: endDate,
                  timePreference: args.time_preference
                });
              }
            }

            logger.info('handleFunctionCall', 'Service availability retrieved', {
              sessionId: this.sessionId as string,
              slotsCount: result.slots?.length || 0
            });
          } catch (availError) {
            logger.error('handleFunctionCall', availError, {
              sessionId: this.sessionId,
              function: 'get_availability',
              args
            });
            result = { success: false, message: 'Failed to retrieve availability. Please try again.' };
            simplifiedOutput = result;
          }
        } else {
          result = { success: false, message: 'Job service not available' };
          simplifiedOutput = result;
        }
        break;

      case 'create_job':
        // Actions must go through orchestration engine, not direct LLM calls
        if (this.useOrchestration) {
          logger.warn('handleFunctionCall', 'Direct action call blocked - use orchestration', {
            sessionId: this.sessionId,
            function: 'create_job'
          });
          result = {
            success: false,
            message: 'Do NOT call this function directly. The job has NOT been booked yet. You must call capture_confirmation_response with the customer\'s response first. The system will handle the job creation automatically after confirmation.',
            blocked: true
          };
          simplifiedOutput = result;
          break;
        }
        // Validation gate: ensure all required fields are collected (non-orchestration mode)
        if (this.orchestrationEngine) {
          const orchState = this.orchestrationEngine.getState();
          let validation = canExecuteCreateJob(orchState);

          // If still can't execute, guide the LLM to the right step
          if (!validation.canExecute) {
            logger.warn('handleFunctionCall', 'Job creation BLOCKED - validation failed', {
              sessionId: this.sessionId,
              missingFields: validation.missingFields,
              errors: validation.errors
            });

            let guidance = '';
            if (validation.missingFields.includes('selected_slot')) {
              guidance = 'First, ask the customer to select a time slot using capture_slot_selection.';
              this.orchestrationEngine.goToStep('slot_selection');
            } else if (validation.errors.includes('Explicit confirmation required before job creation')) {
              guidance = 'Confirm the details with the customer first.';
              this.orchestrationEngine.goToStep('final_confirmation');
            } else if (validation.missingFields.length > 0) {
              guidance = `Missing information: ${validation.missingFields.join(', ')}. Please collect this first.`;
            }
            
            result = {
              success: false,
              message: guidance || 'Cannot create job yet.',
              blocked: true,
              nextStep: this.orchestrationEngine.getCurrentStep()
            };
            simplifiedOutput = result;
            break;
          }
        }

        if (this.jobService) {
          try {
            // Use orchestration state data (more reliable than LLM args)
            const orchState = this.orchestrationEngine?.getState();
            const collectedData = orchState?.collectedData;
            const selectedSlot = collectedData?.selected_slot;

            const jobParams = {
              slotId: selectedSlot?.slotId || args.slot_id,
              customerFirstName: collectedData?.first_name || args.customer_first_name,
              customerLastName: collectedData?.last_name || args.customer_last_name,
              customerPhone: collectedData?.phone || args.customer_phone,
              serviceType: collectedData?.service_type || args.service_type,
              problemDescription: collectedData?.problem_description || args.problem_description,
              serviceAddress: collectedData?.service_address || args.service_address,
              sessionId: this.sessionId as string,
              preferredTime: collectedData?.preferred_time,
              bookedVia: 'voice_agent' as const,
              // Trade context: resolved trade and organization service
              tradeId: orchState?.tradeId || this.tradeContext.resolvedTradeId || undefined,
              organizationServiceId: orchState?.organizationServiceId || undefined,
            };

            logger.info('handleFunctionCall', '📋 Using orchestration state for job creation', {
              sessionId: this.sessionId,
              hasSelectedSlot: !!selectedSlot,
              slotId: jobParams.slotId,
              firstName: jobParams.customerFirstName,
              lastName: jobParams.customerLastName
            });

            const fullResult = await this.jobService.createJob(jobParams);
            result = fullResult;

            // Track successful job
            if (fullResult.success && fullResult.confirmationNumber) {
              this.bookedJobs.push(fullResult.confirmationNumber);
              logger.success('handleFunctionCall', '🎉 Service job booked successfully', {
                sessionId: this.sessionId,
                confirmationNumber: fullResult.confirmationNumber
              });

              // Update orchestration state with success
              if (this.useOrchestration && this.orchestrationEngine) {
                this.orchestrationEngine.recordActionResult(true, {
                  confirmationNumber: fullResult.confirmationNumber,
                  message: fullResult.message,
                });
              }
            }

            simplifiedOutput = {
              success: fullResult.success,
              confirmationNumber: fullResult.confirmationNumber,
              message: fullResult.message
            };

            logger.info('handleFunctionCall', 'Job creation result', {
              sessionId: this.sessionId as string,
              success: result.success,
              confirmationNumber: result.confirmationNumber
            });
          } catch (jobError) {
            logger.error('handleFunctionCall', jobError, {
              sessionId: this.sessionId,
              function: 'create_job'
            });

            if (this.errorTracker) {
              await this.errorTracker.trackFunctionError(
                'create_job',
                jobError as Error,
                callId,
                args
              );
            }

            // Update orchestration state with failure
            if (this.useOrchestration && this.orchestrationEngine) {
              this.orchestrationEngine.recordActionResult(false, {
                error: (jobError as Error).message || 'Job creation failed'
              });
            }

            result = { success: false, message: 'Failed to schedule the service. Please try again.' };
            simplifiedOutput = result;
          }
        } else {
          result = { success: false, message: 'Job service not available' };
          simplifiedOutput = result;
        }
        break;

      case 'capture_slot_selection':
        // Handle slot selection - match user's choice to stored available slots
        const selectedSlotId = args.slot_id;
        
        logger.info('handleFunctionCall', '📅 Slot selection received', {
          sessionId: this.sessionId,
          slotId: selectedSlotId,

          displayDate: args.display_date,
          displayTime: args.display_time
        });
        
        if (this.useOrchestration && this.orchestrationEngine) {
          // Check if we have stored available slots
          const state = this.orchestrationEngine.getState();

          // For reschedule flow, use reschedule_available_slots and store in reschedule_selected_slot
          const isReschedule = state.intent === 'MANAGE_APPOINTMENT' && state.appointmentAction === 'reschedule';
          const availableSlots = isReschedule
            ? state.collectedData.reschedule_available_slots
            : state.collectedData.available_slots;
          const captureFieldName = isReschedule ? 'reschedule_selected_slot' : 'selected_slot';

          if (availableSlots && availableSlots.length > 0) {
            // Find the matching slot
            const matchedSlot = availableSlots.find(s => s.slotId === selectedSlotId);

            if (matchedSlot) {
              // Store the selected slot in orchestration state
              const slotSelection = {
                slotId: matchedSlot.slotId,
                date: matchedSlot.date,
                time: matchedSlot.time,
                displayDate: matchedSlot.displayDate
              };

              const slotCaptureResult = this.orchestrationEngine.captureField(captureFieldName, slotSelection);

              if (!slotCaptureResult.valid) {
                result = {
                  success: false,
                  message: slotCaptureResult.calmMessage || 'I had trouble selecting that time. Could you try again?',
                  availableSlots: availableSlots.map(s => ({
                    slotId: s.slotId, time: s.time, displayDate: s.displayDate
                  }))
                };
                simplifiedOutput = result;
                logger.warn('handleFunctionCall', '⚠️ Slot capture validation failed', {
                  sessionId: this.sessionId,
                  error: slotCaptureResult.error,
                  slotId: slotSelection.slotId
                });
                break;
              }

              // captureField already advanced step via getNextRequiredStep
              // and enters confirmation mode if next step is final_confirmation

              // Minimal acknowledgment — final_confirmation step handles the full detail readout
              result = {
                success: true,
                message: 'Slot selected successfully.',
                slot: slotSelection,
                nextStep: this.orchestrationEngine.getCurrentStep()
              };
              simplifiedOutput = {
                success: true,
                message: 'Slot selected successfully.',
                nextStep: this.orchestrationEngine.getCurrentStep()
              };

              logger.success('handleFunctionCall', '✅ Slot selected', {
                sessionId: this.sessionId,
                slot: slotSelection,
                newStep: this.orchestrationEngine.getCurrentStep()
              });
            } else {
              // Slot ID not found - try to match by time
              const matchByTime = availableSlots.find(s =>
                s.time === args.display_time ||
                s.displayTime === args.display_time
              );

              if (matchByTime) {
                const slotSelection = {
                  slotId: matchByTime.slotId,
                  date: matchByTime.date,
                  time: matchByTime.time,
                  displayDate: matchByTime.displayDate
                };

                const timeMatchResult = this.orchestrationEngine.captureField(captureFieldName, slotSelection);

                if (!timeMatchResult.valid) {
                  result = {
                    success: false,
                    message: timeMatchResult.calmMessage || 'I had trouble selecting that time. Could you try again?',
                    availableSlots: availableSlots.map(s => ({
                      slotId: s.slotId, time: s.time, displayDate: s.displayDate
                    }))
                  };
                  simplifiedOutput = result;
                  logger.warn('handleFunctionCall', '⚠️ Slot capture (time match) validation failed', {
                    sessionId: this.sessionId,
                    error: timeMatchResult.error,
                    slotId: slotSelection.slotId
                  });
                  break;
                }

                // captureField already advanced step via getNextRequiredStep
                // and enters confirmation mode if next step is final_confirmation

                // Minimal acknowledgment — final_confirmation step handles the full detail readout
                result = {
                  success: true,
                  message: 'Slot selected successfully.',
                  slot: slotSelection,
                  nextStep: this.orchestrationEngine.getCurrentStep()
                };
                simplifiedOutput = {
                  success: true,
                  message: 'Slot selected successfully.',
                  nextStep: this.orchestrationEngine.getCurrentStep()
                };

                logger.success('handleFunctionCall', '✅ Slot matched by time', {
                  sessionId: this.sessionId,
                  slot: slotSelection,
                  newStep: this.orchestrationEngine.getCurrentStep()
                });
              } else {
                result = {
                  success: false,
                  message: 'That slot is no longer available. Please choose another time.',
                  availableSlots: availableSlots.map(s => ({
                    slotId: s.slotId,
                    time: s.time,
                    displayDate: s.displayDate
                  }))
                };
                simplifiedOutput = result;
                
                logger.warn('handleFunctionCall', '⚠️ Slot not found in available slots', {
                  sessionId: this.sessionId,
                  requestedSlotId: selectedSlotId,
                  availableCount: availableSlots.length
                });
              }
            }
          } else {
            // No available slots stored - need to fetch availability first
            result = {
              success: false,
              message: 'Please check availability first before selecting a slot.',
              needsAvailabilityCheck: true
            };
            simplifiedOutput = result;
            
            logger.warn('handleFunctionCall', '⚠️ No available slots in state', {
              sessionId: this.sessionId
            });
          }
        } else {
          // Legacy mode - just pass through
          result = {
            success: true,
            slotId: selectedSlotId,
            message: 'Slot selection recorded'
          };
          simplifiedOutput = result;
        }
        break;

      case 'capture_confirmation_response':
        // Handle LLM-detected confirmation response
        const confirmationResponse = args.response as 'yes' | 'no' | 'correction' | 'unclear';
        
        logger.info('handleFunctionCall', '✅ Confirmation response captured by LLM', {
          sessionId: this.sessionId,
          response: confirmationResponse,
          correctedField: args.corrected_field,
          correctedValue: args.corrected_value
        });
        
        if (this.useOrchestration && this.orchestrationEngine) {
          const state = this.orchestrationEngine.getState();
          
          const confirmSteps = ['final_confirmation', 'confirm_reschedule', 'confirm_cancel'];
          if (confirmSteps.includes(state.step) && state.confirmation.pending) {
            // Process the confirmation response
            if (confirmationResponse === 'yes') {
              // User confirmed - update state
              this.orchestrationEngine.processConfirmationFromLLM('yes');

              // Check if there's a pending action to execute
              const turnResult = this.orchestrationEngine.processTurn({ transcript: '' });

              if (turnResult.pendingAction && this.jobService) {
                logger.info('handleFunctionCall', '⚡ Auto-executing action after confirmation', {
                  sessionId: this.sessionId,
                  actionType: turnResult.pendingAction.type
                });

                // Send function result with "silent" instruction to prevent LLM response
                // The actual response will come from executeOrchestrationAction
                // NOTE: Do NOT include success:true — LLM confuses it with "job creation succeeded"
                this.voiceProvider?.sendFunctionResult(callId, {
                  confirmed: true,
                  message: 'Confirmation captured. Processing job now — please wait for the result.'
                }, {
                  instructions: 'The job is being processed. Do NOT speak while processing - stay SILENT until you receive the result.',
                  continuationType: 'silent'
                });

                // Execute the action - this will call recordActionResult and send the response
                await this.executeOrchestrationAction(turnResult.pendingAction);
                return; // Response will be handled by executeOrchestrationAction
              }

              // No pending action - just acknowledge confirmation
              result = {
                success: true,
                message: 'Confirmation received.',
                confirmed: true
              };
              simplifiedOutput = {
                success: true,
                confirmed: true
              };

              logger.success('handleFunctionCall', '✅ User confirmed', {
                sessionId: this.sessionId,
                hasPendingAction: false
              });
            } else if (confirmationResponse === 'no' || confirmationResponse === 'correction') {
              if (args.corrected_field) {
                // Specific field to correct
                this.orchestrationEngine.processConfirmationFromLLM(confirmationResponse, args.corrected_field);
                const correctionResult = this.orchestrationEngine.requestCorrection(args.corrected_field);

                // If corrected_value provided, capture inline — skip re-asking
                if (args.corrected_value?.trim()) {
                  const orchField = this.mapToOrchestrationField(args.corrected_field);
                  if (orchField) {
                    const captureResult = this.orchestrationEngine.captureField(orchField, args.corrected_value.trim());
                    if (captureResult.valid) {
                      const fieldLabel = args.corrected_field.replace(/_/g, ' ');
                      result = {
                        success: true,
                        message: `Updated ${fieldLabel}. Briefly confirm the change and ask if they're ready to book.`,
                        confirmed: false
                      };
                      simplifiedOutput = {
                        success: true,
                        instruction: `The ${fieldLabel} has been updated. DO NOT re-read the entire summary. Just confirm the change briefly: "Got it, I've updated your ${fieldLabel}. Shall I go ahead and book?" Then wait for their response.`
                      };

                      logger.success('handleFunctionCall', '✅ Inline correction at confirmation', {
                        sessionId: this.sessionId,
                        correctedField: args.corrected_field,
                        nextStep: this.orchestrationEngine.getCurrentStep()
                      });
                      break; // → generic handler builds final_confirmation prompt
                    }
                  }
                }

                // No value provided or capture failed — ask for it
                result = {
                  success: true,
                  message: `What should the ${args.corrected_field.replace(/_/g, ' ')} be?`,
                  confirmed: false,
                  needsCorrection: true,
                  correctedField: args.corrected_field
                };
                simplifiedOutput = {
                  success: true,
                  confirmed: false,
                  instruction: `Ask the customer for the correct ${args.corrected_field.replace(/_/g, ' ')}.`
                };

                logger.info('handleFunctionCall', '🔄 Correction without value — asking', {
                  sessionId: this.sessionId,
                  correctedField: args.corrected_field,
                  rolledBackToStep: correctionResult.rolledBackToStep
                });

              } else {
                // User said "no" but didn't specify what → ask what to change
                // Do NOT mutate state — keep confirmation pending so LLM stays at final_confirmation
                logger.info('handleFunctionCall', '❌ Rejection without field — asking what to change', {
                  sessionId: this.sessionId
                });

                this.voiceProvider?.sendFunctionResult(callId, {
                  success: true,
                  message: 'Customer wants to change something but did not specify what.'
                }, {
                  instructions: `The customer said no but didn't specify what needs to change.\nAsk them: "No problem! What would you like to change?"\nWhen they answer, call capture_confirmation_response with response="correction", the corrected_field, and corrected_value if they provide it.`,
                  continuationType: 'present'
                });
                return; // Early return — bypass generic handler
              }
            } else {
              // Unclear response - ask again
              result = {
                success: true,
                message: 'I want to make sure I have this right. Is everything correct?',
                confirmed: false,
                needsClarification: true
              };
              simplifiedOutput = result;
            }
          } else {
            result = {
              success: false,
              message: 'Not in confirmation state'
            };
            simplifiedOutput = result;
          }
        } else {
          result = { success: false, message: 'Orchestration not available' };
          simplifiedOutput = result;
        }
        break;

      case 'request_data_correction': {
        // Handle when customer says previously captured info is wrong
        // e.g., "That's not right" / "Actually it's 555-1234"
        const correctionField = args.field as string;
        const correctedValue = args.corrected_value as string;
        const correctionReason = args.reason as string;

        logger.info('handleFunctionCall', '🔄 Data correction requested', {
          sessionId: this.sessionId,
          field: correctionField,
          correctedValue: correctedValue ? '(provided)' : '(not provided)',
          reason: correctionReason,
          currentStep: this.orchestrationEngine?.getCurrentStep()
        });

        if (this.useOrchestration && this.orchestrationEngine) {
          // Guard: Only allow correction for fields that have actually been captured
          const corrState = this.orchestrationEngine.getState();
          const orchField = this.mapToOrchestrationField(correctionField);
          const fieldValue = orchField ? (corrState.collectedData as any)[orchField] : undefined;

          if (!fieldValue) {
            // Field not captured yet — if corrected_value was provided, treat as first capture
            if (correctedValue?.trim() && orchField) {
              logger.info('handleFunctionCall', '🔄 Correction on uncaptured field — routing to captureField', {
                sessionId: this.sessionId,
                field: correctionField,
                orchField,
                hasValue: true
              });
              const captureResult = this.orchestrationEngine.captureField(orchField, correctedValue.trim());
              if (captureResult.valid) {
                result = { success: true, message: `Got it. Continue to the next question.` };
                simplifiedOutput = { success: true, instruction: `Captured. Continue to the next question.` };
                break;
              } else {
                result = { success: false, message: captureResult.calmMessage || 'Please try again.' };
                simplifiedOutput = result;
                break;
              }
            }

            logger.warn('handleFunctionCall', '⚠️ Correction rejected — field not yet captured', {
              sessionId: this.sessionId,
              field: correctionField,
              orchField
            });
            result = {
              success: false,
              message: `No ${correctionField} has been captured yet. Continue with the current question.`
            };
            break;
          }

          // Safety net: Check for same-value correction BEFORE rollback
          // If the corrected value matches what's already captured, it's likely a confirmation or hallucination
          if (correctionField === 'phone' && correctedValue?.trim() && fieldValue) {
            const normalizedCorrected = correctedValue.trim().replace(/\D/g, '');
            const normalizedExisting = String(fieldValue).replace(/\D/g, '');
            if (normalizedCorrected && normalizedExisting && normalizedCorrected === normalizedExisting) {
              {
                // Same value "correction" — LLM hallucinated or user confirmed; don't roll back
                logger.warn('handleFunctionCall', '⚠️ Corrected value matches existing — ignoring same-value correction', {
                  sessionId: this.sessionId,
                  field: correctionField
                });
                result = {
                  success: true,
                  field: correctionField,
                  message: `Phone number is already captured as ${normalizedExisting}. Continue with the current question.`
                };
                simplifiedOutput = {
                  success: true,
                  instruction: `Phone already captured. Continue to the next question.`
                };
                break;
              }
            }
          }

          const correctionResult = this.orchestrationEngine.requestCorrection(correctionField);

          if (correctionResult.success && correctedValue?.trim()) {
            // Inline correction — try to capture the corrected value immediately
            const orchField = this.mapToOrchestrationField(correctionField);
            if (orchField) {
              const captureResult = this.orchestrationEngine.captureField(orchField, correctedValue.trim());
              if (captureResult.valid) {
                result = {
                  success: true,
                  field: correctionField,
                  message: `Updated ${correctionField}. Continue to the next question.`
                };
                simplifiedOutput = {
                  success: true,
                  instruction: `The ${correctionField} has been corrected. Briefly confirm and move on.`
                };

                logger.success('handleFunctionCall', '✅ Inline correction captured', {
                  sessionId: this.sessionId,
                  field: correctionField
                });
              } else {
                // Inline correction failed validation — ask again
                result = {
                  success: true,
                  field: correctionField,
                  rolledBackToStep: correctionResult.rolledBackToStep,
                  message: `${captureResult.calmMessage || "That didn't work either."} Ask for the correct ${correctionField}.`
                };
                simplifiedOutput = result;

                logger.info('handleFunctionCall', '⚠️ Inline correction failed validation', {
                  sessionId: this.sessionId,
                  field: correctionField,
                  error: captureResult.error
                });
              }
            } else {
              // Couldn't map field — fall through to standard re-ask
              result = {
                success: true,
                field: correctionField,
                rolledBackToStep: correctionResult.rolledBackToStep,
                message: `Ask the customer for the correct ${correctionField}.`
              };
              simplifiedOutput = {
                success: true,
                instruction: `The ${correctionField} has been cleared. Please ask the customer for the correct ${correctionField}.`
              };
            }
          } else if (correctionResult.success) {
            // No corrected value — existing re-ask behavior
            result = {
              success: true,
              field: correctionField,
              rolledBackToStep: correctionResult.rolledBackToStep,
              message: `Ask the customer for the correct ${correctionField}.`
            };
            simplifiedOutput = {
              success: true,
              instruction: `The ${correctionField} has been cleared. Please ask the customer for the correct ${correctionField}.`
            };

            logger.success('handleFunctionCall', '✅ Correction applied, rolled back', {
              sessionId: this.sessionId,
              field: correctionField,
              rolledBackToStep: correctionResult.rolledBackToStep
            });
          } else {
            result = {
              success: false,
              message: 'Could not process the correction. Please continue with the current question.'
            };
            simplifiedOutput = result;
          }
        } else {
          result = { success: false, message: 'Orchestration not available' };
          simplifiedOutput = result;
        }
        break;
      }

      case 'capture_intent_change': {
        // Handle when customer wants to switch intent mid-conversation
        // Only one intent supported (BOOK_JOB), so this is a no-op
        const newIntentRaw = args.new_intent as string;
        const intentChangeReason = args.reason as string;

        logger.info('handleFunctionCall', '🔄 Intent change requested by LLM', {
          sessionId: this.sessionId,
          newIntent: newIntentRaw,
          reason: intentChangeReason
        });

        if (this.useOrchestration && this.orchestrationEngine) {
          const intentMap: Record<string, string> = {
            'book_job': 'BOOK_JOB',
            'manage_appointment': 'MANAGE_APPOINTMENT'
          };
          const newIntent = intentMap[newIntentRaw?.toLowerCase()] as Intent;

          if (newIntent) {
            const switchResult = this.orchestrationEngine.switchIntent(newIntent);

            // Update tools for the new intent
            this.updateToolsForStep(switchResult.nextStep, newIntent);

            result = {
              success: true,
              previousIntent: switchResult.previousIntent,
              newIntent: newIntent,
              nextStep: switchResult.nextStep,
              preservedData: switchResult.preservedFields,
              message: `Intent confirmed as ${newIntent}. Previously collected data has been preserved.`
            };
            simplifiedOutput = {
              success: true,
              newIntent: newIntent,
              nextStep: switchResult.nextStep,
              instruction: `Continue with ${newIntent} flow. Customer data has been preserved.`
            };

            logger.success('handleFunctionCall', '✅ Intent confirmed via LLM request', {
              sessionId: this.sessionId,
              previousIntent: switchResult.previousIntent,
              newIntent: newIntent,
              nextStep: switchResult.nextStep,
              preservedFields: switchResult.preservedFields
            });
          } else {
            result = {
              success: false,
              message: `Invalid intent: ${newIntentRaw}. Valid intent is: book_job.`
            };
            simplifiedOutput = result;
          }
        } else {
          result = { success: false, message: 'Orchestration not available' };
          simplifiedOutput = result;
        }
        break;
      }

      case 'capture_additional_help_response':
        // Handle when customer is done (no more help needed)
        const additionalHelpResponse = args.response as 'no';
        
        logger.info('handleFunctionCall', '🤝 Additional help response captured', {
          sessionId: this.sessionId,
          response: additionalHelpResponse
        });
        
        if (this.useOrchestration && this.orchestrationEngine) {
          const helpState = this.orchestrationEngine.getState();
          
          if (helpState.step === 'offer_additional_help' || helpState.step === 'appointment_post_action') {
            // User is done - proceed to end call
            this.orchestrationEngine.captureField('needs_more_help', false);
            
            result = {
              success: true,
              needsMoreHelp: false,
              nextAction: 'end_call'
            };
            simplifiedOutput = {
              success: true,
              needsMoreHelp: false,
              instruction: 'Say a warm goodbye: "Thank you so much for calling! Have a wonderful day. Goodbye!" Then call end_call with reason: "completed".'
            };
            
            logger.success('handleFunctionCall', '👋 User done, proceeding to end call', {
              sessionId: this.sessionId
            });
          } else {
            result = {
              success: false,
              message: 'Not in offer_additional_help state'
            };
            simplifiedOutput = result;
          }
        } else {
          result = { success: false, message: 'Orchestration not available' };
          simplifiedOutput = result;
        }
        break;

      case 'lookup_appointments': {
        // Look up customer's existing appointments by phone number
        const lookupPhone = args.customer_phone as string;

        logger.info('handleFunctionCall', '🔍 Looking up appointments', {
          sessionId: this.sessionId,
          phone: lookupPhone ? '***' + lookupPhone.slice(-4) : 'none'
        });

        if (this.useOrchestration && this.orchestrationEngine && this.jobService) {
          // Validate phone (10 digits)
          const phoneDigits = lookupPhone?.replace(/\D/g, '') || '';
          if (phoneDigits.length !== 10) {
            result = {
              success: false,
              message: 'I need a valid 10-digit phone number to look up your appointments.'
            };
            simplifiedOutput = result;
            break;
          }

          // Capture phone in orchestration state
          this.orchestrationEngine.captureField('phone', phoneDigits);

          try {
            const lookupResult = await this.jobService.lookupAppointments(phoneDigits);

            if (lookupResult.success) {
              const appointments = lookupResult.appointments || [];

              // Record lookup results — handles 0/1/N logic internally
              const lookupTurnResult = this.orchestrationEngine.recordAppointmentLookup(appointments);

              // Update tools for the next step
              this.updateToolsForStep(lookupTurnResult.nextStep, lookupTurnResult.state.intent);

              if (appointments.length === 0) {
                result = {
                  success: true,
                  appointments: [],
                  message: 'No upcoming appointments found for this phone number.'
                };
                simplifiedOutput = result;
              } else {
                result = {
                  success: true,
                  appointments: appointments.map((a, i) => ({
                    index: i + 1,
                    serviceType: a.serviceType,
                    date: a.displayDate,
                    time: a.displayTime,
                    address: a.serviceAddress,
                    confirmationNumber: a.confirmationNumber
                  })),
                  count: appointments.length,
                  autoSelected: appointments.length === 1,
                  message: appointments.length === 1
                    ? `Found 1 appointment: ${appointments[0].serviceType} on ${appointments[0].displayDate} at ${appointments[0].displayTime}.`
                    : `Found ${appointments.length} upcoming appointments.`
                };
                simplifiedOutput = {
                  success: true,
                  count: appointments.length,
                  appointments: appointments.map((a, i) => ({
                    index: i + 1,
                    serviceType: a.serviceType,
                    date: a.displayDate,
                    time: a.displayTime
                  })),
                  autoSelected: appointments.length === 1,
                  nextStep: this.orchestrationEngine.getCurrentStep()
                };
              }

              logger.success('handleFunctionCall', '✅ Appointment lookup complete', {
                sessionId: this.sessionId,
                appointmentCount: appointments.length,
                nextStep: this.orchestrationEngine.getCurrentStep()
              });
            } else {
              result = {
                success: false,
                message: lookupResult.error || 'Failed to look up appointments. Please try again.'
              };
              simplifiedOutput = result;
            }
          } catch (lookupError) {
            logger.error('handleFunctionCall', lookupError, {
              sessionId: this.sessionId,
              function: 'lookup_appointments'
            });
            result = {
              success: false,
              message: 'There was an error looking up your appointments. Please try again.'
            };
            simplifiedOutput = result;
          }
        } else {
          result = { success: false, message: 'Service not available' };
          simplifiedOutput = result;
        }
        break;
      }

      case 'capture_appointment_selection': {
        // Handle appointment selection from a list of found appointments
        const appointmentIndex = args.appointment_index as number;

        logger.info('handleFunctionCall', '📋 Appointment selection received', {
          sessionId: this.sessionId,
          index: appointmentIndex
        });

        if (this.useOrchestration && this.orchestrationEngine) {
          const selState = this.orchestrationEngine.getState();
          const appointments = selState.collectedData.customer_appointments;

          if (!appointments || appointments.length === 0) {
            result = {
              success: false,
              message: 'No appointments available to select from. Please look up appointments first.'
            };
            simplifiedOutput = result;
            break;
          }

          // Convert 1-based index to 0-based
          const zeroIndex = appointmentIndex - 1;
          if (zeroIndex < 0 || zeroIndex >= appointments.length) {
            result = {
              success: false,
              message: `Please choose a number between 1 and ${appointments.length}.`,
              availableAppointments: appointments.map((a, i) => ({
                index: i + 1,
                serviceType: a.serviceType,
                date: a.displayDate,
                time: a.displayTime
              }))
            };
            simplifiedOutput = result;
            break;
          }

          const selectedAppt = appointments[zeroIndex];
          this.orchestrationEngine.captureField('selected_appointment', selectedAppt);

          // Update tools for the next step
          const nextStep = this.orchestrationEngine.getCurrentStep();
          const intent = this.orchestrationEngine.getIntent();
          this.updateToolsForStep(nextStep, intent);

          result = {
            success: true,
            selectedAppointment: {
              serviceType: selectedAppt.serviceType,
              date: selectedAppt.displayDate,
              time: selectedAppt.displayTime,
              address: selectedAppt.serviceAddress,
              confirmationNumber: selectedAppt.confirmationNumber
            },
            nextStep
          };
          simplifiedOutput = {
            success: true,
            message: `Selected: ${selectedAppt.serviceType} on ${selectedAppt.displayDate} at ${selectedAppt.displayTime}.`,
            nextStep
          };

          logger.success('handleFunctionCall', '✅ Appointment selected', {
            sessionId: this.sessionId,
            jobId: selectedAppt.jobId,
            nextStep
          });
        } else {
          result = { success: false, message: 'Orchestration not available' };
          simplifiedOutput = result;
        }
        break;
      }

      case 'capture_appointment_action': {
        // Handle when customer specifies what they want to do with their appointment
        const appointmentAction = args.action as 'lookup' | 'reschedule' | 'cancel';

        logger.info('handleFunctionCall', '🎯 Appointment action captured', {
          sessionId: this.sessionId,
          action: appointmentAction
        });

        if (this.useOrchestration && this.orchestrationEngine) {
          this.orchestrationEngine.setAppointmentAction(appointmentAction);
          this.orchestrationEngine.captureField('appointment_action', appointmentAction);

          // Update tools for the next step (skipping logic will handle branch routing)
          const nextStep = this.orchestrationEngine.getCurrentStep();
          const intent = this.orchestrationEngine.getIntent();
          this.updateToolsForStep(nextStep, intent);

          result = {
            success: true,
            action: appointmentAction,
            nextStep,
            message: `Action set to ${appointmentAction}.`
          };
          simplifiedOutput = {
            success: true,
            action: appointmentAction,
            nextStep
          };

          logger.success('handleFunctionCall', '✅ Appointment action set', {
            sessionId: this.sessionId,
            action: appointmentAction,
            nextStep
          });
        } else {
          result = { success: false, message: 'Orchestration not available' };
          simplifiedOutput = result;
        }
        break;
      }

      case 'capture_additional_question':
        // Handle when customer asks a question (pricing, hours, services, etc.)
        const questionText = args.question as string;
        const questionTopic = args.topic as string;
        
        logger.info('handleFunctionCall', '❓ Additional question captured', {
          sessionId: this.sessionId,
          question: questionText,
          topic: questionTopic
        });
        
        if (this.useOrchestration && this.orchestrationEngine) {
          // Store the question for desk manager review
          this.orchestrationEngine.storeAdditionalQuestion(questionText, questionTopic);
          
          const questionState = this.orchestrationEngine.getState();
          const totalQuestions = questionState.collectedData.additional_questions?.length || 0;
          
          logger.info('handleFunctionCall', '📝 Question stored for desk manager review', {
            sessionId: this.sessionId,
            totalQuestions,
            question: questionText,
            topic: questionTopic
          });
          
          result = {
            success: true,
            message: 'Answer the question, then ask if there is anything else you can help with.',
            questionLogged: true,
            askAgain: true
          };
          simplifiedOutput = {
            success: true,
            message: 'Answer their question, then ask: "Is there anything else I can help you with?"'
          };
        } else {
          result = { success: true, message: 'Question received' };
          simplifiedOutput = result;
        }
        break;

    }

    // Use simplified output if available, otherwise use full result
    const outputForProvider = simplifiedOutput || result;

    // ⏱️ LATENCY: Track function call total time
    const funcEndTime = Date.now();
    const funcDuration = funcEndTime - funcStartTime;
    this.callPerformanceMetrics.functionCallDurations.push(funcDuration);
    logger.info('handleFunctionCall', '⏱️ [FUNC_END] Function call complete', {
      sessionId: this.sessionId,
      name,
      funcDuration_ms: funcDuration,
      success: outputForProvider.success
    });

    // Log function call to event logger
    this.callEventLogger?.emitFunctionCall({
      name,
      args: args || {},
      resultSummary: `${outputForProvider.success ? 'success' : 'failure'}: ${(outputForProvider.message || '').substring(0, 100)}`,
      durationMs: funcDuration
    });

    // Send result to voice provider
    if (this.voiceProvider?.isConnected()) {
      // In orchestration mode, include instructions for next step
      if (this.useOrchestration && this.orchestrationEngine) {
        // CRITICAL FIX: Use CALCULATED next step for tools, not stored step
        // The prompt uses getNextRequiredStep() to determine what to ask next
        // Tools must match the prompt's instructions
        const currentIntent = this.orchestrationEngine.getIntent();
        const { step: calculatedNextStep } = getNextRequiredStep(this.orchestrationEngine.getState());
        this.updateToolsForStep(calculatedNextStep, currentIntent);

        // Check if next step is an action that should auto-execute
        const pendingAction = this.orchestrationEngine.getPendingAction();
        if (pendingAction && this.jobService) {
          // Send function output silently — action handler will send response
          this.voiceProvider.sendFunctionResult(callId, outputForProvider, {
            continuationType: 'silent'
          });

          logger.info('handleFunctionCall', '⚡ Auto-executing action after step advancement', {
            sessionId: this.sessionId,
            functionName: name,
            calculatedNextStep,
            actionType: pendingAction.type
          });

          await this.executeOrchestrationAction(pendingAction);
          return; // Response handled by executeOrchestrationAction
        }

        // Normal path: send function result with next step instructions
        const nextPrompt = this.orchestrationEngine.buildCurrentPrompt();

        this.voiceProvider.sendFunctionResult(callId, outputForProvider, {
          instructions: nextPrompt.instructions,
          continuationType: nextPrompt.continuationType,
          lastCapturedContext
        });

        logger.info('handleFunctionCall', '➡️ Sent function result with next step instructions', {
          sessionId: this.sessionId,
          functionName: name,
          calculatedNextStep,
          storedStep: this.orchestrationEngine.getCurrentStep(),
          hasInstructions: true,
          promptLength: nextPrompt.instructions.length
        });
      } else {
        // Legacy mode - no instructions, session prompt handles flow
        this.voiceProvider.sendFunctionResult(callId, outputForProvider);
      }
    }
    } finally {
      this.pendingAsyncFunctionCalls--;
    }
  }

  /**
   * Process user transcript through conversation state engine
   * This determines HOW to respond (tone, pacing, templates)
   * STEP 1-5: Full integration of behavioral control
   * 
   * When orchestration is enabled (useOrchestration = true):
   * - Backend controls flow via OrchestrationEngine
   * - LLM only renders the question decided by the backend
   * - All state, validation, and flow control is backend-owned
   */

  /**
   * Detect if the customer is requesting to speak with a human.
   * Conservative patterns — only matches clear, unambiguous requests.
   */
  private detectHumanTransferRequest(transcript: string): boolean {
    const patterns = [
      // "talk/speak/chat to/with a person/human/someone/somebody"
      /\b(talk|speak|chat)\b.{0,20}\b(to|with)\b.{0,10}\b(person|human|someone|somebody)\b/i,
      // "want/need/let me ... talk/speak ... person/human/someone"
      /\b(want|need|let)\b.{0,20}\b(talk|speak|chat)\b.{0,20}\b(person|human|someone|somebody)\b/i,
      // "want/need/give me a person/human/someone/operator/receptionist"
      /\b(want|need|give)\b.{0,15}\b(person|human|someone|somebody|operator|receptionist)\b/i,
      // "I need a human" / "need a person"
      /\bneed\b.{0,10}\b(human|person)\b/i,
      // "real/actual/live person/human/agent" anywhere
      /\b(real|actual|live)\s+(person|human|agent|representative)\b/i,
      // "transfer/connect/put me to/with/through"
      /\b(transfer|connect|put)\b.{0,10}\b(me|us)\b.{0,10}\b(to|with|through)\b/i,
      // "don't want / not a robot/AI/bot/machine/computer"
      /\b(not|don'?t)\b.{0,20}\b(robot|bot|ai|machine|computer|automated)\b/i,
      // "talk/speak ... not with/to you"
      /\b(talk|speak|chat)\b.{0,40}\bnot\s+(with|to)\s+you\b/i,
      // Role-based: "operator" / "receptionist" / "front desk" (standalone intent)
      /\b(get|reach|call)\b.{0,15}\b(operator|receptionist|front\s*desk|staff)\b/i,
      // "someone at/in/from the office/company"
      /\b(someone|somebody|person)\b.{0,15}\b(at|in|from)\b.{0,15}\b(office|company|front\s*desk)\b/i,
    ];

    return patterns.some(p => p.test(transcript));
  }

  private processUserTranscript(transcript: string, source: 'deepgram' | 'openai' = 'openai'): void {
    // ⏱️ LATENCY: Track when transcript processing begins
    const transcriptReceivedTime = Date.now();
    logger.info('processUserTranscript', '⏱️ [TX] Transcript RECEIVED for processing', {
      sessionId: this.sessionId,
      tx_transcriptReceived: transcriptReceivedTime,
      transcriptLength: transcript?.length || 0
    });

    // Send user transcript to browser for live display
    this.sendToBrowser({ type: 'transcript', role: 'user', text: transcript });
    
    // SAFETY: Filter out empty or minimal transcripts (likely noise/echo)
    const trimmed = transcript?.trim() || '';
    if (trimmed.length < 2) {
      logger.warn('processUserTranscript', '🔇 Ignoring empty/minimal transcript (likely noise)', {
        sessionId: this.sessionId,
        transcriptLength: trimmed.length,
        transcript: trimmed
      });
      return; // Don't process - prevents hallucination on empty input
    }
    
    // Orchestration mode is always enabled - route to orchestrated handler
    if (this.orchestrationEngine) {
      this.processUserTranscriptOrchestrated(transcript, source).catch(err => {
        logger.error('processUserTranscript', 'Orchestrated processing failed', {
          sessionId: this.sessionId,
          error: err?.message || String(err)
        });
      });
      return;
    }
    
    // Fallback: orchestration not initialized - log error and trigger basic response
    logger.error('processUserTranscript', '⚠️ Orchestration engine not initialized', {
      sessionId: this.sessionId
    });
    
    // Trigger basic response with guardrail instructions so LLM doesn't improvise
    if (this.voiceProvider && typeof (this.voiceProvider as any).createResponse === 'function') {
      const agentName = this.tradeContext?.agentName || 'Alex';
      const fallbackInstructions = `You are ${agentName}, a service coordinator. Ask the customer: "I'm sorry, could you please tell me what I can help you with today?" Then STOP and WAIT for their response. Do NOT diagnose issues or estimate pricing.`;
      (this.voiceProvider as any).createResponse({ instructions: fallbackInstructions, max_output_tokens: 150 }, 'processUserTranscript_fallback');
    }
  }

  /**
   * Process user transcript using the deterministic orchestration engine
   * Backend controls flow - LLM only renders questions
   * 
   * Simple flow: User speaks → VAD waits → Process immediately → LLM responds
   * VAD silence is extended for data collection steps (phone, address, etc.)
   */
  private async processUserTranscriptOrchestrated(transcript: string, source: 'deepgram' | 'openai' = 'openai'): Promise<void> {
    // ⏱️ LATENCY: Track orchestration processing time
    const orchStartTime = Date.now();
    this.turnTimingMs.orchStart = orchStartTime;
    
    if (!this.orchestrationEngine) {
      logger.error('processUserTranscriptOrchestrated', 'Orchestration engine not initialized', {
        sessionId: this.sessionId
      });
      return;
    }
    
    // Get emotional context from conversation state engine (if available)
    let emotionalContext: { emotion: 'neutral' | 'anxious' | 'distressed'; confusion: 0 | 1 | 2; urgency: 'low' | 'medium' | 'high' } | undefined;
    
    if (this.conversationEngine) {
      const emotionalState = this.conversationEngine.processUserTurn(transcript);
      emotionalContext = {
        emotion: emotionalState.emotion,
        confusion: emotionalState.confusionLevel,
        urgency: emotionalState.urgency
      };

      // Log state signal to event logger
      this.callEventLogger?.emitStateSignal({
        emotion: emotionalState.emotion,
        confusionLevel: emotionalState.confusionLevel,
        urgency: emotionalState.urgency,
        frustrationDetected: emotionalState.frustrationDetected
      });

      // Reset emergency counter when urgency drops
      if (emotionalState.urgency !== 'high') {
        this.emergencyResponseCount = 0;
      }
    }
    
    // Build user input for orchestration engine
    const userInput: UserInput = {
      transcript
    };

    // Track previous step before processing (for event wiring)
    const previousStep = this.orchestrationEngine.getState().step;

    // Process turn through orchestration engine
    const result = this.orchestrationEngine.processTurn(userInput);

    // Detect customer requesting human transfer (before logging & prompt building)
    if (!result.state.needsEscalation && this.detectHumanTransferRequest(transcript)) {
      logger.info('processUserTranscriptOrchestrated', '🚨 Customer requesting human transfer detected', {
        sessionId: this.sessionId,
        currentStep: result.nextStep,
        transcript: transcript.substring(0, 80)
      });
      this.orchestrationEngine.requestEscalation('customer_requested_human');
      // Re-read state after escalation — processTurn result is now stale
      result.state = this.orchestrationEngine.getState();
      result.nextStep = 'escalate';
    }

    // Log turn event to call event logger
    this.callEventLogger?.emitTurn({
      transcript,
      step: result.nextStep,
      intent: result.state.intent,
      intentLocked: result.state.intentLocked,
      turnCount: result.state.turnCount,
      source
    });

    // Log step transition if step changed
    if (result.nextStep !== previousStep) {
      const hasValidation = Object.keys(result.state.validationErrors).length > 0;
      this.callEventLogger?.emitStepTransition({
        fromStep: previousStep,
        toStep: result.nextStep,
        reason: hasValidation ? 'validation_failure' : 'advancement'
      });
    }

    // Emit events to conversation engine based on orchestration outcome
    // This keeps confusion/emotion tracking functional via event-driven updates
    if (this.conversationEngine) {
      const hasValidationErrors = Object.keys(result.state.validationErrors).length > 0;
      const stepUnchanged = result.nextStep === previousStep;

      // Track consecutive turns at the same step for accurate confusion detection
      // Prevents false repeated_clarification during normal Deepgram re-processing
      if (result.nextStep === this.lastConfusionCheckStep) {
        this.turnsAtCurrentStep++;
      } else {
        this.turnsAtCurrentStep = 0;
        this.lastConfusionCheckStep = result.nextStep;
      }

      if (hasValidationErrors) {
        this.conversationEngine.emitEvent({ type: 'validation_failure' });
      } else if (stepUnchanged && this.turnsAtCurrentStep >= 2) {
        // Only bump confusion after 2+ consecutive turns at the same step
        this.conversationEngine.emitEvent({ type: 'repeated_clarification' });
      } else if (!stepUnchanged) {
        // Step advanced — decay confusion
        this.conversationEngine.emitEvent({ type: 'clear_turn' });
      }
      // If stepUnchanged but turnsAtCurrentStep < 2: no event (neutral — don't bump, don't decay)
    }
    
    logger.info('processUserTranscriptOrchestrated', '🎯 Orchestration turn processed', {
      sessionId: this.sessionId,
      intent: result.state.intent,
      step: result.nextStep,
      flowComplete: result.state.flowComplete,
      hasPendingAction: !!result.pendingAction,
      intentChanged: result.intentChanged,
      question: result.question.substring(0, 50)
    });
    
    // Log intent change for debugging
    if (result.intentChanged) {
      logger.info('processUserTranscriptOrchestrated', '🔄 Intent switched mid-conversation', {
        sessionId: this.sessionId,
        newIntent: result.state.intent,
        newStep: result.nextStep
      });
    }
    
    // Check for electrical emergency AFTER orchestration — data is already captured
    // Skip during problem-description steps where customers are EXPECTED to describe issues
    if (detectElectricalEmergency(transcript, this.tradeContext)) {
      const issueDescriptionSteps = ['service_type', 'problem_description', 'greeting', 'clarify_intent'];
      if (!issueDescriptionSteps.includes(result.nextStep)) {
        if (this.emergencyResponseCount < this.maxEmergencyResponses) {
          this.emergencyResponseCount++;
          logger.warn('processUserTranscriptOrchestrated', '🚨 Electrical emergency detected (post-orchestration)', {
            sessionId: this.sessionId,
            step: result.nextStep,
            emergencyCount: this.emergencyResponseCount
          });
          this.sendForcedEmergencyResponse();
          return;
        }
      }
    }

    // Check for escalation
    if (result.state.needsEscalation) {
      this.sendToBrowser({
        type: 'escalation.recommended',
        reason: result.state.escalationReason || 'orchestration_escalation',
        state: {
          step: result.nextStep,
          turnCount: result.state.turnCount
        }
      });
    }
    
    // Execute pending action if any
    if (result.pendingAction && this.jobService) {
      await this.executeOrchestrationAction(result.pendingAction);
      return; // Response will be triggered after action completes
    }

    // Fallback: if processTurn didn't set pendingAction, check directly via getPendingAction.
    // This catches actions that may not have been detected by processTurn
    // if the step was already at an action step when the user spoke (e.g., "Are you there?").
    if (!result.pendingAction) {
      const autoAction = this.orchestrationEngine.getPendingAction();
      if (autoAction && this.jobService) {
        logger.info('processUserTranscriptOrchestrated', '⚡ Auto-executing action (fallback)', {
          sessionId: this.sessionId,
          actionType: autoAction.type,
          step: result.nextStep
        });
        await this.executeOrchestrationAction(autoAction);
        return; // Response will be triggered after action completes
      }
    }

    // Update tools for the new step (latency optimization)
    // EXCEPTION: When Deepgram won and previousStep was greeting/clarify_intent,
    // keep GREETING tools active so capture_greeting_data is in the tool set.
    // The capture_greeting_data handler (line 2181-2185) updates tools after processing.
    const isGreetingExtraction = source === 'deepgram' && (previousStep === 'greeting' || previousStep === 'clarify_intent');
    if (isGreetingExtraction) {
      // Only update speech timing for new step, but keep GREETING tools
      try {
        const stepDef = getStepDefinition(result.nextStep as Step);
        this.speechControl?.updateStepConfig(stepDef);
      } catch { /* Unknown step — non-fatal */ }
    } else {
      this.updateToolsForStep(result.nextStep, result.state.intent);
    }
    
    // Build prompt for LLM
    const prompt = this.orchestrationEngine.buildCurrentPrompt(emotionalContext);

    // ⏱️ LATENCY: Log processing time before triggering response
    const orchEndTime = Date.now();
    this.turnTimingMs.orchEnd = orchEndTime;
    const orchProcessingTime = orchEndTime - orchStartTime;
    logger.info('processUserTranscriptOrchestrated', '⏱️ [ORCH] Orchestration processing complete', {
      sessionId: this.sessionId,
      orchProcessingTime_ms: orchProcessingTime,
      promptLength: prompt.instructions.length
    });

    // When Deepgram won the race, the user's transcript was injected as a text
    // conversation item BEFORE this response.create. The realtime mini model often
    // ignores the softer "check if already mentioned" conditional and re-asks the
    // question instead of calling capture_customer_data. The extraction prefix
    // tells the model to check the user's last message for relevant data.
    //
    // The prefix must be CONDITIONAL — not all transcripts contain data for the
    // current step. E.g., "I want to book" doesn't contain a visit_reason.
    // If data IS present: call the capture function (acknowledge + extract).
    // If data is NOT present: ask the question naturally.
    let instructions = prompt.instructions;
    if (source === 'deepgram') {
      if (previousStep === 'greeting' || previousStep === 'clarify_intent') {
        // Greeting-specific prefix — name the exact function and params
        instructions = `⚠️ The customer just responded. Their answer is in the LAST message above.\nYou MUST call capture_greeting_data now with whatever you can extract:\n- intent: what they want (book_job/unclear)\n- service_type: any service mentioned (or leave empty)\n- customer_name: their name ONLY if they introduced themselves (e.g., "I'm John", "My name is Sarah") — do NOT capture a name if they are greeting you by your name\nCall the function, then briefly acknowledge (1 sentence). Do NOT ask any follow-up questions — the next question will be provided automatically.\n\n${instructions}`;
      } else {
        instructions = `⚠️ The customer's answer is in their LAST message above.\nIF data for this step is present: call the capture function with their data. You may briefly acknowledge (1 sentence). Do NOT ask any follow-up questions — the next question will be provided automatically after the function call.\nIF NOT present: ask the question naturally.\n\n${instructions}`;
      }
    }

    this.triggerOrchestrationResponse(instructions, result.simplifyLanguage, { continuationType: prompt.continuationType });
  }
  
  /**
   * Execute an action determined by the orchestration engine
   */
  private async executeOrchestrationAction(action: { type: string; params: Record<string, any> }): Promise<void> {
    if (!this.jobService || !this.orchestrationEngine) return;

    logger.info('executeOrchestrationAction', '⚡ Executing orchestration action', {
      sessionId: this.sessionId,
      actionType: action.type
    });

    let success = false;
    let result: any = {};

    try {
      switch (action.type) {
        case 'get_availability':
          const availResult = await this.jobService.getAvailability({
            startDate: action.params.start_date,
            endDate: action.params.end_date,
            timePreference: action.params.time_preference
          });
          success = availResult.success;
          result = availResult;
          if (success && availResult.slots) {
            // Use reschedule_availability when in reschedule flow
            const availState = this.orchestrationEngine.getState();
            const lookupType = (availState.intent === 'MANAGE_APPOINTMENT' && availState.appointmentAction === 'reschedule')
              ? 'reschedule_availability'
              : 'availability';
            this.orchestrationEngine.recordLookupResult(lookupType as any, availResult.slots as any);
          }
          break;

        case 'create_job':
          const jobResult = await this.jobService.createJob({
            slotId: action.params.slot_id,
            customerFirstName: action.params.customer_first_name,
            customerLastName: action.params.customer_last_name,
            customerPhone: action.params.customer_phone,
            serviceType: action.params.service_type,
            problemDescription: action.params.problem_description,
            serviceAddress: action.params.service_address,
            sessionId: this.sessionId as string,
            preferredTime: action.params.preferred_time,
            bookedVia: 'voice_agent',
            tradeId: action.params.trade_id || this.tradeContext.resolvedTradeId || undefined,
            organizationServiceId: action.params.organization_service_id || undefined,
          });
          success = jobResult.success;
          result = jobResult;
          if (success && jobResult.confirmationNumber) {
            this.bookedJobs.push(jobResult.confirmationNumber);
          }
          break;

        case 'reschedule_job':
          const rescheduleResult = await this.jobService.rescheduleJob(
            action.params.job_id,
            action.params.new_slot_id
          );
          success = rescheduleResult.success;
          result = rescheduleResult;
          break;

        case 'cancel_job':
          const cancelResult = await this.jobService.cancelJob(action.params.job_id);
          success = cancelResult.success;
          result = cancelResult;
          break;
      }
    } catch (error) {
      logger.error('executeOrchestrationAction', error, {
        sessionId: this.sessionId,
        actionType: action.type
      });
      success = false;
      result = { error: (error as Error).message };
    }

    // Guard: session may have ended during the job service API await
    // (e.g., browser disconnect while waiting for job service response)
    if (this.isCleanedUp || !this.orchestrationEngine) {
      logger.warn('executeOrchestrationAction', 'Session ended during action execution, aborting', {
        sessionId: this.sessionId,
        actionType: action.type,
        success
      });
      return;
    }

    // For successful availability lookup: recordLookupResult already stored results and advanced step.
    // DON'T call recordActionResult — it sets the generic actionResults flag which
    // causes getNextRequiredStep to incorrectly skip subsequent write actions (create_job).
    // Availability completion is tracked separately via available_slots in collectedData.
    if (action.type === 'get_availability' && success) {
      const nextStep = this.orchestrationEngine.getCurrentStep();
      const intent = this.orchestrationEngine.getIntent();
      this.updateToolsForStep(nextStep, intent);
      const prompt = this.orchestrationEngine.buildCurrentPrompt();
      this.triggerOrchestrationResponse(prompt.instructions, false, { continuationType: prompt.continuationType });
      return;
    }

    // For write actions (create_job) and failed lookups:
    const turnResult = this.orchestrationEngine.recordActionResult(success, result);
    this.updateToolsForStep(turnResult.nextStep, turnResult.state.intent);
    const prompt = this.orchestrationEngine.buildCurrentPrompt();
    this.triggerOrchestrationResponse(prompt.instructions, turnResult.simplifyLanguage, { continuationType: prompt.continuationType });
  }
  
  /**
   * Trigger LLM response with orchestration-generated instructions
   */
  private triggerOrchestrationResponse(instructions: string, simplify: boolean, responseOptions?: { tool_choice?: string; continuationType?: 'brief' | 'present' | 'silent' }): void {
    if (!this.voiceProvider) return;

    // Log the step and first 200 chars of instructions for debugging
    const instructionPreview = instructions.substring(0, 200).replace(/\n/g, ' ');
    const currentStep = this.orchestrationEngine?.getCurrentStep();

    // ⏱️ Per-turn timing summary
    this.turnTimingMs.responseTrigger = Date.now();
    const transcriptArrival = this.turnTimingMs.deepgramFlush || this.turnTimingMs.openaiTranscript;
    logger.info('triggerOrchestrationResponse', '⏱️ [TIMING] Turn summary', {
      sessionId: this.sessionId,
      provider: this.turnTimingMs.deepgramFlush ? 'deepgram' : 'openai',
      transcriptArrival,
      orchProcessing_ms: (this.turnTimingMs.orchEnd || 0) - (this.turnTimingMs.orchStart || 0),
      transcriptToResponse_ms: transcriptArrival
        ? this.turnTimingMs.responseTrigger - transcriptArrival : 0,
      currentStep
    });

    logger.info('triggerOrchestrationResponse', '🤖 Triggering orchestration response', {
      sessionId: this.sessionId,
      instructionLength: instructions.length,
      simplify,
      currentStep,
      toolChoice: responseOptions?.tool_choice,
      instructionPreview: instructionPreview + (instructions.length > 200 ? '...' : '')
    });

    // Trigger response with the orchestration instructions
    if (typeof (this.voiceProvider as any).createResponse === 'function') {
      const options: any = { instructions };
      if (responseOptions?.tool_choice) {
        options.tool_choice = responseOptions.tool_choice;
      }
      // Only apply token limit when ElevenLabs is active (text-only mode).
      // In audio mode, 200 audio tokens ≈ 4s of speech — too short for data readbacks.
      // Prompt instructions ("Keep it to 2 sentences") enforce brevity instead.
      const isTextOnlyMode = this.elevenLabsTTS?.isConnected() ?? false;
      if (responseOptions?.continuationType === 'brief' && isTextOnlyMode) {
        options.max_output_tokens = 200;
      }
      (this.voiceProvider as any).createResponse(options, 'triggerOrchestrationResponse');
    }
  }

  /**
   * Send FORCED emergency response when urgency is HIGH
   * This bypasses the normal prompt entirely to ensure the emergency message is delivered
   * CRITICAL: The LLM receives ONLY the emergency instruction, not buried in 10K prompt
   */
  private sendForcedEmergencyResponse(): void {
    // ONLY emergency instruction - no job booking prompt to confuse the LLM
    const tradeName = this.tradeContext?.resolvedTrade?.name?.toLowerCase() || 'service';
    const emergencyOnlyInstruction = `
CRITICAL SAFETY RESPONSE REQUIRED - FOLLOW EXACTLY:

The customer has mentioned a potential emergency. You MUST respond with EXACTLY this:

"I want to make sure you're safe. If there is any immediate danger, please hang up and call 911 right away — they can help you faster than I can. If you're safe and would like to continue scheduling a ${tradeName} visit, I'm here. What would you like to do?"

RULES:
- Say ONLY the message above
- Do NOT ask for name or any scheduling information
- Do NOT proceed with job booking until customer confirms they are safe
- Wait for their response before taking any action
- If they say they need emergency help again, repeat the 911 guidance
- Speak slowly and calmly

This is a safety priority. Do not deviate from this instruction.
`;

    logger.warn('sendForcedEmergencyResponse', '🚨 FORCING emergency response - bypassing normal flow', {
      sessionId: this.sessionId,
      instructionLength: emergencyOnlyInstruction.length
    });

    if (typeof (this.voiceProvider as any).createResponse === 'function') {
      (this.voiceProvider as any).createResponse({
        instructions: emergencyOnlyInstruction,
        max_output_tokens: 300
      }, 'sendForcedEmergencyResponse');
    }
  }

  /**
   * Send emergency safety response when end_call is blocked during high-urgency
   * CRITICAL: This protects customers who mention fire, sparking, etc.
   */
  private sendEmergencySafetyResponse(): void {
    const emergencyInstructions = `
CRITICAL SAFETY OVERRIDE - DO NOT END THIS CALL

The customer mentioned a potential emergency. You MUST:
1. Say exactly: "I want to make sure you're safe. If there is any immediate danger, please hang up and call 911 immediately. They can help you faster than I can."
2. Then ask: "If you're safe and would like to continue scheduling a service, I'm here to help. What would you like to do?"
3. Wait for their response before taking any action.
4. NEVER call end_call until the customer explicitly confirms they are safe or want to end the call.

Speak slowly and calmly. The customer may be concerned.
`;

    logger.info('sendEmergencySafetyResponse', '🚨 Sending emergency safety response', {
      sessionId: this.sessionId
    });

    // NOTE: Do NOT include fullSystemPrompt here!
    // The system prompt is already set in the session configuration.
    // Including it causes massive token usage and hits rate limits (40k TPM).
    // Emergency instructions alone are sufficient and clearer for the LLM.

    if (typeof (this.voiceProvider as any).createResponse === 'function') {
      (this.voiceProvider as any).createResponse({
        instructions: emergencyInstructions,
        max_output_tokens: 150
      }, 'sendEmergencySafetyResponse');
    }
  }

  /**
   * Send supportive response when end_call is blocked for distressed customer
   * Ensures we don't abandon someone who needs help
   */
  private sendDistressedCustomerResponse(): void {
    const supportInstructions = `
IMPORTANT: The customer seems distressed and may need help. DO NOT end this call yet.

You MUST:
1. Say: "I'm here for you. I want to make sure I understand what you need. How can I help you today?"
2. Listen carefully to their response.
3. If they need a service visit, proceed with scheduling.
4. If they seem to need emergency help, remind them about 911.
5. Only end the call when the customer clearly says goodbye or indicates they're done.

Be warm, calm, and supportive. Speak slowly.
`;

    logger.info('sendDistressedCustomerResponse', '💙 Sending supportive response for distressed customer', {
      sessionId: this.sessionId
    });

    // NOTE: Do NOT include fullSystemPrompt here!
    // The system prompt is already set in the session configuration.
    // Including it causes massive token usage and hits rate limits (40k TPM).
    // Support instructions alone are sufficient and clearer for the LLM.

    if (typeof (this.voiceProvider as any).createResponse === 'function') {
      (this.voiceProvider as any).createResponse({
        instructions: supportInstructions,
        max_output_tokens: 150
      }, 'sendDistressedCustomerResponse');
    }
  }

  // REMOVED: updateVADForState() - Dynamic VAD silence_duration_ms
  // manipulation based on heuristic emotion/confusion detection.
  // TODO: [DEEPGRAM] When Deepgram ASR is integrated, VAD/endpointing
  // configuration will be managed by the Deepgram provider using real
  // ASR signals, not adjusted heuristically from text pattern matching.

  /**
   * Check if AI said a farewell message and start fallback timeout
   * This ensures the call ends even if AI forgets to call end_call
   * 
   * IMPORTANT: Must distinguish between greetings and farewells
   * - Greeting: "Thank you for calling. How may I assist you?" (has question, wants response)
   * - Farewell: "Thank you for calling. Have a great day." (no question, ending call)
   */
  private checkForFarewellAndStartTimeout(transcript: string): void {
    const text = transcript.toLowerCase();
    
    // If the message asks a question or invites response, it's NOT a farewell
    const isAskingQuestion = text.includes('?') || 
      text.includes('how may i') || 
      text.includes('how can i') ||
      text.includes('what can i') ||
      text.includes('is there anything else') ||
      text.includes('anything else i can');
    
    if (isAskingQuestion) {
      // This is likely a greeting or mid-conversation - not a farewell
      return;
    }
    
    // Farewell-specific phrases that indicate call is ending
    // These are more specific and unlikely to appear in greetings
    const farewellPhrases = [
      'have a great day',
      'have a wonderful day', 
      'have a good day',
      'have a nice day',
      'take care',
      'goodbye',
      'bye bye',
      'bye for now'
    ];
    
    const isFarewell = farewellPhrases.some(phrase => text.includes(phrase));
    
    if (isFarewell) {
      logger.info('checkForFarewellAndStartTimeout', '👋 Farewell detected - starting fallback timeout', {
        sessionId: this.sessionId,
        timeoutMs: this.farewellTimeoutMs,
        transcript: transcript.substring(0, 100)
      });
      
      // Clear any existing timeout
      this.clearFarewellTimeout();
      
      // Start new timeout - if end_call not called within X seconds, auto-end
      this.farewellTimeoutId = setTimeout(() => {
        if (!this.isCleanedUp) {
          logger.info('checkForFarewellAndStartTimeout', '⏰ Farewell timeout reached - auto-ending call', {
            sessionId: this.sessionId
          });
          this.endSession(this.pendingEndReason);
        }
      }, this.farewellTimeoutMs);
    }
  }

  /**
   * Clear the farewell timeout
   * Called when: user speaks (might have follow-up), end_call is triggered, or call ends
   */
  private clearFarewellTimeout(): void {
    if (this.farewellTimeoutId) {
      clearTimeout(this.farewellTimeoutId);
      this.farewellTimeoutId = null;
    }
  }

  /**
   * Start listening timeout — re-prompt user if no speech detected after AI finishes speaking.
   * Only active at interactive steps that expect a user response (e.g., offer_additional_help).
   * Prevents "dead air" when Deepgram fails to detect speech (echo cancellation, mic issues).
   */
  private startListeningTimeout(): void {
    this.clearListeningTimeout();

    const currentStep = this.orchestrationEngine?.getCurrentStep();
    // Only activate at steps where the AI just asked a question and is waiting for user input
    const interactiveSteps = [
      'offer_additional_help', 'service_type', 'problem_description',
      'full_name', 'first_name', 'last_name', 'phone', 'service_address',
      'preferred_time', 'clarify_intent', 'trade_selection'
    ];

    if (!currentStep || !interactiveSteps.includes(currentStep)) {
      return;
    }

    this.listeningTimeoutId = setTimeout(() => {
      this.handleListeningTimeout();
    }, this.listeningTimeoutMs);

    logger.info('startListeningTimeout', '⏱️ Listening timeout started', {
      sessionId: this.sessionId,
      step: currentStep,
      timeoutMs: this.listeningTimeoutMs
    });
  }

  /**
   * Handle listening timeout — no user speech detected, re-prompt gently.
   */
  private handleListeningTimeout(): void {
    if (this.isCleanedUp || !this.voiceProvider?.isConnected()) return;

    const currentStep = this.orchestrationEngine?.getCurrentStep();

    logger.warn('handleListeningTimeout', '🔇 No user speech detected — re-prompting', {
      sessionId: this.sessionId,
      step: currentStep,
      isDeepgramConnected: this.speechControl?.isDeepgramConnected()
    });

    // Send a gentle re-prompt via OpenAI
    if (typeof (this.voiceProvider as any).createResponse === 'function') {
      (this.voiceProvider as any).createResponse({
        instructions: 'The customer has been silent for a while. Gently check if they are still there. Say something brief like: "Are you still there?" or "Hello, are you still on the line?" Keep it to one short sentence.'
      }, 'listening_timeout_reprompt');
    }
  }

  private clearListeningTimeout(): void {
    if (this.listeningTimeoutId) {
      clearTimeout(this.listeningTimeoutId);
      this.listeningTimeoutId = null;
    }
  }

  /**
   * Handle stuck state recovery
   * Called by ResponseWatchdog when AI hasn't responded within threshold
   * Forces a response to prevent the conversation from hanging
   */
  private handleStuckRecovery(): void {
    // CHECK RECOVERY MUTEX - prevent double recovery from concurrent mechanisms
    const now = Date.now();
    const timeSinceLastRecovery = now - this.lastRecoveryTime;

    if (this.isRecoveryInProgress || timeSinceLastRecovery < CallSession.RECOVERY_COOLDOWN_MS) {
      logger.info('handleStuckRecovery', '⏭️ Recovery skipped - already in progress or cooldown', {
        sessionId: this.sessionId,
        isRecoveryInProgress: this.isRecoveryInProgress,
        timeSinceLastRecovery,
        cooldownMs: CallSession.RECOVERY_COOLDOWN_MS
      });
      return;
    }

    // Set recovery mutex
    this.isRecoveryInProgress = true;
    this.lastRecoveryTime = now;

    logger.warn('handleStuckRecovery', '🔧 Forcing AI response after stuck detection', {
      sessionId: this.sessionId,
      watchdogStats: this.responseWatchdog?.getStats()
    });

    // IMPORTANT: Clear ALL watchdog state properly
    this.responseWatchdog?.onAIResponseComplete();

    // Only try to cancel if there's an active response in progress
    // Attempting to cancel when no response is active causes "no active response found" errors
    const isResponseActive = this.voiceProvider?.isResponseInProgress?.() ?? false;

    if (isResponseActive && this.voiceProvider) {
      logger.info('handleStuckRecovery', '🛑 Cancelling active response before recovery');
      this.voiceProvider.cancelResponse();
    } else {
      logger.info('handleStuckRecovery', 'ℹ️ No active response to cancel - proceeding with recovery');
    }

    // Small delay to ensure any cancel is processed before new response
    setTimeout(() => {
      // Use orchestration engine's current prompt (single source of truth)
      if (this.orchestrationEngine && this.voiceProvider?.isConnected()) {
        const prompt = this.orchestrationEngine.buildCurrentPrompt();

        // Natural recovery — give the LLM a phrase to break the silence
        const recoveryInstructions = `
⚠️ SPEAK NOW — your previous response was silent.
Say "Sorry about that" or "Let me continue" then ask the question below.

${prompt.instructions}
`;

        if (typeof (this.voiceProvider as any).createResponse === 'function') {
          (this.voiceProvider as any).createResponse({ instructions: recoveryInstructions, max_output_tokens: 150 }, 'watchdogRecovery');
        }
      } else if (this.voiceProvider?.isConnected() && typeof (this.voiceProvider as any).createResponse === 'function') {
        // Fallback: even without orchestration, provide guardrail instructions
        // to prevent LLM from improvising off-script
        const agentName = this.tradeContext?.agentName || 'Alex';
      const fallbackInstructions = `You are ${agentName}, a service coordinator. Ask the customer: "I'm sorry, could you please tell me what I can help you with today?" Then STOP and WAIT for their response. Do NOT diagnose issues or estimate pricing.`;
        (this.voiceProvider as any).createResponse({ instructions: fallbackInstructions, max_output_tokens: 150 }, 'watchdogRecovery_fallback');
      }

      // Clear recovery flag after response is created (backup - also cleared on audio received)
      setTimeout(() => {
        this.isRecoveryInProgress = false;
      }, 2000);
    }, 100); // 100ms delay for any cancel to process
  }

  /**
   * Force-reset all speaking states. Called when the watchdog timer fires,
   * meaning the el-response-* mark never came back from the browser.
   * Identical resets as handleBrowserMark el-response-* branch.
   */
  private forceResetElevenLabsSpeakingState(): void {
    if (!this.isElevenLabsSpeaking) return; // Already reset

    logger.warn('forceResetElevenLabsSpeakingState', 'Speaking watchdog timeout — mark never returned, force resetting', {
      sessionId: this.sessionId
    });

    this.isElevenLabsSpeaking = false;
    this.transcriptProcessedForCurrentTurn = false;
    this.turnTimingMs = {};
    this.lastAgentStoppedSpeakingAt = Date.now();
    this.speechControl?.setAgentSpeaking(false);
    if (this.conversationRecorder) {
      this.conversationRecorder.setAISpeaking(false);
    }
    // Start listening timeout — re-prompt if user stays silent after force-reset
    this.startListeningTimeout();
  }

  private clearElevenLabsSpeakingTimeout(): void {
    if (this.elevenLabsSpeakingTimeoutId) {
      clearTimeout(this.elevenLabsSpeakingTimeoutId);
      this.elevenLabsSpeakingTimeoutId = null;
    }
  }

  /**
   * Build deterministic greeting text from entity/agent configuration.
   * Used for pre-cached greeting audio synthesis.
   */
  private buildGreetingText(): string {
    const timezone = this.callerTimezone || this.entity?.timezone as string | undefined;
    const timeGreeting = getTimeGreeting(timezone);
    const agentName = this.tradeContext?.agentName || 'Alex';
    const companyName = this.tradeContext?.companyName;
    const companyPart = companyName ? ` ${companyName}` : '';
    return `${timeGreeting}, thanks for calling${companyPart}! This is ${agentName}. How can I help you today?`;
  }

  /**
   * Send pre-cached PCM audio to browser in chunks.
   * Mimics the ElevenLabs WebSocket audio delivery pattern.
   * Sets speaking state and schedules reset based on audio duration.
   */
  private sendCachedAudioToBrowser(audio: ArrayBuffer): void {
    const CHUNK_SIZE = 4800; // ~100ms of audio at 24kHz 16-bit PCM
    const uint8 = new Uint8Array(audio);

    // Set speaking state
    this.isElevenLabsSpeaking = true;
    this.speechControl?.setAgentSpeaking(true);
    if (this.conversationRecorder) {
      this.conversationRecorder.setAISpeaking(true);
    }

    // Send audio in chunks (matches existing ElevenLabs callback pattern)
    for (let offset = 0; offset < uint8.length; offset += CHUNK_SIZE) {
      const end = Math.min(offset + CHUNK_SIZE, uint8.length);
      const chunk = uint8.slice(offset, end);
      // Convert to base64 for browser delivery
      let binary = '';
      for (let i = 0; i < chunk.length; i++) {
        binary += String.fromCharCode(chunk[i]);
      }
      const base64 = btoa(binary);

      this.sendToBrowser({
        type: 'audio.data',
        audio: base64,
        sampleRate: 24000,
        timestamp: Date.now()
      });
    }

    // Send mark for playback completion tracking (handled in handleBrowserMark)
    this.sendToBrowser({ type: 'mark', name: 'el-greeting-cached' });

    // Schedule speaking state reset based on audio duration
    // PCM 24kHz 16-bit mono = 48000 bytes/sec
    const durationMs = (audio.byteLength / 48000) * 1000;
    const greetingTimeoutId = setTimeout(() => {
      // Safety net: reset speaking state if mark doesn't arrive
      if (this.isElevenLabsSpeaking) {
        this.isElevenLabsSpeaking = false;
        this.speechControl?.setAgentSpeaking(false);
        this.lastAgentStoppedSpeakingAt = Date.now();
        if (this.conversationRecorder) {
          this.conversationRecorder.setAISpeaking(false);
        }
        logger.warn('sendCachedAudioToBrowser', 'Speaking state reset via timeout (mark not received)', {
          sessionId: this.sessionId,
          durationMs
        });
      }
    }, durationMs + 1000); // Add 1s buffer for network/playback delay

    // Store timeout ID so barge-in can cancel it
    this.elevenLabsSpeakingTimeoutId = greetingTimeoutId;

    logger.info('sendCachedAudioToBrowser', 'Pre-cached audio sent to browser', {
      sessionId: this.sessionId,
      audioBytes: audio.byteLength,
      estimatedDurationMs: Math.round(durationMs),
      chunks: Math.ceil(uint8.length / CHUNK_SIZE)
    });
  }

  /**
   * Select a filler audio phrase based on the current orchestration step.
   * Returns null if filler should not play (wrong step, cache empty, etc.).
   */
  private selectFillerAudio(): { audio: ArrayBuffer; text: string } | null {
    if (this.fillerAudioCache.size === 0) return null;

    const currentStep = this.orchestrationEngine?.getCurrentStep();

    // Skip filler for steps where it doesn't make sense
    if (!currentStep || currentStep === 'greeting' || currentStep === 'end_call' || currentStep === 'escalate') {
      return null;
    }

    // Choose category based on current step
    const category = currentStep === 'final_confirmation' ? 'action' : 'brief';
    const phrases = FILLER_PHRASES[category];

    // Select random phrase, avoiding the last one used
    let candidates = phrases.filter(p => p !== this.lastFillerUsed);
    if (candidates.length === 0) candidates = [...phrases];
    const selectedText = candidates[Math.floor(Math.random() * candidates.length)];

    const audio = this.fillerAudioCache.get(selectedText);
    if (!audio) return null;

    this.lastFillerUsed = selectedText;
    return { audio, text: selectedText };
  }

  /**
   * Play pre-cached filler audio immediately to the browser.
   * Sets isFillerPlaying flag so real response audio is buffered until filler completes.
   */
  private playFillerAudio(audio: ArrayBuffer): void {
    this.isFillerPlaying = true;
    this.fillerAudioBuffer = [];

    const CHUNK_SIZE = 4800; // ~100ms of audio at 24kHz 16-bit PCM
    const uint8 = new Uint8Array(audio);

    // Set speaking state for barge-in detection
    this.speechControl?.setAgentSpeaking(true);

    // Set recording speaking state for filler audio
    if (this.conversationRecorder) {
      this.conversationRecorder.setAISpeaking(true);
    }

    for (let offset = 0; offset < uint8.length; offset += CHUNK_SIZE) {
      const end = Math.min(offset + CHUNK_SIZE, uint8.length);
      const chunk = uint8.slice(offset, end);
      let binary = '';
      for (let i = 0; i < chunk.length; i++) {
        binary += String.fromCharCode(chunk[i]);
      }
      const base64Chunk = btoa(binary);
      this.sendToBrowser({
        type: 'audio.data',
        audio: base64Chunk,
        sampleRate: 24000,
        timestamp: Date.now()
      });

      // Record filler audio for call recordings
      if (this.conversationRecorder) {
        this.conversationRecorder.addAIAudio(base64Chunk);
      }
    }

    // Send filler mark for playback completion tracking
    this.fillerMarkCounter++;
    const markName = `el-filler-${this.fillerMarkCounter}`;
    this.sendToBrowser({ type: 'mark', name: markName });

    // Safety timeout: if mark doesn't return within expected duration + buffer
    const durationMs = (audio.byteLength / 48000) * 1000;
    setTimeout(() => {
      if (this.isFillerPlaying) {
        this.onFillerComplete('timeout');
      }
    }, durationMs + 2000);

    logger.info('playFillerAudio', 'Filler audio sent to browser', {
      sessionId: this.sessionId,
      mark: markName,
      audioBytes: audio.byteLength,
      estimatedDurationMs: Math.round(durationMs)
    });
  }

  /**
   * Handle filler playback completion from any source.
   * Flushes buffered real response audio to browser.
   */
  private onFillerComplete(source: 'mark' | 'timeout' | 'barge_in'): void {
    if (!this.isFillerPlaying) return; // Already completed
    this.isFillerPlaying = false;

    logger.info('onFillerComplete', 'Filler playback complete', {
      sessionId: this.sessionId,
      source,
      bufferedChunks: this.fillerAudioBuffer.length,
      hasDeferredMark: !!this.deferredResponseMark
    });

    // Flush buffered real response audio to browser
    if (this.fillerAudioBuffer.length > 0 && source !== 'barge_in') {
      for (const audioBase64 of this.fillerAudioBuffer) {
        this.sendToBrowser({
          type: 'audio.data',
          audio: audioBase64,
          sampleRate: 24000,
          timestamp: Date.now()
        });
      }
    }
    this.fillerAudioBuffer = [];

    // Send deferred response mark AFTER flushing buffered audio.
    // This ensures the browser receives: filler → filler mark → real audio → response mark.
    // Without this, response mark arrives before real audio → premature turn reset.
    if (this.deferredResponseMark && source !== 'barge_in') {
      // Re-validate as expected mark so handleBrowserMark accepts it when browser sends it back
      this.currentResponseMarkName = this.deferredResponseMark;
      this.sendToBrowser({ type: 'mark', name: this.deferredResponseMark });
      logger.info('onFillerComplete', 'Sent deferred response mark', {
        sessionId: this.sessionId,
        mark: this.deferredResponseMark
      });
    }
    this.deferredResponseMark = null;

    // If barge-in happened, reset speaking state (no real audio to play)
    if (source === 'barge_in') {
      this.speechControl?.setAgentSpeaking(false);
    }
  }

  /**
   * Handle browser mark confirmation
   */
  handleBrowserMark(markName: string) {
    // Handle ElevenLabs marks (el-response-*, el-farewell-*)
    if (markName && markName.startsWith('el-')) {
      if (markName.startsWith('el-farewell-')) {
        // Guard: ignore stale farewell marks from interrupted responses
        if (markName !== this.currentResponseMarkName) {
          logger.warn('handleBrowserMark', 'Ignoring stale farewell mark', {
            sessionId: this.sessionId,
            receivedMark: markName,
            expectedMark: this.currentResponseMarkName
          });
          return;
        }
        this.currentResponseMarkName = null;
        // Farewell playback complete — end call
        this.clearElevenLabsSpeakingTimeout();
        this.clearFarewellTimeout();
        if (this.isEndCallRequested && !this.isCleanedUp) {
          this.endSession(this.pendingEndReason);
        }
      } else if (markName === 'el-greeting-cached') {
        // Pre-cached greeting playback complete — reset speaking state
        this.clearElevenLabsSpeakingTimeout();
        this.isElevenLabsSpeaking = false;
        this.lastAgentStoppedSpeakingAt = Date.now();
        this.speechControl?.setAgentSpeaking(false);
        if (this.conversationRecorder) {
          this.conversationRecorder.setAISpeaking(false);
        }
        logger.info('handleBrowserMark', 'Pre-cached greeting playback complete', {
          sessionId: this.sessionId
        });
      } else if (markName.startsWith('el-filler-')) {
        // Filler playback complete — release buffered real response audio
        this.onFillerComplete('mark');
      } else if (markName.startsWith('el-response-')) {
        // Guard: ignore stale response marks from interrupted responses
        if (markName !== this.currentResponseMarkName && markName !== this.deferredResponseMark) {
          logger.warn('handleBrowserMark', 'Ignoring stale response mark', {
            sessionId: this.sessionId,
            receivedMark: markName,
            expectedMark: this.currentResponseMarkName,
            deferredMark: this.deferredResponseMark
          });
          return;
        }
        this.currentResponseMarkName = null;
        // Response playback complete — reset speaking state
        this.clearElevenLabsSpeakingTimeout();
        this.isElevenLabsSpeaking = false;
        this.transcriptProcessedForCurrentTurn = false;
        this.turnTimingMs = {};
        this.lastAgentStoppedSpeakingAt = Date.now();
        this.speechControl?.setAgentSpeaking(false);
        if (this.conversationRecorder) {
          this.conversationRecorder.setAISpeaking(false);
        }
        // Reset filler state for next turn (defense-in-depth)
        this.isFillerPlaying = false;
        this.fillerAudioBuffer = [];
        this.deferredResponseMark = null;
        // Start listening timeout — re-prompt if user stays silent
        this.startListeningTimeout();
      }
      return; // Don't pass ElevenLabs marks to OpenAI provider
    }

    // Voice provider handles OpenAI marks internally
    if (this.voiceProvider && 'handleMark' in this.voiceProvider) {
      (this.voiceProvider as any).handleMark(markName);
    }
  }

  /**
   * Handle session end request from browser
   */
  async handleSessionEnd(message) {
    logger.info('handleSessionEnd', 'Session ending', {
      sessionId: this.sessionId as string,
      reason: message.reason || 'customer_hangup'
    });
    await this.endSession('customer_hangup');
  }

  /**
   * Handle browser WebSocket close
   */
  async handleBrowserClose() {
    logger.info('handleBrowserClose', 'Browser disconnected', { 
      sessionId: this.sessionId,
      wasConnected: this.isConnected,
      wasCleanedUp: this.isCleanedUp
    });

    // Update health immediately
    if (this.sessionState) {
      this.sessionState.updateHealth({ browserConnected: false });
    }

    if (this.isConnected && !this.isCleanedUp) {
      await this.endSession('browser_disconnect');
    }
  }

  /**
   * Create call history record
   */
  async createCallRecord() {
    if (!this.callHistoryRepository || !this.entityId) return;

    try {
      await this.callHistoryRepository.createCallRecord({
        entity_id: this.entityId,
        organization_id: this.organizationId,
        call_sid: this.sessionId as string,
        stream_sid: this.sessionId as string,
        phone_from: 'web',
        phone_to: 'web',
        call_start: this.callStartTime!.toISOString(),
        call_status: 'in-progress',
        call_type: 'web'
      });
      logger.success('createCallRecord', 'Call record created', { sessionId: this.sessionId });
    } catch (error) {
      logger.error('createCallRecord', error, { sessionId: this.sessionId });
    }
  }

  /**
   * End session and cleanup
   * CRITICAL: Ensures captured_data is persisted even during errors
   */
  async endSession(reason: string) {
    // Clear farewell and listening timeouts if active
    this.clearFarewellTimeout();
    this.clearListeningTimeout();

    if (this.isCleanedUp) {
      logger.warn('endSession', 'Session already cleaned up, skipping', {
        sessionId: this.sessionId,
        reason
      });
      return;
    }
    this.isCleanedUp = true;

    // Cancel DO alarm — session ending normally
    try { await this.state.storage.deleteAlarm(); } catch (_) { /* ignore */ }

    logger.info('endSession', 'Ending session', {
      sessionId: this.sessionId as string,
      reason,
      sessionState: this.sessionState?.getState()
    });

    // Transition to ending state
    const endEvent = reason === 'customer_hangup'
      ? SessionEvent.USER_HANGUP
      : reason === 'completed' || reason === 'transferred'
        ? SessionEvent.AI_END_CALL
        : reason === 'browser_disconnect'
          ? SessionEvent.BROWSER_DISCONNECT
          : SessionEvent.ERROR;

    if (this.sessionState) {
      await this.sessionState.transition(endEvent);
      this.sessionState.updateHealth({ 
        browserConnected: false, 
        openaiConnected: false 
      });
    }

    // CRITICAL: Extract data BEFORE any cleanup that might fail
    // Use orchestration engine as single source of truth
    const orchestrationState = this.orchestrationEngine?.getState() || null;
    const orchestrationData = orchestrationState?.collectedData || {};
    const capturedData = this.formatOrchestrationData(orchestrationData);
    const tokenUsage = this.voiceProvider?.getTokenUsage() || null;
    const deepgramAudioSeconds = this.speechControl?.getAudioDurationSeconds() || 0;
    const elevenLabsChars = this.elevenLabsTTS?.getCharactersSent() || 0;

    // Gather performance metrics BEFORE closing providers
    this.callPerformanceMetrics.watchdogRecoveryCount = this.responseWatchdog?.getRecoveryCount() || 0;
    this.callPerformanceMetrics.elevenLabsReconnectCount = this.elevenLabsTTS?.getReconnectAttempts() || 0;

    // Log what we captured for debugging
    logger.info('endSession', '📊 Captured data extracted', {
      sessionId: this.sessionId,
      capturedDataKeys: Object.keys(capturedData),
      capturedDataValues: capturedData,
      hasTokenUsage: !!tokenUsage,
      bookedJobs: this.bookedJobs
    });
    
    // Log final token usage prominently
    if (tokenUsage) {
      const cost = calculateRealtimeCost(tokenUsage);
      logger.success('endSession', '💰 FINAL TOKEN USAGE', {
        sessionId: this.sessionId,
        inputTokens: tokenUsage.inputTokens,
        outputTokens: tokenUsage.outputTokens,
        totalTokens: tokenUsage.totalTokens,
        estimatedCost: `$${cost.total_cost.toFixed(4)}`,
        inputDetails: tokenUsage.inputTokenDetails ? {
          text: tokenUsage.inputTokenDetails.textTokens,
          audio: tokenUsage.inputTokenDetails.audioTokens,
          cached: tokenUsage.inputTokenDetails.cachedTokens
        } : null,
        outputDetails: tokenUsage.outputTokenDetails ? {
          text: tokenUsage.outputTokenDetails.textTokens,
          audio: tokenUsage.outputTokenDetails.audioTokens
        } : null
      });
    } else {
      logger.warn('endSession', '⚠️ No token usage data available', {
        sessionId: this.sessionId
      });
    }

    // Create checkpoint immediately to ensure we don't lose data
    if (this.sessionState) {
      this.sessionState.createCheckpoint(
        capturedData,
        tokenUsage,
        this.bookedJobs,
        { endReason: reason }
      );
    }

    // Capture voice provider before cleanup nullifies references
    const actualVoiceProvider = this.elevenLabsTTS ? 'elevenlabs' : 'openai';

    try {

      // Send session ended to browser (but DON'T close WebSocket yet —
      // keep it open so the DO stays alive during DB update and cleanup)
      this.sendToBrowser({
        type: 'session.ended',
        reason: reason
      });

      // Close speech control engine (Deepgram ASR)
      try {
        if (this.speechControl) {
          this.speechControl.close();
          this.speechControl = null;
        }
      } catch (e) { logger.warn('endSession', 'speechControl.close() failed', { error: (e as Error).message }); }

      // Close ElevenLabs TTS client
      try {
        this.clearElevenLabsSpeakingTimeout();
        if (this.elevenLabsTTS) {
          this.elevenLabsTTS.close();
          this.elevenLabsTTS = null;
        }
        this.isElevenLabsSpeaking = false;
      } catch (e) { logger.warn('endSession', 'elevenLabsTTS.close() failed', { error: (e as Error).message }); }

      // Close voice provider
      try {
        if (this.voiceProvider) {
          this.voiceProvider.close();
          this.voiceProvider = null;
        }
      } catch (e) { logger.warn('endSession', 'voiceProvider.close() failed', { error: (e as Error).message }); }

      // Process post-call data (recording, transcript, summary) — soft-fail with defaults
      let postCallData: any = { audioFiles: null, transcript: null, transcriptCost: 0, summary: null, summaryCost: 0 };
      try {
        postCallData = await this.processPostCallData(tokenUsage);
      } catch (postCallError) {
        logger.error('endSession', postCallError as Error, {
          message: 'processPostCallData failed (non-fatal, continuing with defaults)',
          sessionId: this.sessionId
        });
      }

      // Flush call event log to R2 (full) and prepare trimmed version for DB
      let callEventsForDB: string | null = null;
      if (this.callEventLogger) {
        try {
          // Save full event log to R2 (best-effort, non-fatal)
          if (this.env.R2_BUCKET) {
            const fullLog = this.callEventLogger.getFullLog();
            const r2Key = `calls/${this.sessionId}/call-events.json`;
            await this.env.R2_BUCKET.put(r2Key, JSON.stringify(fullLog), {
              httpMetadata: { contentType: 'application/json' },
              customMetadata: {
                sessionId: this.sessionId as string,
                type: 'call-events',
                eventCount: String(fullLog.totalEvents)
              }
            });
            logger.info('endSession', 'Call events saved to R2', {
              sessionId: this.sessionId,
              r2Key,
              eventCount: fullLog.totalEvents
            });
          }
          // Get trimmed version for DB column
          callEventsForDB = this.callEventLogger.getTrimmedLog();
        } catch (eventLogError) {
          logger.error('endSession', eventLogError as Error, {
            message: 'Failed to flush call event log (non-fatal)',
            sessionId: this.sessionId
          });
          // Still try to get trimmed log for DB even if R2 failed
          try { callEventsForDB = this.callEventLogger.getTrimmedLog(); } catch (_) { /* ignore */ }
        }
      }

      // CRITICAL: Update call history with all captured data — soft-fail with inline fallback
      try {
        await this.updateCallEnd(reason, capturedData, tokenUsage, postCallData, callEventsForDB, orchestrationState, deepgramAudioSeconds, elevenLabsChars, this.callPerformanceMetrics);
      } catch (updateError) {
        logger.error('endSession', updateError as Error, {
          message: 'updateCallEnd failed, attempting fallback save',
          sessionId: this.sessionId,
          capturedDataKeys: Object.keys(capturedData)
        });

        // Inline fallback — minimal save to prevent stuck record
        try {
          if (this.callHistoryRepository) {
            await this.callHistoryRepository.updateCallEnd(this.sessionId as string, {
              call_end: new Date().toISOString(),
              call_status: 'failed',
              captured_data: {
                ...capturedData,
                _metadata: {
                  fallbackSave: true,
                  originalError: (updateError as Error).message,
                  bookedJobs: this.bookedJobs
                }
              },
              call_events: callEventsForDB,
              call_intent: orchestrationState?.intent || null,
              service_type: orchestrationState?.collectedData?.service_type || null,
              call_outcome: 'failed',
              end_call_reason: reason,
              last_step_reached: orchestrationState?.step || null,
              flow_complete: 0,
              error_count: this.errorTracker?.getMetrics()?.totalErrors || 0,
              voice_provider: actualVoiceProvider,
            });
            logger.success('endSession', 'Fallback save successful', { sessionId: this.sessionId });
          }
        } catch (fallbackError) {
          logger.error('endSession', fallbackError as Error, {
            message: 'Fallback save also failed - DATA MAY BE LOST',
            sessionId: this.sessionId,
            capturedData
          });
        }
      }

      // NOW close browser WebSocket — after DB update is complete
      if (this.browserWs) {
        try { this.browserWs.close(); } catch (_e) { /* ignore */ }
        this.browserWs = null;
      }

      // Log session summary
      if (this.sessionState) {
        const summary = this.sessionState.getSummary();
        logger.info('endSession', '📋 Session summary', summary);
      }

      // Log error metrics and flush to conversation_errors table
      if (this.errorTracker) {
        const errorMetrics = this.errorTracker.getMetrics();
        if (errorMetrics.totalErrors > 0) {
          logger.warn('endSession', '⚠️ Session had errors', {
            sessionId: this.sessionId,
            totalErrors: errorMetrics.totalErrors,
            criticalErrors: errorMetrics.criticalErrors.length,
            bySeverity: errorMetrics.bySeverity
          });

          // Flush individual errors to conversation_errors table for dashboard analytics
          try {
            const callRecord = await this.callHistoryRepository?.getByCallSid(this.sessionId as string);
            const callHistoryId = callRecord?.id || null;

            const errorsRepo = new ConversationErrorsRepository(this.env.DB);
            const orgId = this.organizationId ? parseInt(this.organizationId, 10) : 0;
            const entId = this.entityId ? parseInt(this.entityId, 10) : null;
            await errorsRepo.batchInsert(
              this.errorTracker.getErrors(),
              callHistoryId,
              orgId,
              entId,
              this.sessionId as string
            );
            logger.info('endSession', 'Flushed errors to conversation_errors table', {
              sessionId: this.sessionId,
              errorCount: errorMetrics.totalErrors
            });
          } catch (flushError) {
            // Non-fatal — errors already in call_events JSON as backup
            logger.warn('endSession', 'Failed to flush errors to conversation_errors', {
              sessionId: this.sessionId,
              error: (flushError as Error).message
            });
          }
        }
      }

      // Backfill call_history_id on any jobs booked during this session
      if (this.bookedJobs.length > 0) {
        try {
          const callRecord = await this.callHistoryRepository?.getByCallSid(this.sessionId as string);
          if (callRecord?.id) {
            await this.env.DB.prepare(
              'UPDATE jobs SET call_history_id = ? WHERE session_id = ? AND call_history_id IS NULL'
            ).bind(callRecord.id, this.sessionId).run();
            logger.info('endSession', 'Backfilled call_history_id on booked jobs', {
              sessionId: this.sessionId,
              callHistoryId: callRecord.id,
              jobCount: this.bookedJobs.length
            });
          }
        } catch (backfillError) {
          // Non-fatal — call_history_id can be linked later
          logger.warn('endSession', 'Failed to backfill call_history_id on jobs', {
            sessionId: this.sessionId,
            error: (backfillError as Error).message
          });
        }
      }

      logger.success('endSession', '✅ Session ended successfully', {
        sessionId: this.sessionId,
        reason,
        capturedFields: Object.keys(capturedData).length
      });

    } catch (error) {
      logger.error('endSession', error, {
        sessionId: this.sessionId,
        reason,
        capturedDataKeys: Object.keys(capturedData)
      });

      // Track error (non-fatal — must not block fallback save)
      try {
        if (this.errorTracker) {
          await this.errorTracker.trackSessionError('end', error as Error, {
            reason,
            capturedDataKeys: Object.keys(capturedData)
          });
        }
      } catch (trackErr) {
        logger.warn('endSession', 'Error tracking failed (non-fatal)', { error: (trackErr as Error).message });
      }

      // FALLBACK: Always try to update call_history status even if other things failed
      // Previously guarded by capturedData.length > 0, but that skipped the update
      // when no data was collected — leaving the record stuck in 'in-progress'.
      try {
        if (this.callHistoryRepository) {
          logger.info('endSession', 'Attempting fallback save', {
            sessionId: this.sessionId,
            capturedDataKeys: Object.keys(capturedData)
          });
          
          await this.callHistoryRepository.updateCallEnd(this.sessionId as string, {
            call_end: new Date().toISOString(),
            call_status: 'failed',
            captured_data: {
              ...capturedData,
              _metadata: {
                fallbackSave: true,
                originalError: (error as Error).message,
                bookedJobs: this.bookedJobs
              }
            },
            call_events: this.callEventLogger?.getTrimmedLog() || null,
            // Analytics columns (best-effort in fallback)
            call_intent: orchestrationState?.intent || null,
            service_type: orchestrationState?.collectedData?.service_type || null,
            call_outcome: 'failed',
            end_call_reason: reason,
            last_step_reached: orchestrationState?.step || null,
            flow_complete: 0,
            error_count: this.errorTracker?.getMetrics()?.totalErrors || 0,
            voice_provider: actualVoiceProvider,
          });

          logger.success('endSession', '✅ Fallback save successful', {
            sessionId: this.sessionId
          });
        }
      } catch (fallbackError) {
        logger.error('endSession', fallbackError, {
          message: 'Fallback save also failed - DATA MAY BE LOST',
          sessionId: this.sessionId,
          capturedData
        });
      }
    } finally {
      // Ensure browser WebSocket is closed (may already be closed by happy path or browser disconnect)
      if (this.browserWs) {
        try { this.browserWs.close(); } catch (_e) { /* ignore */ }
        this.browserWs = null;
      }

      // Complete cleanup
      if (this.sessionState) {
        await this.sessionState.transition(SessionEvent.CLEANUP_COMPLETE);
      }
      this.cleanup();
    }
  }

  /**
   * DO Alarm handler — safety net for sessions that never called endSession.
   * If the alarm fires, it means the session didn't end within 30 minutes.
   * Force cleanup to prevent records stuck in 'in-progress'.
   */
  async alarm() {
    logger.warn('alarm', 'Session timeout alarm fired — forcing cleanup', {
      sessionId: this.sessionId,
      isConnected: this.isConnected,
      isCleanedUp: this.isCleanedUp
    });

    if (!this.isCleanedUp) {
      await this.endSession('timeout');
    }
  }

  /**
   * Process post-call data: recording, transcript, summary
   * Skipped entirely if ENABLE_POST_CALL_PROCESSING is false (default in development)
   */
  async processPostCallData(tokenUsage) {
    const result = {
      audioFiles: null,
      transcript: null,
      transcriptCost: 0,
      summary: null,
      summaryCost: 0
    };

    // Skip all post-call processing if disabled (saves OpenAI tokens in development)
    if (!isPostCallProcessingEnabled(this.env)) {
      logger.info('processPostCallData', 'Post-call processing disabled - skipping recording, transcript, and summary', { 
        sessionId: this.sessionId,
        environment: this.env.ENVIRONMENT 
      });
      return result;
    }

    // 1. Save audio recording
    if (this.conversationRecorder) {
      try {
        logger.info('processPostCallData', 'Saving audio recording', { sessionId: this.sessionId });
        result.audioFiles = await this.conversationRecorder.saveConversation();

        // 2. Generate transcript if we have audio
        if ((result.audioFiles as any)?.combined && this.env.OPENAI_API_KEY && this.env.R2_BUCKET) {
          try {
            logger.info('processPostCallData', 'Generating transcript', { sessionId: this.sessionId });

            const wavBuffer = await this.conversationRecorder.getCombinedWavBuffer();
            if (wavBuffer) {
              const transcriptService = new TranscriptService(this.env.OPENAI_API_KEY, this.env.R2_BUCKET);
              const transcriptResult = await transcriptService.generateAndSave(this.sessionId as string, wavBuffer);

              result.transcript = transcriptResult.key;
              (result as any).transcriptText = transcriptResult.text;
              result.transcriptCost = transcriptResult.cost;

              logger.success('processPostCallData', 'Transcript generated', {
                sessionId: this.sessionId as string,
                cost: result.transcriptCost
              });

              // 3. Generate summary from transcript
              if (transcriptResult.text) {
                try {
                  logger.info('processPostCallData', 'Generating summary', { sessionId: this.sessionId });

                  const summaryService = new SummaryService(this.env.OPENAI_API_KEY, this.env.R2_BUCKET);
                  const summaryResult = await summaryService.generateAndSave(this.sessionId as string, transcriptResult.text);

                  if (summaryResult) {
              result.summary = summaryResult.key;
              (result as any).summaryText = summaryResult.summary;
                    result.summaryCost = summaryResult.cost;

                    logger.success('processPostCallData', 'Summary generated', {
                      sessionId: this.sessionId as string,
                      cost: result.summaryCost
                    });
                  }
                } catch (summaryError) {
                  logger.error('processPostCallData', summaryError, {
                    message: 'Failed to generate summary',
                    sessionId: this.sessionId
                  });
                }
              }
            }
          } catch (transcriptError) {
            logger.error('processPostCallData', transcriptError, {
              message: 'Failed to generate transcript',
              sessionId: this.sessionId
            });
          }
        }
      } catch (recordingError) {
        logger.error('processPostCallData', recordingError, {
          message: 'Failed to save recording',
          sessionId: this.sessionId
        });
      }
    }

    return result;
  }

  /**
   * Derive a granular call outcome from orchestration state.
   * Values: job_booked, abandoned, escalated, failed, completed_no_action
   */
  private deriveCallOutcome(reason: string, orchestrationState: any): string {
    if (!orchestrationState) return 'failed';

    // Successful action outcomes
    if (this.bookedJobs.length > 0 && orchestrationState.intent === 'BOOK_JOB') return 'job_booked';

    // Escalation
    if (orchestrationState.needsEscalation) return 'escalated';

    // Flow completed but no action succeeded
    if (orchestrationState.flowComplete) return 'completed_no_action';

    // System failure
    if (reason === 'connection_error' || reason === 'browser_disconnect') return 'failed';

    // User/AI ended before flow completed
    return 'abandoned';
  }

  /**
   * Update call history when call ends
   * CRITICAL: This must persist captured_data to database
   */
  async updateCallEnd(reason: string, capturedData: Record<string, any>, tokenUsage: any, postCallData: any, callEvents?: string | null, orchestrationState?: any, deepgramAudioSeconds?: number, elevenLabsChars?: number, performanceMetrics?: typeof this.callPerformanceMetrics) {
    // Log early exit conditions
    if (!this.callHistoryRepository) {
      logger.warn('updateCallEnd', '⚠️ No repository - cannot save call end', {
        sessionId: this.sessionId,
        reason,
        capturedDataKeys: Object.keys(capturedData || {})
      });

      if (this.errorTracker) {
        await this.errorTracker.trackDatabaseError('updateCallEnd', 'Repository not initialized', {
          reason,
          hasCapturedData: Object.keys(capturedData || {}).length > 0
        });
      }
      return;
    }

    if (!this.callStartTime) {
      logger.warn('updateCallEnd', '⚠️ No call start time - cannot calculate duration', {
        sessionId: this.sessionId,
        reason
      });
      // Still try to save with duration 0
    }

    try {
      const callEnd = new Date();
      const callDuration = this.callStartTime
        ? Math.floor(((callEnd as any) - (this.callStartTime as any)) / 1000)
        : 0;
      const callStatus = reason === 'completed' || reason === 'customer_hangup' || reason === 'transferred' ? 'completed' : 'failed';

      // Calculate costs
      const realtimeCost = calculateRealtimeCost(tokenUsage);
      const openaiCost = realtimeCost.total_cost;
      const transcriptCost = postCallData?.transcriptCost || 0;
      const summaryCost = postCallData?.summaryCost || 0;
      const deepgramCost = calculateDeepgramCost(deepgramAudioSeconds || 0, this.env.DEEPGRAM_MODEL || 'nova-2').total_cost;
      const elevenLabsCost = calculateElevenLabsCost(elevenLabsChars || 0).total_cost;

      // Derive call outcome from orchestration state
      const callOutcome = this.deriveCallOutcome(reason, orchestrationState);

      // Calculate retry friction
      const retryCountByField = orchestrationState?.retryCountByField || {};
      const totalRetries = Object.values(retryCountByField).reduce((sum: number, n: any) => sum + (n as number), 0) as number;

      // Log captured data before saving
      logger.info('updateCallEnd', '💾 Saving captured data', {
        sessionId: this.sessionId,
        capturedDataKeys: Object.keys(capturedData || {}),
        capturedDataValues: capturedData,
        reason,
        callStatus,
        callOutcome
      });

      // Include error metrics in the update
      const errorMetrics = this.errorTracker?.getMetrics();

      // Compute performance metric aggregates
      const latencies = performanceMetrics?.responseLatencies || [];
      const avgLatency = latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : null;
      const maxLatency = latencies.length > 0
        ? Math.max(...latencies)
        : null;
      const funcDurations = performanceMetrics?.functionCallDurations || [];
      const avgFuncDuration = funcDurations.length > 0
        ? Math.round(funcDurations.reduce((a, b) => a + b, 0) / funcDurations.length)
        : null;
      // Determine voice provider (elevenLabsTTS may be nulled during cleanup, so check env config)
      const voiceProvider = this.elevenLabsTTS || this.env.ELEVENLABS_API_KEY ? 'elevenlabs' : 'openai';
      // Determine max error severity
      const severityOrder: Record<string, number> = { low: 1, medium: 2, high: 3, critical: 4 };
      let maxErrorSeverity: string | null = null;
      if (errorMetrics && errorMetrics.totalErrors > 0) {
        const bySev = errorMetrics.bySeverity;
        if (bySev.critical > 0) maxErrorSeverity = 'critical';
        else if (bySev.high > 0) maxErrorSeverity = 'high';
        else if (bySev.medium > 0) maxErrorSeverity = 'medium';
        else if (bySev.low > 0) maxErrorSeverity = 'low';
      }

      await this.callHistoryRepository.updateCallEnd(this.sessionId as string, {
        call_end: callEnd.toISOString(),
        call_duration: callDuration,
        call_status: callStatus,
        call_audio: postCallData?.audioFiles?.combined || null,
        call_transcript: postCallData?.transcript || null,
        call_summary: postCallData?.summary || null,
        openai_tokens: tokenUsage,
        openai_cost: openaiCost,
        transcript_cost: transcriptCost,
        outcome_cost: summaryCost,
        deepgram_cost: deepgramCost,
        elevenlabs_cost: elevenLabsCost,
        captured_data: {
          ...capturedData,
          _metadata: {
            bookedJobs: this.bookedJobs,
            errorCount: errorMetrics?.totalErrors || 0,
            hasCriticalErrors: (errorMetrics?.criticalErrors?.length ?? 0) > 0
          }
        },
        call_events: callEvents || null,
        // Dashboard analytics columns
        call_intent: orchestrationState?.intent || null,
        service_type: orchestrationState?.collectedData?.service_type || null,
        call_outcome: callOutcome,
        end_call_reason: reason,
        last_step_reached: orchestrationState?.step || null,
        flow_complete: orchestrationState ? (orchestrationState.flowComplete ? 1 : 0) : null,
        turn_count: orchestrationState?.turnCount ?? null,
        needs_escalation: orchestrationState ? (orchestrationState.needsEscalation ? 1 : 0) : null,
        escalation_reason: orchestrationState?.escalationReason || null,
        total_retries: totalRetries > 0 ? totalRetries : null,
        retry_fields: Object.keys(retryCountByField).length > 0
          ? JSON.stringify(retryCountByField)
          : null,
        action_success: orchestrationState?.actionResults
          ? (orchestrationState.actionResults.success ? 1 : 0)
          : null,
        error_count: errorMetrics?.totalErrors || 0,
        // Performance metrics
        avg_response_latency_ms: avgLatency,
        max_response_latency_ms: maxLatency,
        barge_in_count: performanceMetrics?.bargeInCount || 0,
        avg_function_call_ms: avgFuncDuration,
        watchdog_recovery_count: performanceMetrics?.watchdogRecoveryCount || 0,
        elevenlabs_reconnect_count: performanceMetrics?.elevenLabsReconnectCount || 0,
        voice_provider: voiceProvider,
        max_error_severity: maxErrorSeverity,
        total_function_calls: funcDurations.length > 0 ? funcDurations.length : null,
      });

      // Update session state
      if (this.sessionState) {
        await this.sessionState.transition(SessionEvent.DATA_SAVED);
      }

      logger.success('updateCallEnd', '✅ Call history updated with captured data', {
        sessionId: this.sessionId as string,
        duration: callDuration,
        status: callStatus,
        capturedFields: Object.keys(capturedData || {}).length,
        openaiCost,
        transcriptCost,
        summaryCost,
        deepgramCost,
        elevenLabsCost,
        totalCost: openaiCost + transcriptCost + summaryCost + deepgramCost + elevenLabsCost,
        errorCount: errorMetrics?.totalErrors || 0
      });

    } catch (error) {
      logger.error('updateCallEnd', error, { 
        sessionId: this.sessionId,
        capturedDataKeys: Object.keys(capturedData || {}),
        reason
      });

      if (this.errorTracker) {
        await this.errorTracker.trackDatabaseError('updateCallEnd', error as Error, {
          reason,
          capturedDataKeys: Object.keys(capturedData || {})
        });
      }

      // Try to save to checkpoint as fallback
      if (this.sessionState) {
        this.sessionState.createCheckpoint(
          capturedData,
          tokenUsage,
          this.bookedJobs,
          { saveAttemptFailed: true, error: (error as Error).message }
        );
      }
    }
  }

  /**
   * Cleanup resources
   */
  cleanup() {
    logger.info('cleanup', 'Cleaning up session resources', { sessionId: this.sessionId });

    if (this.conversationRecorder) {
      this.conversationRecorder.clear();
      this.conversationRecorder = null;
    }
    if (this.jobService) {
      this.jobService = null;
    }
    if (this.errorTracker) {
      this.errorTracker.clear();
      this.errorTracker = null;
    }
    this.callEventLogger = null;
    // Clean up conversation engines
    if (this.conversationEngine) {
      this.conversationEngine.reset();
      this.conversationEngine = null;
    }
    if (this.errorRecovery) {
      this.errorRecovery.reset();
      this.errorRecovery = null;
    }
    if (this.voiceDelivery) {
      this.voiceDelivery = null;
    }
    if (this.responseWatchdog) {
      this.responseWatchdog.destroy();
      this.responseWatchdog = null;
    }
    // Clean up ElevenLabs TTS client
    if (this.elevenLabsTTS) {
      this.elevenLabsTTS.close();
      this.elevenLabsTTS = null;
    }
    this.isElevenLabsSpeaking = false;
    // Clean up orchestration engine
    if (this.orchestrationEngine) {
      this.orchestrationEngine.reset();
      this.orchestrationEngine = null;
    }
    this.pendingResponseDelayMs = 0;
    this.isEndCallRequested = false;
    
    // Note: Keep sessionState for post-cleanup inspection if needed
    // but clear sensitive data
    if (this.sessionState) {
      // Don't null - keep for logging
    }

    this.bookedJobs = [];
    this.isWarmed = false;
    this.isConnected = false;

    logger.success('cleanup', 'Session cleanup complete', { sessionId: this.sessionId });
  }

  /**
   * Send message to browser
   */
  sendToBrowser(message) {
    if (this.browserWs && this.browserWs.readyState === 1) {
      this.browserWs.send(JSON.stringify(message));
    }
  }

  /**
   * Get session status
   */
  handleStatus() {
    return new Response(JSON.stringify({
      sessionId: this.sessionId as string,
      entityId: this.entityId,
      isWarmed: this.isWarmed,
      isConnected: this.isConnected,
      hasBrowserWs: !!this.browserWs,
      hasVoiceProvider: !!this.voiceProvider,
      providerType: this.voiceProvider?.providerType || null,
      providerConnected: this.voiceProvider?.isConnected() || false
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
