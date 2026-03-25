/**
 * Orchestration Engine
 *
 * The central coordinator for the deterministic orchestration layer.
 * Owns all state and flow control. The LLM is a controlled interface.
 *
 * CORE PRINCIPLES:
 * 1. Backend controls the conversation flow
 * 2. LLM only asks the NEXT required question
 * 3. Structured data must be validated in code
 * 4. No step may be skipped accidentally
 * 5. Job booking actions require explicit confirmation
 * 6. Graceful failure is mandatory
 *
 * Domain: Home Services (multi-trade job booking)
 */

import { createLogger } from '../../../utils/logger.js';
import {
  OrchestrationState,
  Step,
  Intent,
  CollectedData,
  TurnResult,
  UserInput,
  ConfirmationResponse,
  AppointmentAction,
  AppointmentSummary,
  createInitialState,
  cloneState,
  AvailableSlot
} from './types.js';
import { FlowResolver } from './flow-definitions.js';
import type { TradeContext } from '../services/trade-context.service.js';
import { resolveIntent, needsIntentClarification, detectElectricalEmergency, getEmergencySafetyMessage } from './intent-resolver.js';
import {
  getNextRequiredStep,
  processCapturedData,
  processActionResult,
  processUserTurn as processStep,
  advanceToNextStep,
  goBackToStep,
  currentStepRequiresAction,
  getActionParams
} from './step-engine.js';
import {
  enterConfirmation,
  processConfirmationResponse,
  isConfirmed,
  isRejected,
  isPending,
  clearDownstreamFields,
  getStepAfterCorrection,
  generateConfirmationSummary
} from './confirmation-gate.js';
import { detectConfirmation, hasExceededRetries } from './validators.js';
import { buildPrompt, PromptContext, BuiltPrompt } from './prompt-builder.js';

const FILE = 'features/call-session/orchestration/orchestration.engine.ts';
const logger = createLogger(FILE);

/**
 * Merge new slots with existing ones, deduplicating by slotId.
 * New results take precedence over existing slots with the same ID.
 */
function mergeSlots(existing: AvailableSlot[], incoming: AvailableSlot[]): AvailableSlot[] {
  const slotMap = new Map<string, AvailableSlot>();
  for (const slot of existing) {
    slotMap.set(slot.slotId, slot);
  }
  for (const slot of incoming) {
    slotMap.set(slot.slotId, slot);
  }
  // Sort by slotId to maintain consistent ordering (slot IDs include date_time)
  return Array.from(slotMap.values()).sort((a, b) => a.slotId.localeCompare(b.slotId));
}

// ============================================
// Orchestration Engine Class
// ============================================

export class OrchestrationEngine {
  private sessionId: string;
  private state: OrchestrationState;
  /** IANA timezone for the entity (e.g., 'America/New_York') */
  timezone?: string;
  /** FlowResolver for data-driven flow definitions */
  flowResolver: FlowResolver;
  /** Trade context for data-driven behavior */
  tradeContext: TradeContext | null = null;
  /** Tracks fields being corrected — supports multi-field corrections at confirmation.
   *  When captureField re-enters final_confirmation, these are joined and passed
   *  to enterConfirmation so the prompt builder shows a short re-confirm. */
  private pendingCorrectionFields: string[] = [];

  constructor(sessionId: string, tradeContext?: TradeContext | null) {
    this.sessionId = sessionId;
    this.state = createInitialState(sessionId);
    this.tradeContext = tradeContext ?? null;

    // Initialize FlowResolver from trade context if available
    this.flowResolver = new FlowResolver(
      tradeContext?.flowSteps ?? null,
      tradeContext ?? null
    );

    logger.info('constructor', 'Orchestration engine initialized', {
      sessionId,
      initialStep: this.state.step,
      hasTradeContext: !!tradeContext,
      resolvedTrade: tradeContext?.resolvedTrade?.name || null,
    });
  }

  // ============================================
  // State Access
  // ============================================

  /**
   * Get current state (immutable copy)
   */
  getState(): OrchestrationState {
    return cloneState(this.state);
  }

  /**
   * Get current step
   */
  getCurrentStep(): Step {
    return this.state.step;
  }

  /**
   * Get current intent
   */
  getIntent(): Intent {
    return this.state.intent;
  }

  /**
   * Check if flow is complete
   */
  isFlowComplete(): boolean {
    return this.state.flowComplete;
  }

  /**
   * Check if call should end
   */
  shouldEndCall(): boolean {
    return this.state.shouldEndCall;
  }

  /**
   * Check if escalation is needed
   */
  needsEscalation(): boolean {
    return this.state.needsEscalation;
  }

  /**
   * Check if the current step has a pending action that should auto-execute.
   * WRITE actions (create_job) require isConfirmed().
   */
  getPendingAction(): { type: string; params: Record<string, any> } | null {
    if (!currentStepRequiresAction(this.state, this.flowResolver)) return null;

    const actionParams = getActionParams(this.state, this.flowResolver);
    if (!actionParams) return null;

    // Write actions (create_job) need confirmation
    if (isConfirmed(this.state)) {
      return { type: actionParams.actionType, params: actionParams.params };
    }

    return null;
  }

  // ============================================
  // Turn Processing (Main Entry Point)
  // ============================================

  /**
   * Process a user turn
   * This is the main entry point called after each user utterance
   */
  processTurn(input: UserInput): TurnResult {
    logger.info('processTurn', 'Processing user turn', {
      sessionId: this.sessionId,
      currentStep: this.state.step,
      intent: this.state.intent,
      transcript: input.transcript?.substring(0, 100)
    });

    // Clone state for immutability
    let newState = cloneState(this.state);
    newState.turnCount++;

    // Strip verbose internal action data when at offer_additional_help,
    // but keep message and confirmation number for LLM context
    if (newState.step === 'offer_additional_help' && newState.actionResults) {
      newState.actionResults = {
        success: newState.actionResults.success,
        actionType: newState.actionResults.actionType,
        message: newState.actionResults.message,
        confirmationNumber: newState.actionResults.confirmationNumber
      };
    }

    // Step 1: Resolve intent if not locked (uses trade-aware keywords when available)
    if (!newState.intentLocked) {
      newState = resolveIntent(newState, input.transcript, this.tradeContext);

      if (newState.intent !== 'UNKNOWN' && newState.intent !== this.state.intent) {
        logger.info('processTurn', 'Intent detected and locked', {
          sessionId: this.sessionId,
          intent: newState.intent
        });
      }
    }

    // Step 1b: Check for emergency (non-blocking safety warning)
    // Uses trade-specific emergency keywords when available
    if (input.transcript && detectElectricalEmergency(input.transcript, this.tradeContext)) {
      logger.warn('processTurn', 'Electrical emergency detected in transcript', {
        sessionId: this.sessionId,
        transcript: input.transcript.substring(0, 100)
      });
      // Safety message will be injected by the prompt builder or Durable Object
    }

    // Step 2: Process captured data from function calls
    if (input.capturedData) {
      for (const [field, value] of Object.entries(input.capturedData)) {
        if (value !== undefined && value !== null) {
          newState = processCapturedData(newState, field as keyof CollectedData, value);

          logger.info('processTurn', 'Data captured and validated', {
            sessionId: this.sessionId,
            field,
            valid: !newState.validationErrors[field]
          });
        }
      }
    }

    // Step 3: Check for escalation conditions
    if (hasExceededRetries(newState)) {
      newState.needsEscalation = true;
      newState.escalationReason = 'Repeated validation failures';

      logger.warn('processTurn', 'Escalation triggered', {
        sessionId: this.sessionId,
        reason: newState.escalationReason
      });
    }

    // Step 4: Determine next step
    const { step, definition, question, simplify, shouldEscalate } = getNextRequiredStep(newState, this.flowResolver);
    newState.step = step;
    newState.lastQuestionAsked = question;

    if (shouldEscalate) {
      newState.needsEscalation = true;
    }

    // Step 5: Check if we need to enter confirmation
    const confirmSteps: Step[] = ['final_confirmation', 'confirm_reschedule', 'confirm_cancel'];
    if (confirmSteps.includes(step) && !isPending(newState) && !isConfirmed(newState)) {
      newState = enterConfirmation(newState);
    }

    // Step 6: Determine if there's a pending action
    // Write actions (create_job) require isConfirmed().
    let pendingAction: TurnResult['pendingAction'];
    if (currentStepRequiresAction(newState, this.flowResolver)) {
      const actionParams = getActionParams(newState, this.flowResolver);
      if (actionParams && isConfirmed(newState)) {
        pendingAction = {
          type: actionParams.actionType as any,
          params: actionParams.params
        };

        logger.info('processTurn', 'Action pending', {
          sessionId: this.sessionId,
          actionType: actionParams.actionType
        });
      }
    }

    // Step 7: Build LLM instructions
    const llmInstructions = this.buildLLMInstructions(newState, definition, simplify);

    // Update internal state
    this.state = newState;

    const result: TurnResult = {
      state: cloneState(newState),
      nextStep: step,
      question,
      simplifyLanguage: simplify,
      actionExecuted: false,
      pendingAction,
      llmInstructions
    };

    logger.info('processTurn', 'Turn processed', {
      sessionId: this.sessionId,
      nextStep: step,
      hasPendingAction: !!pendingAction,
      flowComplete: newState.flowComplete
    });

    return result;
  }

  // ============================================
  // Action Execution
  // ============================================

  /**
   * Record action result
   * Called after a create_job action is executed
   */
  recordActionResult(success: boolean, result: any): TurnResult {
    logger.info('recordActionResult', 'Recording action result', {
      sessionId: this.sessionId,
      step: this.state.step,
      success
    });

    let newState = processActionResult(this.state, success, result, this.flowResolver);

    // If action was successful, advance to the appropriate post-action step
    if (success) {
      if (newState.intent === 'MANAGE_APPOINTMENT') {
        newState.step = 'appointment_post_action';
      } else {
        newState.step = 'offer_additional_help';
      }
    }

    this.state = newState;

    // Get next step
    const { step, definition, question, simplify } = getNextRequiredStep(newState, this.flowResolver);

    return {
      state: cloneState(newState),
      nextStep: step,
      question,
      simplifyLanguage: simplify,
      actionExecuted: true,
      llmInstructions: this.buildLLMInstructions(newState, definition, simplify)
    };
  }

  /**
   * Record availability lookup results
   * Advances to slot_selection step
   */
  recordLookupResult(
    type: 'availability' | 'reschedule_availability',
    results: AvailableSlot[]
  ): void {
    logger.info('recordLookupResult', 'Recording lookup results', {
      sessionId: this.sessionId,
      type,
      count: results.length,
      currentStep: this.state.step
    });

    const newState = cloneState(this.state);

    if (type === 'reschedule_availability') {
      // Store in reschedule-specific slots (merge with existing)
      if (results.length > 0) {
        const existing = newState.collectedData.reschedule_available_slots || [];
        newState.collectedData.reschedule_available_slots = mergeSlots(existing, results);
        newState.lastSlotQueryEmpty = false;
      } else if (newState.collectedData.reschedule_available_slots?.length) {
        newState.lastSlotQueryEmpty = true;
      } else {
        newState.collectedData.reschedule_available_slots = results;
        newState.lastSlotQueryEmpty = false;
      }

      // Advance to reschedule_slot_selection
      newState.step = 'reschedule_slot_selection';
    } else {
      // Original availability flow (merge with existing slots)
      if (results.length > 0) {
        const existing = newState.collectedData.available_slots || [];
        newState.collectedData.available_slots = mergeSlots(existing, results);
        newState.lastSlotQueryEmpty = false;
      } else if (newState.collectedData.available_slots?.length) {
        newState.lastSlotQueryEmpty = true;
        logger.info('recordLookupResult', 'Preserving existing slots (new query returned 0 results)', {
          sessionId: this.sessionId,
          existingSlotCount: newState.collectedData.available_slots.length
        });
      } else {
        newState.collectedData.available_slots = results;
        newState.lastSlotQueryEmpty = false;
      }

      // Advance to slot_selection step after availability lookup
      if (this.state.step === 'preferred_time' || this.state.step !== 'slot_selection') {
        newState.step = 'slot_selection';
      }
    }

    this.state = newState;
  }

  // ============================================
  // Data Capture
  // ============================================

  /**
   * Capture a single field of data
   */
  captureField(field: keyof CollectedData, value: any): {
    valid: boolean;
    error?: string;
    calmMessage?: string;
  } {
    logger.info('captureField', 'Capturing field', {
      sessionId: this.sessionId,
      field,
      valueLength: typeof value === 'string' ? value.length : undefined,
      currentStep: this.state.step
    });

    const newState = processCapturedData(this.state, field, value);
    this.state = newState;

    const validationError = newState.validationErrors[field];

    if (validationError) {
      return {
        valid: false,
        error: validationError.error,
        calmMessage: validationError.calmMessage
      };
    }

    // Advance stored step to match calculated next step
    const { step: nextStep } = getNextRequiredStep(this.state, this.flowResolver);

    logger.info('captureField', 'Step advancement', {
      sessionId: this.sessionId,
      field,
      previousStep: this.state.step,
      nextStep
    });

    this.state.step = nextStep;

    // If we advanced to a confirmation step, enter confirmation mode
    const confirmSteps: Step[] = ['final_confirmation', 'confirm_reschedule', 'confirm_cancel'];
    if (confirmSteps.includes(nextStep) && !isPending(this.state) && !isConfirmed(this.state)) {
      // Pass corrected fields so prompt builder shows short re-confirm instead of full summary
      const correctedFields = this.pendingCorrectionFields.length > 0
        ? this.pendingCorrectionFields.join(',')
        : undefined;
      this.pendingCorrectionFields = []; // Consume
      this.state = enterConfirmation(this.state, correctedFields);
    } else {
      this.pendingCorrectionFields = []; // Clear if not going to confirmation
    }

    return { valid: true };
  }

  /**
   * Get retry count for a field
   */
  getRetryCount(field: string): number {
    return this.state.retryCountByField[field] || 0;
  }

  /**
   * Clear a field (for corrections)
   */
  clearField(field: keyof CollectedData): void {
    const newState = cloneState(this.state);
    (newState.collectedData as any)[field] = undefined;
    delete newState.validationErrors[field];
    delete newState.retryCountByField[field];
    this.state = newState;
  }

  /**
   * Request correction of a previously captured field.
   * Clears the field, clears downstream dependent fields, and rolls
   * back the step to where that field is collected.
   */
  requestCorrection(field: string): {
    success: boolean;
    rolledBackToStep: Step;
    clearedFields: string[];
  } {
    logger.info('requestCorrection', 'Correction requested', {
      sessionId: this.sessionId,
      field,
      currentStep: this.state.step
    });

    const targetStep = getStepAfterCorrection(field, this.state.intent);

    let newState = clearDownstreamFields(this.state, field);
    newState = goBackToStep(newState, targetStep);

    delete newState.retryCountByField[field];
    delete newState.validationErrors[field];

    this.state = newState;
    // Track which field is being corrected — if captureField succeeds and
    // re-enters final_confirmation, the prompt builder shows a short
    // "updated X, shall I go ahead?" instead of re-reading the full summary.
    this.pendingCorrectionFields.push(field);

    logger.info('requestCorrection', 'Correction applied', {
      sessionId: this.sessionId,
      field,
      rolledBackToStep: targetStep
    });

    return {
      success: true,
      rolledBackToStep: targetStep,
      clearedFields: [field]
    };
  }

  /**
   * Store an additional question asked by customer during offer_additional_help
   * These are logged for service manager review
   */
  storeAdditionalQuestion(question: string, topic: string): void {
    const newState = cloneState(this.state);

    if (!newState.collectedData.additional_questions) {
      newState.collectedData.additional_questions = [];
    }

    newState.collectedData.additional_questions.push({
      question,
      topic,
      answered: true,
      timestamp: new Date().toISOString()
    });

    this.state = newState;

    logger.info('storeAdditionalQuestion', 'Additional question stored', {
      sessionId: this.sessionId,
      question,
      topic,
      totalQuestions: newState.collectedData.additional_questions.length
    });
  }

  // ============================================
  // Appointment Management
  // ============================================

  /**
   * Set the appointment sub-action (lookup/reschedule/cancel).
   * Can be detected from greeting or asked explicitly.
   */
  setAppointmentAction(action: AppointmentAction): void {
    logger.info('setAppointmentAction', 'Setting appointment action', {
      sessionId: this.sessionId,
      action
    });

    const newState = cloneState(this.state);
    newState.appointmentAction = action;
    // NOTE: Do NOT set collectedData.appointment_action here.
    // Only captureField() should set it — this separates the routing signal
    // (appointmentAction) from step-completion signal (collectedData).
    // Setting it here caused the appointment_action step to be incorrectly
    // skipped when action was set early from greeting.
    this.state = newState;
  }

  /**
   * Record appointment lookup results.
   * 0 results → stays at current step with error message
   * 1 result → auto-selects and advances past appointment_select
   * N results → advances to appointment_select
   */
  recordAppointmentLookup(appointments: AppointmentSummary[]): TurnResult {
    logger.info('recordAppointmentLookup', 'Recording appointment lookup', {
      sessionId: this.sessionId,
      count: appointments.length
    });

    const newState = cloneState(this.state);
    newState.collectedData.customer_appointments = appointments;

    if (appointments.length === 0) {
      // No appointments found — stay at current step
      newState.actionResults = {
        success: false,
        actionType: 'lookup_appointments',
        message: 'No upcoming appointments found for this phone number.',
        error: 'no_appointments'
      };
    } else if (appointments.length === 1) {
      // Auto-select the single appointment
      newState.collectedData.selected_appointment = appointments[0];
      newState.step = 'appointment_action';
      logger.info('recordAppointmentLookup', 'Auto-selected single appointment', {
        sessionId: this.sessionId,
        jobId: appointments[0].jobId
      });
    } else {
      // Multiple appointments — advance to selection
      newState.step = 'appointment_select';
    }

    this.state = newState;

    const { step, definition, question, simplify } = getNextRequiredStep(newState, this.flowResolver);

    return {
      state: cloneState(newState),
      nextStep: step,
      question,
      simplifyLanguage: simplify,
      actionExecuted: true,
      llmInstructions: this.buildLLMInstructions(newState, definition, simplify)
    };
  }

  // ============================================
  // Intent Management
  // ============================================

  /**
   * Switch intent mid-conversation (e.g., from BOOK_JOB to MANAGE_APPOINTMENT).
   * Preserves collected data fields that are still relevant.
   */
  switchIntent(newIntent: Intent): { previousIntent: Intent; nextStep: Step; preservedFields: string[] } {
    const previousIntent = this.state.intent;
    const preservedFields = Object.keys(this.state.collectedData).filter(k => {
      const v = (this.state.collectedData as any)[k];
      return v !== undefined && v !== null && v !== '';
    });

    this.setIntent(newIntent, true);
    const nextStep = this.getCurrentStep();

    logger.info('switchIntent', 'Intent switched', {
      sessionId: this.sessionId,
      previousIntent,
      newIntent,
      nextStep,
      preservedFields
    });

    return { previousIntent, nextStep, preservedFields };
  }

  /**
   * Force set intent (for cases where backend determines intent)
   */
  setIntent(intent: Intent, lock: boolean = true): void {
    logger.info('setIntent', 'Setting intent', {
      sessionId: this.sessionId,
      intent,
      lock
    });

    const newState = cloneState(this.state);
    newState.intent = intent;
    newState.intentLocked = lock;

    // Update step to first step of new flow (uses FlowResolver for data-driven flows)
    const flow = this.flowResolver.getFlowForIntent(intent);
    if (flow.length > 0) {
      newState.step = flow[0];
    }

    this.state = newState;
  }

  // ============================================
  // Confirmation Management
  // ============================================

  /**
   * Enter confirmation state manually
   */
  requestConfirmation(): string {
    const newState = enterConfirmation(this.state);
    this.state = newState;
    return newState.confirmation.summary || '';
  }

  /**
   * Check if in confirmation state
   */
  isAwaitingConfirmation(): boolean {
    return isPending(this.state);
  }

  /**
   * Check if confirmation was received
   */
  hasConfirmation(): boolean {
    return isConfirmed(this.state);
  }

  /**
   * Process confirmation response from LLM function call
   * This is more reliable than transcript pattern matching
   */
  processConfirmationFromLLM(
    response: 'yes' | 'no' | 'correction' | 'unclear',
    correctedField?: string
  ): void {
    if (!isPending(this.state)) {
      logger.warn('processConfirmationFromLLM', 'Not in pending confirmation state', {
        sessionId: this.sessionId,
        currentStep: this.state.step,
        response
      });
      return;
    }

    const newState = cloneState(this.state);
    newState.confirmation.response = response;

    switch (response) {
      case 'yes':
        newState.confirmation.pending = false;
        logger.info('processConfirmationFromLLM', 'Confirmation received via LLM', {
          sessionId: this.sessionId
        });
        break;

      case 'no':
      case 'correction':
        newState.confirmation.pending = false;
        if (correctedField) {
          newState.confirmation.correctedField = correctedField;
        }
        logger.info('processConfirmationFromLLM', 'Rejection/correction received via LLM', {
          sessionId: this.sessionId,
          correctedField
        });
        break;

      case 'unclear':
        logger.info('processConfirmationFromLLM', 'Unclear response - still pending', {
          sessionId: this.sessionId
        });
        break;
    }

    this.state = newState;
  }

  // ============================================
  // Flow Control
  // ============================================

  /**
   * Mark flow as complete
   */
  completeFlow(): void {
    const newState = cloneState(this.state);
    newState.flowComplete = true;
    newState.step = 'end_call';
    this.state = newState;
  }

  /**
   * Request end call
   */
  requestEndCall(reason: OrchestrationState['endCallReason'] = 'completed'): void {
    const newState = cloneState(this.state);
    newState.shouldEndCall = true;
    newState.endCallReason = reason;
    this.state = newState;
  }

  /**
   * Request human escalation
   */
  requestEscalation(reason: string): void {
    const newState = cloneState(this.state);
    newState.needsEscalation = true;
    newState.escalationReason = reason;
    newState.step = 'escalate';
    this.state = newState;
  }

  /**
   * Set trade and organization service IDs in state
   * Called when ServiceMatchingService resolves a trade from customer text
   */
  setTradeId(tradeId: number, organizationServiceId?: number): void {
    const newState = cloneState(this.state);
    newState.tradeId = tradeId;
    if (organizationServiceId) {
      newState.organizationServiceId = organizationServiceId;
    }
    this.state = newState;
    logger.info('setTradeId', 'Trade ID set in orchestration state', {
      sessionId: this.sessionId,
      tradeId,
      organizationServiceId,
    });
  }

  /**
   * Go to a specific step (for error recovery or flow advancement)
   */
  goToStep(step: Step): void {
    let newState = cloneState(this.state);
    newState.previousStep = newState.step;
    newState.step = step;

    const confirmSteps: Step[] = ['final_confirmation', 'confirm_reschedule', 'confirm_cancel'];

    // Clear stale confirmation state when navigating away from confirmation step
    if (!confirmSteps.includes(step) && !isConfirmed(newState)) {
      newState.confirmation = { pending: false };
    }

    // If going to a confirmation step, enter confirmation state
    if (confirmSteps.includes(step) && !isPending(newState) && !isConfirmed(newState)) {
      newState = enterConfirmation(newState);
      logger.info('goToStep', 'Entered confirmation state', {
        sessionId: this.sessionId,
        step,
        summary: newState.confirmation.summary?.substring(0, 100)
      });
    }

    this.state = newState;
  }

  // ============================================
  // Prompt Building
  // ============================================

  /**
   * Build prompt for current state
   */
  buildCurrentPrompt(emotionalContext?: PromptContext['emotionalContext']): BuiltPrompt {
    const { step, definition, question, simplify } = getNextRequiredStep(this.state, this.flowResolver);

    // Use reschedule slots when in reschedule flow
    const slots = this.state.intent === 'MANAGE_APPOINTMENT' && this.state.appointmentAction === 'reschedule'
      ? (this.state.collectedData.reschedule_available_slots || this.state.collectedData.available_slots)
      : this.state.collectedData.available_slots;

    const context: PromptContext = {
      state: this.state,
      stepDefinition: definition,
      question,
      simplify,
      emotionalContext,
      availableSlots: slots,
      actionResult: this.state.actionResults,
      timezone: this.timezone,
      tradeContext: this.tradeContext
    };

    return buildPrompt(context);
  }

  /**
   * Get the current question to ask
   */
  getCurrentQuestion(): string {
    const { question } = getNextRequiredStep(this.state, this.flowResolver);
    return question;
  }

  /**
   * Build LLM instructions for current state
   */
  private buildLLMInstructions(
    state: OrchestrationState,
    definition: any,
    simplify: boolean
  ): string[] {
    const instructions: string[] = [];

    // Core instruction
    instructions.push(`Ask: "${definition.questionTemplate}"`);

    // Simplification
    if (simplify) {
      instructions.push('Use simple, short sentences.');
    }

    // Validation hints
    if (definition.validator === 'phone') {
      instructions.push('Require all 10 digits.');
    } else if (definition.validator === 'address') {
      instructions.push('Require full street address with number.');
    }

    // Confirmation hint
    if (definition.isConfirmation) {
      instructions.push('Wait for explicit yes/no.');
    }

    // Intent context
    if (state.intent !== 'UNKNOWN') {
      instructions.push(`Flow: ${state.intent}`);
    }

    return instructions;
  }

  // ============================================
  // Debug / Summary
  // ============================================

  /**
   * Get summary for debugging
   */
  getSummary(): Record<string, any> {
    return {
      sessionId: this.sessionId,
      intent: this.state.intent,
      intentLocked: this.state.intentLocked,
      step: this.state.step,
      turnCount: this.state.turnCount,
      flowComplete: this.state.flowComplete,
      needsEscalation: this.state.needsEscalation,
      confirmationPending: isPending(this.state),
      confirmationReceived: isConfirmed(this.state),
      collectedFields: Object.keys(this.state.collectedData).filter(
        k => (this.state.collectedData as any)[k] !== undefined
      ),
      validationErrors: Object.keys(this.state.validationErrors),
      retryFields: Object.keys(this.state.retryCountByField)
    };
  }

  /**
   * Reset engine (for testing)
   */
  reset(): void {
    this.state = createInitialState(this.sessionId);

    logger.info('reset', 'Orchestration engine reset', {
      sessionId: this.sessionId
    });
  }
}
