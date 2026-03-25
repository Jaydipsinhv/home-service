/**
 * Flow Definitions
 *
 * Defines the ordered step sequences for each conversation flow.
 * Each flow is a deterministic sequence of steps that the backend
 * controls. The LLM only renders the questions decided here.
 *
 * CORE PRINCIPLE: No step may be skipped accidentally.
 *
 * Domain: Home Services (multi-trade job booking)
 */

import {
  Intent,
  Step,
  StepDefinition,
  BookJobStep,
  ManageAppointmentStep
} from './types.js';
import type { TradeFlowStepRow } from '../../trades/types.js';
import type { TradeContext } from '../services/trade-context.service.js';

// ============================================
// Step Definitions
// ============================================

/**
 * All step definitions with question templates.
 * Question templates use electrical-specific language as fallback defaults.
 * When DB prompt templates are loaded, these are overridden by trade-specific versions.
 */
export const STEP_DEFINITIONS: Record<Step, StepDefinition> = {
  // --- Common Steps ---
  greeting: {
    id: 'greeting',
    questionTemplate: 'Thanks for calling! This is Alex. How can I help you today?',
    skippable: false,
    continuationType: 'brief'
  },

  clarify_intent: {
    id: 'clarify_intent',
    questionTemplate: 'Sure! Are you looking to schedule a repair, installation, or another electrical service?',
    simplifiedQuestion: 'What electrical service do you need?',
    skippable: false,
    maxRetries: 2,
    continuationType: 'brief',
    graceMs: 400
  },

  end_call: {
    id: 'end_call',
    questionTemplate: 'Thanks for calling. Have a great day!',
    skippable: false,
    continuationType: 'brief'
  },

  escalate: {
    id: 'escalate',
    questionTemplate: 'I want to make sure you get the best help. Let me connect you with someone who can assist you further.',
    skippable: false,
    continuationType: 'brief'
  },

  // --- Trade Selection (multi-trade orgs only) ---
  trade_selection: {
    id: 'trade_selection',
    collects: 'selected_trade',
    questionTemplate: 'What type of service do you need today?',
    simplifiedQuestion: 'Which service are you looking for?',
    skippable: true,
    maxRetries: 2,
    continuationType: 'brief',
    graceMs: 400
  },

  // --- Service Information Steps ---
  service_type: {
    id: 'service_type',
    collects: 'service_type',
    questionTemplate: 'What type of electrical service do you need?',
    simplifiedQuestion: 'What electrical work do you need done?',
    skippable: true,
    maxRetries: 2,
    continuationType: 'brief',
    graceMs: 400
  },

  problem_description: {
    id: 'problem_description',
    collects: 'problem_description',
    questionTemplate: 'Can you briefly describe the issue?',
    simplifiedQuestion: 'What is the problem?',
    skippable: true,
    maxRetries: 2,
    continuationType: 'brief',
    graceMs: 400
  },

  // --- Identity Collection Steps ---
  full_name: {
    id: 'full_name',
    collects: ['first_name', 'last_name'],  // Collects both names
    questionTemplate: 'May I have your full name please?',
    simplifiedQuestion: 'What is your name?',
    skippable: true,
    maxRetries: 3,
    validator: 'full_name',
    continuationType: 'brief',
    graceMs: 400
  },

  first_name: {
    id: 'first_name',
    collects: 'first_name',
    questionTemplate: 'May I have your first name please?',
    simplifiedQuestion: 'What is your first name?',
    skippable: true,
    maxRetries: 3,
    validator: 'name',
    continuationType: 'brief',
    graceMs: 400
  },

  last_name: {
    id: 'last_name',
    collects: 'last_name',
    questionTemplate: 'And your last name?',
    simplifiedQuestion: 'What is your last name?',
    skippable: true,
    maxRetries: 3,
    validator: 'name',
    continuationType: 'brief',
    graceMs: 400
  },

  phone: {
    id: 'phone',
    collects: 'phone',
    questionTemplate: 'What is the best phone number to reach you?',
    simplifiedQuestion: 'What is your phone number?',
    skippable: true,
    maxRetries: 4,
    validator: 'phone',
    continuationType: 'brief'
  },

  // --- Service Location Step ---
  service_address: {
    id: 'service_address',
    collects: 'service_address',
    questionTemplate: 'What is the address where you need the service?',
    simplifiedQuestion: 'What is the service address?',
    skippable: true,
    maxRetries: 4,
    validator: 'address',
    continuationType: 'brief'
  },

  // --- Scheduling Steps ---
  preferred_time: {
    id: 'preferred_time',
    collects: 'preferred_time',
    questionTemplate: 'Do you have a preferred day or time for the service?',
    simplifiedQuestion: 'When would you like us to come out?',
    skippable: true,
    maxRetries: 2,
    continuationType: 'brief',
    graceMs: 400
  },

  slot_selection: {
    id: 'slot_selection',
    collects: 'selected_slot',
    questionTemplate: 'Let me check what times are available for you.',
    simplifiedQuestion: 'Which time works best for you?',
    skippable: false,
    maxRetries: 3,
    validator: 'slot',
    continuationType: 'present',
    graceMs: 400
  },

  // --- Confirmation & Action Steps ---
  final_confirmation: {
    id: 'final_confirmation',
    questionTemplate: 'Let me confirm the details. Is everything correct?',
    isConfirmation: true,
    skippable: false,
    maxRetries: 2,
    validator: 'confirmation',
    continuationType: 'present',
    graceMs: 400
  },

  create_job: {
    id: 'create_job',
    questionTemplate: 'I am scheduling your service now.',
    requiresAction: true,
    actionType: 'create_job',
    skippable: false,
    continuationType: 'silent'
  },

  // --- Post-Action Follow-up Step ---
  offer_additional_help: {
    id: 'offer_additional_help',
    collects: 'needs_more_help',
    questionTemplate: 'Is there anything else I can help you with today?',
    simplifiedQuestion: 'Anything else you need help with?',
    skippable: false,
    maxRetries: 2,
    validator: 'confirmation',  // Uses yes/no detection
    continuationType: 'brief',
    graceMs: 400
  },

  // --- MANAGE_APPOINTMENT Steps ---
  appointment_lookup: {
    id: 'appointment_lookup',
    collects: 'customer_appointments',
    questionTemplate: 'I can look that up for you. What is the phone number on your account?',
    simplifiedQuestion: 'What phone number is the appointment under?',
    skippable: false,
    maxRetries: 3,
    continuationType: 'brief'
  },

  appointment_select: {
    id: 'appointment_select',
    collects: 'selected_appointment',
    questionTemplate: 'I found multiple appointments. Which one would you like to manage?',
    simplifiedQuestion: 'Which appointment number?',
    skippable: true,
    maxRetries: 2,
    continuationType: 'present'
  },

  appointment_action: {
    id: 'appointment_action',
    collects: 'appointment_action',
    questionTemplate: 'Would you like to reschedule, cancel, or were you just checking the details?',
    simplifiedQuestion: 'Reschedule, cancel, or just checking?',
    skippable: true,
    maxRetries: 2,
    continuationType: 'brief',
    graceMs: 400
  },

  reschedule_time: {
    id: 'reschedule_time',
    collects: 'preferred_time',
    questionTemplate: 'When would you like to move your appointment to?',
    simplifiedQuestion: 'What day or time works better for you?',
    skippable: true,
    maxRetries: 2,
    continuationType: 'brief',
    graceMs: 400
  },

  reschedule_slot_selection: {
    id: 'reschedule_slot_selection',
    collects: 'reschedule_selected_slot',
    questionTemplate: 'Let me check what times are available.',
    simplifiedQuestion: 'Which time works best for you?',
    skippable: false,
    maxRetries: 3,
    validator: 'slot',
    continuationType: 'present',
    graceMs: 400
  },

  confirm_reschedule: {
    id: 'confirm_reschedule',
    questionTemplate: 'Let me confirm the new time. Does that work for you?',
    isConfirmation: true,
    skippable: false,
    maxRetries: 2,
    validator: 'confirmation',
    continuationType: 'present',
    graceMs: 400
  },

  execute_reschedule: {
    id: 'execute_reschedule',
    questionTemplate: 'I am updating your appointment now.',
    requiresAction: true,
    actionType: 'reschedule_job',
    skippable: false,
    continuationType: 'silent'
  },

  confirm_cancel: {
    id: 'confirm_cancel',
    questionTemplate: 'Just to confirm, you would like to cancel this appointment. Is that correct?',
    isConfirmation: true,
    skippable: false,
    maxRetries: 2,
    validator: 'confirmation',
    continuationType: 'present',
    graceMs: 400
  },

  execute_cancel: {
    id: 'execute_cancel',
    questionTemplate: 'I am cancelling your appointment now.',
    requiresAction: true,
    actionType: 'cancel_job',
    skippable: false,
    continuationType: 'silent'
  },

  appointment_post_action: {
    id: 'appointment_post_action',
    collects: 'needs_more_help',
    questionTemplate: 'Is there anything else I can help you with today?',
    simplifiedQuestion: 'Anything else you need help with?',
    skippable: false,
    maxRetries: 2,
    validator: 'confirmation',
    continuationType: 'brief',
    graceMs: 400
  }
};

// ============================================
// Flow Sequences
// ============================================

/**
 * BOOK_JOB flow - schedule a service visit
 * Order: service_type -> problem_description -> identity -> phone -> address -> scheduling -> confirm -> create_job
 *
 * Note: full_name collects both first_name and last_name in one question.
 * If user only provides first name, the step engine will ask for last_name separately.
 *
 * @deprecated — Kept as fallback. When DB flow steps are loaded,
 * FlowResolver uses trade_flow_steps table instead.
 */
export const BOOK_JOB_FLOW: BookJobStep[] = [
  'service_type',
  'problem_description',
  'full_name',         // Collects full name (both first and last if provided)
  'last_name',         // Fallback: only asked if full_name didn't capture last_name
  'phone',
  'service_address',
  'preferred_time',
  'slot_selection',
  'final_confirmation',
  'create_job',
  'offer_additional_help'  // Ask if customer needs anything else after booking
];

/**
 * MANAGE_APPOINTMENT flow — lookup, reschedule, or cancel an existing appointment
 * Sub-intent-aware skipping: steps for reschedule/cancel branches are skipped
 * when the appointment action doesn't match (handled by step-engine).
 */
export const MANAGE_APPOINTMENT_FLOW: ManageAppointmentStep[] = [
  'appointment_lookup',
  'appointment_select',
  'appointment_action',
  'reschedule_time',
  'reschedule_slot_selection',
  'confirm_reschedule',
  'execute_reschedule',
  'confirm_cancel',
  'execute_cancel',
  'appointment_post_action',
];

// ============================================
// Flow Utilities
// ============================================

/**
 * Get the flow sequence for a given intent
 */
export function getFlowForIntent(intent: Intent): Step[] {
  switch (intent) {
    case 'BOOK_JOB':
      return [...BOOK_JOB_FLOW];
    case 'MANAGE_APPOINTMENT':
      return [...MANAGE_APPOINTMENT_FLOW];
    case 'UNKNOWN':
    default:
      return ['clarify_intent'];
  }
}

/**
 * Get the step definition for a step ID
 */
export function getStepDefinition(stepId: Step): StepDefinition {
  const definition = STEP_DEFINITIONS[stepId];
  if (!definition) {
    throw new Error(`Unknown step: ${stepId}`);
  }
  return definition;
}

/**
 * Get the next step in a flow
 * Returns null if at end of flow
 */
export function getNextStepInFlow(intent: Intent, currentStep: Step): Step | null {
  const flow = getFlowForIntent(intent);
  const currentIndex = flow.indexOf(currentStep as any);

  if (currentIndex === -1) {
    // Current step not in flow - start from beginning
    return flow[0] || null;
  }

  if (currentIndex >= flow.length - 1) {
    // At end of flow
    return null;
  }

  return flow[currentIndex + 1];
}

/**
 * Get the previous step in a flow (for corrections)
 */
export function getPreviousStepInFlow(intent: Intent, currentStep: Step): Step | null {
  const flow = getFlowForIntent(intent);
  const currentIndex = flow.indexOf(currentStep as any);

  if (currentIndex <= 0) {
    return null;
  }

  return flow[currentIndex - 1];
}

/**
 * Check if a step is the final action step in a flow
 */
export function isFinalActionStep(intent: Intent, step: Step): boolean {
  const flow = getFlowForIntent(intent);
  const lastStep = flow[flow.length - 1];
  return step === lastStep && STEP_DEFINITIONS[step]?.requiresAction === true;
}

/**
 * Get all steps in a flow that collect data
 */
export function getDataCollectionSteps(intent: Intent): Step[] {
  const flow = getFlowForIntent(intent);
  return flow.filter(step => {
    const definition = STEP_DEFINITIONS[step];
    return definition?.collects !== undefined;
  });
}

/**
 * Check if all required data is collected for a flow
 */
export function isAllDataCollected(
  intent: Intent,
  collectedData: Record<string, any>
): { complete: boolean; missingFields: string[] } {
  const dataSteps = getDataCollectionSteps(intent);
  const missingFields: string[] = [];

  for (const step of dataSteps) {
    const definition = STEP_DEFINITIONS[step];
    if (!definition?.collects) continue;

    const fields = Array.isArray(definition.collects)
      ? definition.collects
      : [definition.collects];

    for (const field of fields) {
      if (!collectedData[field]) {
        missingFields.push(field);
      }
    }
  }

  return {
    complete: missingFields.length === 0,
    missingFields
  };
}

/**
 * Build confirmation summary for a flow
 *
 * DESIGN: Uses short, separate sentences to create natural TTS pauses.
 * This prevents the "humming sound" issue that occurs with long continuous speech
 * by giving the AI natural breakpoints between details.
 */
export function buildConfirmationSummary(
  intent: Intent,
  collectedData: Record<string, any>
): string {
  // Use separate short sentences - TTS naturally pauses between sentences
  const sentences: string[] = [];

  switch (intent) {
    case 'BOOK_JOB':
      // Sentence 1: Service type
      if (collectedData.service_type) {
        sentences.push(`Service: ${collectedData.service_type}.`);
      }

      // Sentence 2: Service address
      if (collectedData.service_address) {
        sentences.push(`At ${collectedData.service_address}.`);
      }

      // Sentence 3: Service date/time
      if (collectedData.selected_slot) {
        const slot = collectedData.selected_slot;
        sentences.push(`Scheduled for ${slot.displayDate} at ${slot.time}.`);
      }

      // Join with space - each period creates a natural TTS pause
      return sentences.join(' ');

    case 'MANAGE_APPOINTMENT': {
      const appt = collectedData.selected_appointment;
      if (!appt) return '';

      if (collectedData.appointment_action === 'reschedule') {
        // Reschedule: old → new
        sentences.push(`Moving your ${appt.serviceType} appointment.`);
        sentences.push(`From ${appt.displayDate} at ${appt.displayTime}.`);
        if (collectedData.reschedule_selected_slot) {
          const newSlot = collectedData.reschedule_selected_slot;
          sentences.push(`To ${newSlot.displayDate} at ${newSlot.time}.`);
        }
      } else if (collectedData.appointment_action === 'cancel') {
        // Cancel confirmation
        sentences.push(`Cancel your ${appt.serviceType} appointment.`);
        sentences.push(`On ${appt.displayDate} at ${appt.displayTime}.`);
        sentences.push(`At ${appt.serviceAddress}.`);
      }

      return sentences.join(' ');
    }

    default:
      return '';
  }
}

// ============================================
// FlowResolver Class
// ============================================

/**
 * FlowResolver — provides flow sequences and step definitions
 * from either hardcoded data (default) or DB-loaded TradeFlowStepRows.
 *
 * Two modes:
 *   1. new FlowResolver() — uses hardcoded STEP_DEFINITIONS + BOOK_JOB_FLOW
 *   2. new FlowResolver(flowSteps, tradeContext) — uses DB-loaded data
 *      with hardcoded fallback for any missing step definitions
 *
 * Multi-trade: prepends 'trade_selection' step when tradeContext.isSingleTrade === false
 * and tradeContext.resolvedTradeId === null.
 */
export class FlowResolver {
  private stepDefs: Record<string, StepDefinition>;
  private flowMap: Record<string, Step[]>;
  private tradeContext: TradeContext | null;

  /** Expose trade context for callers that need it (e.g., intent clarification questions) */
  getTradeContext(): TradeContext | null {
    return this.tradeContext;
  }

  constructor(flowSteps?: TradeFlowStepRow[] | null, tradeContext?: TradeContext | null) {
    this.tradeContext = tradeContext ?? null;
    this.stepDefs = { ...STEP_DEFINITIONS };
    this.flowMap = {};

    if (flowSteps && flowSteps.length > 0) {
      this.loadFromDB(flowSteps);
    }
  }

  /**
   * Convert DB rows into flow sequences (grouped by intent)
   */
  private loadFromDB(rows: TradeFlowStepRow[]): void {
    // Group rows by intent
    const byIntent = new Map<string, TradeFlowStepRow[]>();
    for (const row of rows) {
      const existing = byIntent.get(row.intent) || [];
      existing.push(row);
      byIntent.set(row.intent, existing);
    }

    // Build flow sequences per intent
    for (const [intent, steps] of byIntent) {
      const sorted = steps.sort((a, b) => a.step_order - b.step_order);
      this.flowMap[intent] = sorted.map(s => s.step_key as Step);

      // Merge DB step config into existing definitions (override only what's specified)
      for (const step of sorted) {
        const existing = this.stepDefs[step.step_key];
        if (existing) {
          // Overlay DB values onto hardcoded definition
          if (step.max_retries !== undefined && step.max_retries !== null) {
            existing.maxRetries = step.max_retries;
          }
          if (step.validator) {
            existing.validator = step.validator as any;
          }
          if (step.continuation_type) {
            existing.continuationType = step.continuation_type as any;
          }
          if (step.grace_ms !== undefined && step.grace_ms !== null) {
            existing.graceMs = step.grace_ms;
          }
          if (step.requires_action) {
            existing.requiresAction = true;
            existing.actionType = step.action_type as any;
          }
        }
      }
    }
  }

  /**
   * Get the flow sequence for a given intent.
   * For multi-trade orgs, prepends trade_selection if trade not yet resolved.
   */
  getFlowForIntent(intent: Intent): Step[] {
    // Try DB-loaded flow first
    const dbFlow = this.flowMap[intent];
    if (dbFlow && dbFlow.length > 0) {
      const flow = [...dbFlow];
      return this.maybeAddTradeSelection(flow);
    }

    // Fall back to hardcoded
    const hardcoded = getFlowForIntent(intent);
    return this.maybeAddTradeSelection(hardcoded);
  }

  /**
   * Prepend trade_selection step for multi-trade orgs where trade is not yet resolved
   */
  private maybeAddTradeSelection(flow: Step[]): Step[] {
    if (
      this.tradeContext &&
      !this.tradeContext.isSingleTrade &&
      this.tradeContext.resolvedTradeId === null &&
      !flow.includes('trade_selection')
    ) {
      return ['trade_selection', ...flow];
    }
    return flow;
  }

  /**
   * Get step definition by ID. Falls back to hardcoded STEP_DEFINITIONS.
   */
  getStepDefinition(stepId: Step): StepDefinition {
    const def = this.stepDefs[stepId];
    if (def) return def;

    // Final fallback
    return getStepDefinition(stepId);
  }

  /**
   * Get the next step in a flow
   */
  getNextStepInFlow(intent: Intent, currentStep: Step): Step | null {
    const flow = this.getFlowForIntent(intent);
    const idx = flow.indexOf(currentStep);
    if (idx === -1) return flow[0] || null;
    if (idx >= flow.length - 1) return null;
    return flow[idx + 1];
  }

  /**
   * Get the previous step in a flow (for corrections)
   */
  getPreviousStepInFlow(intent: Intent, currentStep: Step): Step | null {
    const flow = this.getFlowForIntent(intent);
    const idx = flow.indexOf(currentStep);
    if (idx <= 0) return null;
    return flow[idx - 1];
  }

  /**
   * Build confirmation summary
   */
  buildConfirmationSummary(intent: Intent, collectedData: Record<string, any>): string {
    return buildConfirmationSummary(intent, collectedData);
  }

  /**
   * Check if a step is the final action step in a flow
   */
  isFinalActionStep(intent: Intent, step: Step): boolean {
    const flow = this.getFlowForIntent(intent);
    const lastStep = flow[flow.length - 1];
    const def = this.stepDefs[step];
    return step === lastStep && def?.requiresAction === true;
  }

  /**
   * Get all data collection steps in a flow
   */
  getDataCollectionSteps(intent: Intent): Step[] {
    const flow = this.getFlowForIntent(intent);
    return flow.filter(step => {
      const def = this.stepDefs[step];
      return def?.collects !== undefined;
    });
  }
}
