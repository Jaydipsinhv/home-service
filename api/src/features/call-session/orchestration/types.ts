/**
 * Orchestration Layer Types
 *
 * Defines the core state and type definitions for the deterministic
 * orchestration layer. The backend owns all state and flow control.
 *
 * Domain: Home Services (multi-trade job booking)
 */

// ============================================
// Intent Types
// ============================================

/**
 * Supported conversation intents
 * Intent is detected early and locked - not re-evaluated every turn
 */
export type Intent = 'BOOK_JOB' | 'MANAGE_APPOINTMENT' | 'UNKNOWN';

/**
 * Sub-action for MANAGE_APPOINTMENT intent
 */
export type AppointmentAction = 'lookup' | 'reschedule' | 'cancel';

// ============================================
// Step Types
// ============================================

/**
 * Step identifiers for the BOOK_JOB flow
 * These are the atomic units of conversation progress
 */
export type BookJobStep =
  | 'trade_selection'   // Multi-trade orgs: which trade does the customer need?
  | 'service_type'
  | 'problem_description'
  | 'full_name'        // Collects both first_name and last_name in one question
  | 'first_name'
  | 'last_name'
  | 'phone'
  | 'service_address'
  | 'preferred_time'
  | 'slot_selection'
  | 'final_confirmation'
  | 'create_job'
  | 'offer_additional_help';

/**
 * Step identifiers for the MANAGE_APPOINTMENT flow
 */
export type ManageAppointmentStep =
  | 'appointment_lookup'
  | 'appointment_select'
  | 'appointment_action'
  | 'reschedule_time'
  | 'reschedule_slot_selection'
  | 'confirm_reschedule'
  | 'execute_reschedule'
  | 'confirm_cancel'
  | 'execute_cancel'
  | 'appointment_post_action';

export type Step = BookJobStep | ManageAppointmentStep | 'greeting' | 'clarify_intent' | 'end_call' | 'escalate';

// ============================================
// Silent Steps (Action Steps)
// ============================================

/**
 * Steps where the agent should NOT speak while processing.
 * These are action steps that execute backend operations.
 * The agent should stay silent until the action result is received.
 */
export const SILENT_STEPS: Step[] = ['create_job', 'execute_reschedule', 'execute_cancel'];

/**
 * Check if a step is a silent step (action step)
 */
export function isSilentStep(step: Step): boolean {
  return SILENT_STEPS.includes(step);
}

// ============================================
// Slot Selection
// ============================================

/**
 * Selected service slot
 */
export interface SlotSelection {
  slotId: string;
  date: string;      // ISO date string (YYYY-MM-DD)
  time: string;      // Display time (e.g., "10:00 AM")
  displayDate: string; // Human-friendly date (e.g., "Monday, January 15th")
}

/**
 * Available slot from availability lookup
 */
export interface AvailableSlot {
  slotId: string;
  date: string;
  time: string;
  displayDate: string;
  displayTime: string;
}

// ============================================
// Appointment Summary
// ============================================

/**
 * Summary of an existing appointment from DB lookup
 */
export interface AppointmentSummary {
  jobId: string;
  confirmationNumber: string;
  serviceType: string;
  scheduledDate: string;       // YYYY-MM-DD
  scheduledTime: string;       // HH:MM (24h)
  displayDate: string;         // "Monday, March 18th"
  displayTime: string;         // "10:00 AM"
  serviceAddress: string;
  status: string;
}

// ============================================
// Collected Data
// ============================================

/**
 * Data collected during the conversation
 * Fields are validated before being set
 */
export interface CollectedData {
  // Trade selection (multi-trade orgs)
  selected_trade?: string;   // Customer's words describing their trade need

  // Service information
  service_type?: string;
  problem_description?: string;

  // Customer identity
  full_name?: string;  // Virtual field - parsed into first_name and last_name
  first_name?: string;
  last_name?: string;
  phone?: string; // Validated format: 10 digits

  // Service location
  service_address?: string;

  // Scheduling
  preferred_time?: string;
  selected_slot?: SlotSelection;

  // Available options from lookups
  available_slots?: AvailableSlot[];

  // Post-action follow-up
  needs_more_help?: boolean;  // Response to "Is there anything else I can help you with?"

  // Additional questions asked by customer (for manager review)
  additional_questions?: AdditionalQuestion[];

  // Appointment management (MANAGE_APPOINTMENT intent)
  appointment_action?: AppointmentAction;
  customer_appointments?: AppointmentSummary[];
  selected_appointment?: AppointmentSummary;
  reschedule_preferred_time?: string;
  reschedule_selected_slot?: SlotSelection;
  reschedule_available_slots?: AvailableSlot[];
}

/**
 * Additional question asked by customer during offer_additional_help step
 * Stored for service manager review
 */
export interface AdditionalQuestion {
  question: string;          // What the customer asked
  topic?: string;            // Category: 'pricing', 'hours', 'location', 'services', 'warranty', 'other'
  answered: boolean;         // Whether the AI was able to answer
  timestamp: string;         // ISO timestamp
}

// ============================================
// Validation
// ============================================

/**
 * Validation result for a field
 */
export interface ValidationResult {
  valid: boolean;
  error?: string;
  calmMessage?: string; // Customer-friendly error message
  normalized?: string;  // Normalized value if valid
}

/**
 * Field validation errors with calm messages
 */
export interface ValidationErrors {
  [field: string]: {
    error: string;
    calmMessage: string;
    retryCount: number;
  };
}

// ============================================
// Confirmation
// ============================================

/**
 * Confirmation response from user
 */
export type ConfirmationResponse = 'yes' | 'no' | 'unclear' | 'correction';

/**
 * Confirmation state
 */
export interface ConfirmationState {
  pending: boolean;
  summary?: string;
  response?: ConfirmationResponse;
  correctedField?: string;
}

// ============================================
// Step Definition
// ============================================

/**
 * Definition of a conversation step
 */
export interface StepDefinition {
  id: Step;

  /** Field(s) this step collects */
  collects?: keyof CollectedData | (keyof CollectedData)[];

  /** Question template to ask (LLM renders this) */
  questionTemplate: string;

  /** Alternative simpler question (used after retries) */
  simplifiedQuestion?: string;

  /** Whether this step requires an action (API call) */
  requiresAction?: boolean;

  /** Action type if requiresAction is true */
  actionType?: 'create_job' | 'reschedule_job' | 'cancel_job';

  /** Whether this is a confirmation step */
  isConfirmation?: boolean;

  /** Whether this step can be skipped if data exists */
  skippable?: boolean;

  /** Maximum retries before escalation */
  maxRetries?: number;

  /** Validation function name */
  validator?: 'name' | 'full_name' | 'phone' | 'slot' | 'address' | 'confirmation';

  /** Controls post-function-call continuation behavior in the voice provider.
   * - 'brief': Concise acknowledge + next question (data collection steps)
   * - 'present': Defer to step instructions for length (presentations, confirmations)
   * - 'silent': No response.create sent — action handler sends response after completion
   * Defaults to 'brief' if not specified.
   */
  continuationType?: 'brief' | 'present' | 'silent';

  /** Grace period (ms) after Deepgram UtteranceEnd before flushing transcript.
   * Short-answer steps (yes/no, names) use 400ms for snappier response.
   * If not specified, falls back to UNIVERSAL_GRACE_MS (800ms) in SpeechControlEngine.
   */
  graceMs?: number;
}

// ============================================
// Orchestration State
// ============================================

/**
 * Core orchestration state - persisted per call
 * The backend updates this after EVERY user turn
 */
export interface OrchestrationState {
  /** Session identifier */
  sessionId: string;

  /** Detected intent */
  intent: Intent;

  /** Whether intent is locked (no re-evaluation) */
  intentLocked: boolean;

  /** Current step identifier */
  step: Step;

  /** Previous step (for back navigation) */
  previousStep?: Step;

  /** All collected data */
  collectedData: CollectedData;

  /** Confirmation state */
  confirmation: ConfirmationState;

  /** Retry count per field */
  retryCountByField: Record<string, number>;

  /** Last question asked (for context) */
  lastQuestionAsked: string;

  /** Current validation errors */
  validationErrors: ValidationErrors;

  /** Whether the flow is complete */
  flowComplete: boolean;

  /** Whether call should end */
  shouldEndCall: boolean;

  /** Reason for ending call */
  endCallReason?: 'completed' | 'user_request' | 'escalation' | 'error';

  /** Turn count */
  turnCount: number;

  /** Whether escalation to human is needed */
  needsEscalation: boolean;

  /** Escalation reason */
  escalationReason?: string;

  /** Resolved trade ID (from service matching) */
  tradeId?: number;

  /** Resolved organization service ID */
  organizationServiceId?: number;

  /** Action results (from job service) */
  actionResults?: {
    success: boolean;
    actionType?: string;
    message?: string;
    confirmationNumber?: string;
    error?: string;
  };

  /** Appointment management sub-action (lookup/reschedule/cancel) */
  appointmentAction?: AppointmentAction;

  /** True when the last slot query returned empty but we still have older slots to show */
  lastSlotQueryEmpty?: boolean;

  /** Timestamp of last update */
  lastUpdated: string;
}

// ============================================
// Turn Processing
// ============================================

/**
 * Result of processing a user turn
 */
export interface TurnResult {
  /** Updated state */
  state: OrchestrationState;

  /** Next step to execute */
  nextStep: Step;

  /** Question for LLM to render */
  question: string;

  /** Whether LLM should use simplified language */
  simplifyLanguage: boolean;

  /** Whether an action was executed */
  actionExecuted: boolean;

  /** Action to execute (if any) */
  pendingAction?: {
    type: 'get_availability' | 'create_job' | 'lookup_appointments' | 'reschedule_job' | 'cancel_job';
    params: Record<string, any>;
  };

  /** Instructions for the LLM */
  llmInstructions: string[];

  /** Whether intent was changed during this turn */
  intentChanged?: boolean;
}

/**
 * User input from transcript
 */
export interface UserInput {
  transcript: string;

  /** Extracted data from function calls */
  capturedData?: Partial<CollectedData>;

  /** Detected confirmation response */
  confirmationResponse?: ConfirmationResponse;
}

// ============================================
// Factory Functions
// ============================================

/**
 * Create initial orchestration state for a new session
 */
export function createInitialState(sessionId: string): OrchestrationState {
  return {
    sessionId,
    intent: 'UNKNOWN',
    intentLocked: false,
    step: 'greeting',
    collectedData: {},
    confirmation: { pending: false },
    retryCountByField: {},
    lastQuestionAsked: '',
    validationErrors: {},
    flowComplete: false,
    shouldEndCall: false,
    turnCount: 0,
    needsEscalation: false,
    lastUpdated: new Date().toISOString()
  };
}

/**
 * Create a deep copy of the state (for immutability)
 */
export function cloneState(state: OrchestrationState): OrchestrationState {
  return {
    ...state,
    collectedData: {
      ...state.collectedData,
      available_slots: state.collectedData.available_slots
        ? [...state.collectedData.available_slots] : undefined,
      additional_questions: state.collectedData.additional_questions
        ? [...state.collectedData.additional_questions] : undefined,
      customer_appointments: state.collectedData.customer_appointments
        ? [...state.collectedData.customer_appointments] : undefined,
      reschedule_available_slots: state.collectedData.reschedule_available_slots
        ? [...state.collectedData.reschedule_available_slots] : undefined,
      selected_appointment: state.collectedData.selected_appointment
        ? { ...state.collectedData.selected_appointment } : undefined,
      reschedule_selected_slot: state.collectedData.reschedule_selected_slot
        ? { ...state.collectedData.reschedule_selected_slot } : undefined,
    },
    confirmation: { ...state.confirmation },
    retryCountByField: { ...state.retryCountByField },
    validationErrors: { ...state.validationErrors },
    actionResults: state.actionResults ? { ...state.actionResults } : undefined,
    lastUpdated: new Date().toISOString()
  };
}
