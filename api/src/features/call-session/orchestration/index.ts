/**
 * Orchestration Layer Exports
 *
 * Deterministic conversation flow control for home services voice agent.
 * Backend owns state, ordering, validation, retries, and confirmations.
 * LLM is a controlled interface that only renders questions.
 */

// Main engine
export { OrchestrationEngine } from './orchestration.engine.js';

// Types
export {
  // Core state types
  OrchestrationState,
  Intent,
  Step,
  StepDefinition,
  CollectedData,
  
  // Slot types
  SlotSelection,
  AvailableSlot,
  
  // Validation types
  ValidationResult,
  ValidationErrors,
  
  // Confirmation types
  ConfirmationResponse,
  ConfirmationState,
  
  // Turn processing types
  TurnResult,
  UserInput,
  
  // Factory functions
  createInitialState,
  cloneState
} from './types.js';

// Flow definitions
export {
  STEP_DEFINITIONS,
  BOOK_JOB_FLOW,
  getFlowForIntent,
  getStepDefinition,
  getNextStepInFlow,
  getPreviousStepInFlow,
  isFinalActionStep,
  getDataCollectionSteps,
  isAllDataCollected,
  buildConfirmationSummary,
  FlowResolver
} from './flow-definitions.js';

// Validators
export {
  validateName,
  validateFullName,
  parseFullName,
  validatePhone,
  validateAddress,
  validateSlotSelection,
  detectConfirmation,
  incrementRetry,
  resetRetry,
  hasExceededRetries,
  MAX_RETRIES_BEFORE_ESCALATION,
  MAX_RETRIES_BEFORE_SIMPLIFY
} from './validators.js';

// Intent resolver
export {
  detectIntent,
  resolveIntent,
  needsIntentClarification,
  getIntentClarificationQuestion,
  getSimplifiedClarificationQuestion,
  detectElectricalEmergency,
  getEmergencySafetyMessage,
  getIntentDescription,
  getIntentVerb,
  createDynamicIntentDetector
} from './intent-resolver.js';

// Confirmation gate
export {
  generateConfirmationSummary,
  generateJobBookingConfirmation,
  enterConfirmation,
  processConfirmationResponse,
  isConfirmed,
  isRejected,
  isPending,
  clearDownstreamFields,
  getStepAfterCorrection,
  getUnclearConfirmationMessage,
  getWhatToCorrectMessage,
  getCorrectionAcknowledgmentMessage,
  shouldBlockAction,
  getActionBlockedMessage
} from './confirmation-gate.js';

// Step engine
export {
  getNextRequiredStep,
  validateFieldData,
  processCapturedData,
  advanceToNextStep,
  goBackToStep,
  currentStepRequiresAction,
  getActionParams,
  processActionResult,
  processUserTurn,
  // Action validation gates
  canExecuteCreateJob,
  ActionValidationResult
} from './step-engine.js';

// Prompt builder
export {
  buildPrompt,
  buildValidationErrorPrompt,
  buildSuccessPrompt,
  buildFailurePrompt,
  getTimeGreeting,
  PromptContext,
  BuiltPrompt
} from './prompt-builder.js';

