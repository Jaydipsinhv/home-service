/**
 * Step Execution Engine
 *
 * The brain of the orchestration layer.
 * Determines the NEXT required step based on current state.
 *
 * RULES:
 * - Skip steps that already have valid data
 * - Never skip confirmation steps
 * - If validation fails, repeat ONLY the failed step
 * - Return the next question for the LLM to render
 * - Backend decides - LLM only renders
 *
 * Domain: Home Services (multi-trade job booking)
 */

import {
  OrchestrationState,
  Step,
  StepDefinition,
  CollectedData,
  TurnResult,
  UserInput
} from './types.js';
import {
  FlowResolver,
  getFlowForIntent,
  getStepDefinition,
  getNextStepInFlow,
  isFinalActionStep
} from './flow-definitions.js';
import {
  validateName,
  validateFullName,
  validatePhone,
  validateAddress,
  validateSlotSelection,
  incrementRetry,
  MAX_RETRIES_BEFORE_SIMPLIFY,
  MAX_RETRIES_BEFORE_ESCALATION
} from './validators.js';
import {
  needsIntentClarification,
  getIntentClarificationQuestion,
  getSimplifiedClarificationQuestion
} from './intent-resolver.js';
import {
  enterConfirmation,
  isConfirmed,
  isRejected,
  isPending,
  shouldBlockAction,
  getStepAfterCorrection,
  clearDownstreamFields
} from './confirmation-gate.js';
import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/call-session/orchestration/step-engine.ts';
const logger = createLogger(FILE);

// ============================================
// FlowResolver Delegation Helpers
// ============================================

/**
 * Resolve a step definition — delegates to FlowResolver when available,
 * falls back to the hardcoded free function.
 */
function resolveStepDef(stepId: Step, fr?: FlowResolver | null): StepDefinition {
  return fr ? fr.getStepDefinition(stepId) : getStepDefinition(stepId);
}

/**
 * Resolve a flow for an intent — delegates to FlowResolver when available,
 * falls back to the hardcoded free function.
 */
function resolveFlow(intent: string, fr?: FlowResolver | null): Step[] {
  return fr ? fr.getFlowForIntent(intent as any) : getFlowForIntent(intent as any);
}

/**
 * Resolve the next step in a flow — delegates to FlowResolver when available.
 */
function resolveNextStep(intent: string, currentStep: Step, fr?: FlowResolver | null): Step | null {
  return fr ? fr.getNextStepInFlow(intent as any, currentStep) : getNextStepInFlow(intent as any, currentStep);
}

// ============================================
// Core Step Engine
// ============================================

/**
 * Get the next required step based on current state
 * This is the main entry point for the step engine
 */
export function getNextRequiredStep(state: OrchestrationState, flowResolver?: FlowResolver | null): {
  step: Step;
  definition: StepDefinition;
  question: string;
  simplify: boolean;
  shouldEscalate: boolean;
} {
  const fr = flowResolver ?? null;

  // Check for escalation condition
  if (state.needsEscalation) {
    const def = resolveStepDef('escalate', fr);
    return {
      step: 'escalate',
      definition: def,
      question: def.questionTemplate,
      simplify: false,
      shouldEscalate: true
    };
  }

  // Check if flow is complete
  if (state.flowComplete) {
    const def = resolveStepDef('end_call', fr);
    return {
      step: 'end_call',
      definition: def,
      question: def.questionTemplate,
      simplify: false,
      shouldEscalate: false
    };
  }

  // Handle greeting phase (turn 0 - before user has spoken)
  if (state.step === 'greeting' && state.turnCount === 0) {
    const def = resolveStepDef('greeting', fr);
    return {
      step: 'greeting',
      definition: def,
      question: def.questionTemplate,
      simplify: false,
      shouldEscalate: false
    };
  }

  // Check if intent needs clarification (only AFTER greeting)
  if (needsIntentClarification(state)) {
    const retryCount = state.retryCountByField['intent'] || 0;
    const simplify = retryCount >= MAX_RETRIES_BEFORE_SIMPLIFY;
    const shouldEscalate = retryCount >= MAX_RETRIES_BEFORE_ESCALATION;
    const tc = fr?.getTradeContext?.() ?? null;

    return {
      step: 'clarify_intent',
      definition: resolveStepDef('clarify_intent', fr),
      question: simplify
        ? getSimplifiedClarificationQuestion(tc)
        : getIntentClarificationQuestion(tc),
      simplify,
      shouldEscalate
    };
  }

  // Get the flow for current intent (uses FlowResolver for DB-driven flows)
  const flow = resolveFlow(state.intent, fr);

  // Find the next step that needs to be executed
  for (const stepId of flow) {
    const definition = resolveStepDef(stepId, fr);

    // Sub-intent-aware skipping for MANAGE_APPOINTMENT steps WITHOUT collects
    // (confirm_reschedule, execute_reschedule, confirm_cancel, execute_cancel)
    // These don't have collects so hasValidDataForStep won't be called for them
    if (state.intent === 'MANAGE_APPOINTMENT') {
      const rescheduleSteps = ['reschedule_time', 'reschedule_slot_selection', 'confirm_reschedule', 'execute_reschedule'];
      const cancelSteps = ['confirm_cancel', 'execute_cancel'];
      if (rescheduleSteps.includes(stepId) && state.appointmentAction !== 'reschedule') {
        continue; // Skip reschedule branch
      }
      if (cancelSteps.includes(stepId) && state.appointmentAction !== 'cancel') {
        continue; // Skip cancel branch
      }
    }

    // CRITICAL: Skip data collection steps that already have valid data
    if (definition.collects && hasValidDataForStep(state, definition)) {
      continue; // Skip - we already have the data for this step
    }

    // Also skip explicitly skippable steps that don't collect data
    if (definition.skippable && !definition.collects) {
      continue;
    }

    // Check if this step has a validation error (needs retry)
    if (definition.collects && hasValidationError(state, definition)) {
      const retryInfo = getRetryInfo(state, stepId, fr);
      return {
        step: stepId,
        definition,
        question: retryInfo.simplify && definition.simplifiedQuestion
          ? definition.simplifiedQuestion
          : definition.questionTemplate,
        simplify: retryInfo.simplify,
        shouldEscalate: retryInfo.shouldEscalate
      };
    }

    // Check if this is a confirmation step
    if (definition.isConfirmation) {
      // If confirmation is pending, stay on this step
      if (isPending(state)) {
        return {
          step: stepId,
          definition,
          question: state.confirmation.summary || definition.questionTemplate,
          simplify: false,
          shouldEscalate: false
        };
      }
      // If confirmed, continue to next step
      if (isConfirmed(state)) {
        continue;
      }
      // If rejected, go back to correction step
      if (isRejected(state)) {
        const correctedField = state.confirmation.correctedField;
        const backStep = getStepAfterCorrection(correctedField, state.intent);
        const backDef = resolveStepDef(backStep, fr);
        return {
          step: backStep,
          definition: backDef,
          question: backDef.questionTemplate,
          simplify: false,
          shouldEscalate: false
        };
      }
    }

    // Check if this is a WRITE action step that needs confirmation first
    const isWriteAction = definition.requiresAction &&
                          (definition.actionType === 'create_job' ||
                           definition.actionType === 'reschedule_job' ||
                           definition.actionType === 'cancel_job');

    if (isWriteAction && !isConfirmed(state)) {
      // Determine which confirmation step to use
      let confirmStepId: Step = 'final_confirmation';
      if (definition.actionType === 'reschedule_job') confirmStepId = 'confirm_reschedule';
      if (definition.actionType === 'cancel_job') confirmStepId = 'confirm_cancel';

      const confirmDef = resolveStepDef(confirmStepId, fr);
      return {
        step: confirmStepId,
        definition: confirmDef,
        question: confirmDef.questionTemplate,
        simplify: false,
        shouldEscalate: false
      };
    }

    // Check if this action step has already been executed
    const actionCompleted = state.actionResults &&
                            state.actionResults.actionType === definition.actionType;
    if (definition.requiresAction && actionCompleted) {
      continue;
    }

    // This step needs to be executed
    return {
      step: stepId,
      definition,
      question: definition.questionTemplate,
      simplify: false,
      shouldEscalate: false
    };
  }

  // If we've gone through all steps, the flow is complete
  const endDef = resolveStepDef('end_call', fr);
  return {
    step: 'end_call',
    definition: endDef,
    question: 'Is there anything else I can help you with?',
    simplify: false,
    shouldEscalate: false
  };
}

// ============================================
// Step Validation Helpers
// ============================================

/**
 * Check if we have valid data for a step
 */
function hasValidDataForStep(state: OrchestrationState, definition: StepDefinition): boolean {
  if (!definition.collects) {
    return false;
  }

  const fields = Array.isArray(definition.collects)
    ? definition.collects
    : [definition.collects];

  // Special handling for full_name step — complete if first_name is captured.
  if (definition.id === 'full_name') {
    const firstName = state.collectedData.first_name;
    if (firstName && !state.validationErrors.first_name) {
      return true;
    }
    return false;
  }

  // Special handling for last_name step - skip if already collected via full_name
  if (definition.id === 'last_name') {
    const lastName = state.collectedData.last_name;
    if (lastName && !state.validationErrors.last_name) {
      return true;
    }
  }

  // Special handling for preferred_time step
  // If a slot is already selected, the preference step is implicitly satisfied
  if (definition.id === 'preferred_time') {
    if (state.collectedData.selected_slot && !state.validationErrors.selected_slot) {
      return true;
    }
    const preference = state.collectedData.preferred_time;
    if (preference && !state.validationErrors.preferred_time) {
      return true;
    }
    return false;
  }

  // Special handling for offer_additional_help / appointment_post_action
  if (definition.id === 'offer_additional_help' || definition.id === 'appointment_post_action') {
    return state.collectedData.needs_more_help !== undefined;
  }

  // Appointment lookup step — only complete when appointments are actually found
  if (definition.id === 'appointment_lookup') {
    const appts = state.collectedData.customer_appointments;
    return Array.isArray(appts) && appts.length > 0;
  }

  // Skip appointment_select if already auto-selected (single appointment)
  if (definition.id === 'appointment_select') {
    if (state.collectedData.selected_appointment) return true;
  }
  // Skip appointment_action if a definitive action (reschedule/cancel) is already set from greeting.
  // For 'lookup' or unset: falls through to generic check — collectedData.appointment_action
  // is only set by captureField() (not by setAppointmentAction), so the step won't be
  // skipped unless the user explicitly chose an action at this step.
  if (definition.id === 'appointment_action') {
    if (state.appointmentAction === 'reschedule' || state.appointmentAction === 'cancel') return true;
  }
  for (const field of fields) {
    const value = state.collectedData[field];
    if (value === undefined || value === null || value === '') {
      return false;
    }

    // Also check that there's no validation error for this field
    if (state.validationErrors[field]) {
      return false;
    }
  }

  return true;
}

/**
 * Check if there's a validation error for a step
 */
function hasValidationError(state: OrchestrationState, definition: StepDefinition): boolean {
  if (!definition.collects) {
    return false;
  }

  const fields = Array.isArray(definition.collects)
    ? definition.collects
    : [definition.collects];

  for (const field of fields) {
    if (state.validationErrors[field]) {
      return true;
    }
  }

  return false;
}

/**
 * Get retry information for a step
 */
function getRetryInfo(state: OrchestrationState, stepId: Step, fr?: FlowResolver | null): {
  count: number;
  simplify: boolean;
  shouldEscalate: boolean;
} {
  const def = resolveStepDef(stepId, fr);
  const maxRetries = def.maxRetries ?? MAX_RETRIES_BEFORE_ESCALATION;
  const simplifyAt = Math.max(1, maxRetries - 1);
  const count = state.retryCountByField[stepId] || 0;
  return {
    count,
    simplify: count >= simplifyAt,
    shouldEscalate: count >= maxRetries
  };
}

// ============================================
// Data Validation
// ============================================

/**
 * Validate captured data for a field
 */
export function validateFieldData(
  field: keyof CollectedData,
  value: any,
  state: OrchestrationState
): { valid: boolean; error?: string; calmMessage?: string; normalized?: any; parsedFirstName?: string; parsedLastName?: string } {
  switch (field) {
    case 'first_name':
    case 'last_name':
      return validateName(value);

    case 'full_name':
      return validateFullName(value);

    case 'phone':
      return validatePhone(value);

    case 'service_address':
      return validateAddress(value);

    case 'selected_slot':
      return validateSlotSelection(
        value?.slotId,
        state.collectedData.available_slots
      );

    // Fields without strict validation
    case 'service_type':
    case 'problem_description':
    case 'preferred_time':
      if (!value || (typeof value === 'string' && value.trim() === '')) {
        return { valid: false, error: 'Value required', calmMessage: 'Could you tell me more?' };
      }
      return { valid: true, normalized: value };

    // Boolean field for additional help response
    case 'needs_more_help':
      if (typeof value === 'boolean') {
        return { valid: true, normalized: value };
      }
      if (typeof value === 'string') {
        const lowerValue = value.toLowerCase();
        if (lowerValue === 'yes' || lowerValue === 'true') {
          return { valid: true, normalized: true };
        }
        if (lowerValue === 'no' || lowerValue === 'false') {
          return { valid: true, normalized: false };
        }
      }
      return { valid: false, error: 'Yes or no required', calmMessage: 'Is there anything else you need help with?' };

    default:
      return { valid: true, normalized: value };
  }
}

/**
 * Process captured data and update state
 */
export function processCapturedData(
  state: OrchestrationState,
  field: keyof CollectedData,
  value: any
): OrchestrationState {
  const validation = validateFieldData(field, value, state);

  const newState = {
    ...state,
    collectedData: { ...state.collectedData },
    validationErrors: { ...state.validationErrors },
    retryCountByField: { ...state.retryCountByField },
    lastUpdated: new Date().toISOString()
  };

  if (validation.valid) {
    // Special handling for full_name - store both first_name and last_name
    if (field === 'full_name') {
      if (validation.parsedFirstName) {
        newState.collectedData.first_name = validation.parsedFirstName;
        delete newState.validationErrors.first_name;
      }
      if (validation.parsedLastName) {
        newState.collectedData.last_name = validation.parsedLastName;
        delete newState.validationErrors.last_name;
      }
      newState.collectedData.full_name = validation.normalized || value;
    }
    // Special handling for needs_more_help - redirect to clarify_intent if yes
    else if (field === 'needs_more_help') {
      newState.collectedData.needs_more_help = validation.normalized as boolean;

      if (validation.normalized === true) {
        // Reset intent to allow for new request
        newState.intent = 'UNKNOWN';
        newState.intentLocked = false;
        newState.step = 'clarify_intent';
        newState.appointmentAction = undefined;
        // Keep customer identity data but clear service-specific data
        delete newState.collectedData.service_type;
        delete newState.collectedData.problem_description;
        delete newState.collectedData.preferred_time;
        delete newState.collectedData.selected_slot;
        delete newState.collectedData.available_slots;
        delete newState.collectedData.needs_more_help;
        // Clear appointment management data
        delete newState.collectedData.appointment_action;
        delete newState.collectedData.customer_appointments;
        delete newState.collectedData.selected_appointment;
        delete newState.collectedData.reschedule_preferred_time;
        delete newState.collectedData.reschedule_selected_slot;
        delete newState.collectedData.reschedule_available_slots;
        newState.confirmation = { pending: false };
        newState.actionResults = undefined;
      } else {
        // Customer said no - proceed to end call
        newState.flowComplete = true;
        newState.shouldEndCall = true;
        newState.endCallReason = 'completed';
      }
    } else {
      // Store the normalized value for other fields
      (newState.collectedData as any)[field] = validation.normalized || value;
    }

    // Clear any previous validation error
    delete newState.validationErrors[field];

    // Reset retry count
    delete newState.retryCountByField[field];
  } else {
    // Store validation error
    const retryResult = incrementRetry(state, field);
    newState.retryCountByField[field] = retryResult.count;

    newState.validationErrors[field] = {
      error: validation.error || 'Validation failed',
      calmMessage: validation.calmMessage || 'Could you try again?',
      retryCount: retryResult.count
    };

    // Check if we should escalate
    if (retryResult.shouldEscalate) {
      newState.needsEscalation = true;
      newState.escalationReason = `Too many validation failures for ${field}`;
    }
  }

  return newState;
}

// ============================================
// Step Advancement
// ============================================

/**
 * Advance to the next step after successful data capture
 */
export function advanceToNextStep(state: OrchestrationState, flowResolver?: FlowResolver | null): OrchestrationState {
  const nextStep = resolveNextStep(state.intent, state.step, flowResolver);

  if (!nextStep) {
    return {
      ...state,
      flowComplete: true,
      lastUpdated: new Date().toISOString()
    };
  }

  return {
    ...state,
    previousStep: state.step,
    step: nextStep,
    lastUpdated: new Date().toISOString()
  };
}

/**
 * Go back to a previous step (for corrections)
 */
export function goBackToStep(state: OrchestrationState, targetStep: Step): OrchestrationState {
  return {
    ...state,
    previousStep: state.step,
    step: targetStep,
    confirmation: { pending: false },
    lastUpdated: new Date().toISOString()
  };
}

// ============================================
// Action Step Handling
// ============================================

/**
 * Check if current step requires an action
 */
export function currentStepRequiresAction(state: OrchestrationState, flowResolver?: FlowResolver | null): boolean {
  const definition = resolveStepDef(state.step, flowResolver);
  return definition.requiresAction === true;
}

/**
 * Get action parameters for current step
 */
export function getActionParams(state: OrchestrationState, flowResolver?: FlowResolver | null): {
  actionType: 'create_job' | 'get_availability' | 'reschedule_job' | 'cancel_job';
  params: Record<string, any>;
} | null {
  const definition = resolveStepDef(state.step, flowResolver);

  if (!definition.requiresAction || !definition.actionType) {
    return null;
  }

  const { collectedData } = state;

  switch (definition.actionType) {
    case 'create_job':
      return {
        actionType: 'create_job',
        params: {
          slot_id: collectedData.selected_slot?.slotId,
          customer_first_name: collectedData.first_name,
          customer_last_name: collectedData.last_name,
          customer_phone: collectedData.phone,
          service_type: collectedData.service_type,
          problem_description: collectedData.problem_description,
          service_address: collectedData.service_address,
          preferred_time: collectedData.preferred_time,
          trade_id: state.tradeId,
          organization_service_id: state.organizationServiceId,
        }
      };

    case 'reschedule_job':
      return {
        actionType: 'reschedule_job',
        params: {
          job_id: collectedData.selected_appointment?.jobId,
          new_slot_id: collectedData.reschedule_selected_slot?.slotId,
        }
      };

    case 'cancel_job':
      return {
        actionType: 'cancel_job',
        params: {
          job_id: collectedData.selected_appointment?.jobId,
        }
      };

    default:
      return null;
  }
}

/**
 * Process action result and update state
 */
export function processActionResult(
  state: OrchestrationState,
  success: boolean,
  result: any,
  flowResolver?: FlowResolver | null
): OrchestrationState {
  const definition = resolveStepDef(state.step, flowResolver);

  const newState = {
    ...state,
    actionResults: {
      success,
      actionType: definition.actionType,
      message: result?.message,
      confirmationNumber: result?.confirmationNumber,
      error: result?.error
    },
    lastUpdated: new Date().toISOString()
  };

  if (!success) {
    // Handle action failure
    newState.validationErrors = {
      ...newState.validationErrors,
      [state.step]: {
        error: result?.error || 'Action failed',
        calmMessage: result?.message || 'I encountered an issue. Let me try again.',
        retryCount: (state.retryCountByField[state.step] || 0) + 1
      }
    };

    const retryCount = newState.retryCountByField[state.step] || 0;
    if (retryCount >= MAX_RETRIES_BEFORE_ESCALATION) {
      newState.needsEscalation = true;
      newState.escalationReason = 'Repeated action failures';
    }
  }

  return newState;
}

// ============================================
// Turn Processing (Main Entry)
// ============================================

/**
 * Process a complete user turn
 * This is called after each user utterance
 */
export function processUserTurn(
  state: OrchestrationState,
  input: UserInput,
  flowResolver?: FlowResolver | null
): TurnResult {
  let newState = { ...state, turnCount: state.turnCount + 1 };

  // Process any captured data
  if (input.capturedData) {
    for (const [field, value] of Object.entries(input.capturedData)) {
      if (value !== undefined) {
        newState = processCapturedData(
          newState,
          field as keyof CollectedData,
          value
        );
      }
    }
  }

  // Process confirmation response if in confirmation state
  if (isPending(newState) && input.confirmationResponse) {
    newState = {
      ...newState,
      confirmation: {
        ...newState.confirmation,
        response: input.confirmationResponse,
        pending: input.confirmationResponse === 'unclear'
      }
    };

    // Handle rejection with correction
    if (input.confirmationResponse === 'correction' || input.confirmationResponse === 'no') {
      const correctedField = newState.confirmation.correctedField;
      if (correctedField) {
        newState = clearDownstreamFields(newState, correctedField);
        newState = goBackToStep(newState, getStepAfterCorrection(correctedField, newState.intent));
      }
    }
  }

  // Get the next required step
  const { step, definition, question, simplify, shouldEscalate } = getNextRequiredStep(newState, flowResolver);

  // Update state with next step
  newState.step = step;
  newState.lastQuestionAsked = question;
  newState.needsEscalation = shouldEscalate;

  // Build LLM instructions
  const llmInstructions = buildLLMInstructions(newState, definition, simplify);

  // Determine if there's a pending action
  let pendingAction: TurnResult['pendingAction'];
  if (currentStepRequiresAction(newState, flowResolver) && isConfirmed(newState)) {
    const actionParams = getActionParams(newState, flowResolver);
    if (actionParams) {
      pendingAction = {
        type: actionParams.actionType as any,
        params: actionParams.params
      };
    }
  }

  return {
    state: newState,
    nextStep: step,
    question,
    simplifyLanguage: simplify,
    actionExecuted: false,
    pendingAction,
    llmInstructions
  };
}

/**
 * Build instructions for the LLM based on current state
 */
function buildLLMInstructions(
  state: OrchestrationState,
  definition: StepDefinition,
  simplify: boolean
): string[] {
  const instructions: string[] = [];

  // Core instruction: ask the specific question
  instructions.push(`Ask the customer: "${definition.questionTemplate}"`);

  // Simplification instruction
  if (simplify) {
    instructions.push('Use simple, short sentences.');
    instructions.push('Speak slowly and clearly.');
  }

  // Validation context
  if (definition.validator) {
    switch (definition.validator) {
      case 'phone':
        instructions.push('Wait for all 10 digits of the phone number.');
        instructions.push('Do not repeat partial numbers back.');
        break;
      case 'name':
        instructions.push('Capture exactly what the customer says.');
        instructions.push('Never assume or complete the name.');
        break;
      case 'address':
        instructions.push('Capture the full street address including number.');
        break;
      case 'confirmation':
        instructions.push('Wait for an explicit yes or no.');
        instructions.push('Do not assume confirmation.');
        break;
    }
  }

  // Error recovery context
  const errorFields = Object.keys(state.validationErrors);
  if (errorFields.length > 0) {
    const lastError = state.validationErrors[errorFields[0]];
    instructions.push(`Previous attempt had an issue: ${lastError.calmMessage}`);
    instructions.push('Be patient and understanding.');
  }

  // Flow context
  if (state.intent === 'BOOK_JOB') {
    instructions.push(`The customer wants to schedule a service visit.`);
  } else if (state.intent === 'MANAGE_APPOINTMENT') {
    const actionDesc = state.appointmentAction === 'reschedule' ? 'reschedule'
      : state.appointmentAction === 'cancel' ? 'cancel'
      : 'manage';
    instructions.push(`The customer wants to ${actionDesc} an existing appointment.`);
  }

  return instructions;
}

// ============================================
// Action Validation Gates
// ============================================

/**
 * Validation result for action execution
 */
export interface ActionValidationResult {
  canExecute: boolean;
  missingFields: string[];
  errors: string[];
}

/**
 * Validate that all required fields are collected before creating a job
 * This is the final gate before create_job can execute
 */
export function canExecuteCreateJob(state: OrchestrationState): ActionValidationResult {
  const { collectedData, confirmation } = state;
  const missing: string[] = [];
  const errors: string[] = [];

  // Required fields for BOOK_JOB flow
  if (!collectedData.service_type) missing.push('service_type');
  if (!collectedData.first_name) missing.push('first_name');
  if (!collectedData.last_name) missing.push('last_name');
  if (!collectedData.phone) missing.push('phone');
  if (!collectedData.service_address) missing.push('service_address');
  if (!collectedData.selected_slot) missing.push('selected_slot');

  // Confirmation gate - explicit YES required
  if (!confirmation.response || confirmation.response !== 'yes') {
    errors.push('Explicit confirmation required before booking');
  }

  return {
    canExecute: missing.length === 0 && errors.length === 0,
    missingFields: missing,
    errors
  };
}

/**
 * Validate that all required fields are collected before rescheduling
 */
export function canExecuteReschedule(state: OrchestrationState): ActionValidationResult {
  const { collectedData, confirmation } = state;
  const missing: string[] = [];
  const errors: string[] = [];

  if (!collectedData.selected_appointment) missing.push('selected_appointment');
  if (!collectedData.reschedule_selected_slot) missing.push('reschedule_selected_slot');

  if (!confirmation.response || confirmation.response !== 'yes') {
    errors.push('Explicit confirmation required before rescheduling');
  }

  return {
    canExecute: missing.length === 0 && errors.length === 0,
    missingFields: missing,
    errors
  };
}

/**
 * Validate that all required fields are collected before cancelling
 */
export function canExecuteCancel(state: OrchestrationState): ActionValidationResult {
  const { collectedData, confirmation } = state;
  const missing: string[] = [];
  const errors: string[] = [];

  if (!collectedData.selected_appointment) missing.push('selected_appointment');

  if (!confirmation.response || confirmation.response !== 'yes') {
    errors.push('Explicit confirmation required before cancelling');
  }

  return {
    canExecute: missing.length === 0 && errors.length === 0,
    missingFields: missing,
    errors
  };
}
