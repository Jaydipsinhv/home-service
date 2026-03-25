/**
 * Confirmation Gate
 *
 * Blocks job booking actions until explicit user confirmation.
 * This is a CRITICAL safety mechanism for service booking.
 *
 * RULES:
 * - Generate confirmation summary from state
 * - Ask for explicit confirmation
 * - Wait for YES (never assume)
 * - If NO: identify corrected field, clear downstream fields
 * - Backend blocks actions until confirmation = true
 *
 * Domain: Home Services (multi-trade job booking)
 */

import {
  OrchestrationState,
  CollectedData,
  ConfirmationResponse,
  Intent,
  Step
} from './types.js';
import { detectConfirmation } from './validators.js';
import { buildConfirmationSummary } from './flow-definitions.js';

// ============================================
// Confirmation Summary Generation
// ============================================

/**
 * Generate a full confirmation summary for the current state
 */
export function generateConfirmationSummary(state: OrchestrationState): string {
  const { intent, collectedData } = state;

  const baseSummary = buildConfirmationSummary(intent, collectedData);

  // Add customer name for personalization
  let customerRef = '';
  if (collectedData.first_name) {
    customerRef = `, ${collectedData.first_name}`;
  }

  return `Let me confirm${customerRef}. ${baseSummary} Is that correct?`;
}

/**
 * Generate detailed confirmation for BOOK_JOB flow
 */
export function generateJobBookingConfirmation(collectedData: CollectedData): string {
  const parts: string[] = [];

  // Service type
  if (collectedData.service_type) {
    parts.push(`Service: ${collectedData.service_type}`);
  }

  // Service address
  if (collectedData.service_address) {
    parts.push(`At ${collectedData.service_address}`);
  }

  // Slot details
  if (collectedData.selected_slot) {
    const slot = collectedData.selected_slot;
    parts.push(`Scheduled for ${slot.displayDate} at ${slot.time}`);
  }

  // Customer identity
  const name = [collectedData.first_name, collectedData.last_name].filter(Boolean).join(' ');
  if (name) {
    parts.push(`For ${name}`);
  }

  if (collectedData.phone) {
    const formattedPhone = formatPhone(collectedData.phone);
    parts.push(`We'll reach you at ${formattedPhone}`);
  }

  return `${parts.join('. ')}. Is all of this correct?`;
}

// ============================================
// Confirmation State Management
// ============================================

/**
 * Enter confirmation pending state.
 * @param lastCorrectedField - If re-entering after a correction, which field was changed.
 *   The prompt builder uses this to show a shorter re-confirmation instead of full summary re-read.
 */
export function enterConfirmation(state: OrchestrationState, lastCorrectedField?: string): OrchestrationState {
  const summary = generateConfirmationSummary(state);

  // Determine which confirmation step to use based on intent + action
  let confirmStep: Step = 'final_confirmation';
  if (state.intent === 'MANAGE_APPOINTMENT') {
    if (state.appointmentAction === 'reschedule') confirmStep = 'confirm_reschedule';
    else if (state.appointmentAction === 'cancel') confirmStep = 'confirm_cancel';
  }

  return {
    ...state,
    confirmation: {
      pending: true,
      summary,
      response: undefined,
      correctedField: lastCorrectedField
    },
    step: confirmStep,
    lastQuestionAsked: summary,
    lastUpdated: new Date().toISOString()
  };
}

/**
 * Process confirmation response from user
 */
export function processConfirmationResponse(
  state: OrchestrationState,
  transcript: string
): OrchestrationState {
  if (!state.confirmation.pending) {
    return state;
  }

  const response = detectConfirmation(transcript);

  const newState = {
    ...state,
    confirmation: {
      ...state.confirmation,
      response
    },
    lastUpdated: new Date().toISOString()
  };

  switch (response) {
    case 'yes':
      newState.confirmation.pending = false;
      break;

    case 'no':
      newState.confirmation.pending = false;
      break;

    case 'correction':
      // Field detection is handled by the LLM via request_data_correction function call.
      // Don't attempt regex-based detection here — it's unreliable.
      newState.confirmation.pending = false;
      break;

    case 'unclear':
      // Need to ask again
      break;
  }

  return newState;
}

/**
 * Check if confirmation was successful
 */
export function isConfirmed(state: OrchestrationState): boolean {
  return state.confirmation.response === 'yes' && !state.confirmation.pending;
}

/**
 * Check if confirmation was rejected
 */
export function isRejected(state: OrchestrationState): boolean {
  return (state.confirmation.response === 'no' ||
          state.confirmation.response === 'correction') &&
         !state.confirmation.pending;
}

/**
 * Check if confirmation is still pending
 */
export function isPending(state: OrchestrationState): boolean {
  return state.confirmation.pending;
}

// ============================================
// Correction Handling
// ============================================

/**
 * Detect which field the user is correcting
 */
function detectCorrectedField(
  transcript: string,
  collectedData: CollectedData
): string | undefined {
  const normalized = transcript.toLowerCase();

  // Check for field-specific corrections
  const fieldIndicators: Record<string, string[]> = {
    'first_name': ['first name', 'my name', "name isn't", "name is not"],
    'last_name': ['last name', 'surname', 'family name'],
    'phone': ['phone', 'number', 'call me'],
    'service_type': ['service', 'type of service', 'the work', 'service type'],
    'problem_description': ['problem', 'issue', 'description'],
    'service_address': ['address', 'location', 'street', 'where'],
    'selected_slot': ['time', 'date', 'day', 'when', 'schedule']
  };

  for (const [field, indicators] of Object.entries(fieldIndicators)) {
    for (const indicator of indicators) {
      if (normalized.includes(indicator)) {
        return field;
      }
    }
  }

  // If no specific field detected, check for value corrections
  if (collectedData.first_name &&
      !normalized.includes(collectedData.first_name.toLowerCase())) {
    const words = normalized.split(/\s+/);
    for (const word of words) {
      if (word.length > 2 && /^[a-z]+$/.test(word)) {
        if (word !== collectedData.first_name.toLowerCase() &&
            word !== collectedData.last_name?.toLowerCase()) {
          return 'first_name';
        }
      }
    }
  }

  return undefined;
}

/**
 * Clear fields that depend on the corrected field
 */
export function clearDownstreamFields(
  state: OrchestrationState,
  correctedField: string
): OrchestrationState {
  const newState = {
    ...state,
    collectedData: { ...state.collectedData },
    retryCountByField: { ...state.retryCountByField },
    validationErrors: { ...state.validationErrors },
    lastUpdated: new Date().toISOString()
  };

  // Define field dependencies
  const dependencyMap: Record<string, string[]> = {
    'first_name': [],
    'last_name': [],
    'phone': [],
    'service_type': [],
    'problem_description': [],
    'service_address': [],
    'preferred_time': ['available_slots', 'selected_slot'],
    'selected_slot': []
  };

  // Clear the corrected field and its validation/retry state
  (newState.collectedData as any)[correctedField] = undefined;
  delete newState.retryCountByField[correctedField];
  delete newState.validationErrors[correctedField];

  // Clear downstream fields and their validation/retry state
  const downstream = dependencyMap[correctedField] || [];
  for (const field of downstream) {
    (newState.collectedData as any)[field] = undefined;
    delete newState.retryCountByField[field];
    delete newState.validationErrors[field];
  }

  // Reset confirmation state
  newState.confirmation = { pending: false };

  return newState;
}

/**
 * Get the step to return to after a correction
 */
export function getStepAfterCorrection(
  correctedField: string | undefined,
  intent: Intent
): Step {
  if (!correctedField) {
    // Unknown correction - go back to first service field
    return 'service_type';
  }

  // Map field to step
  const fieldToStep: Record<string, Step> = {
    'first_name': 'first_name',
    'last_name': 'last_name',
    'phone': 'phone',
    'service_type': 'service_type',
    'problem_description': 'problem_description',
    'service_address': 'service_address',
    'preferred_time': 'preferred_time',
    'selected_slot': 'slot_selection'
  };

  return fieldToStep[correctedField] || 'service_type';
}

// ============================================
// Re-confirmation Messages
// ============================================

/**
 * Get message when confirmation was unclear
 */
export function getUnclearConfirmationMessage(): string {
  return 'I want to make sure I have this right. Is everything I mentioned correct?';
}

/**
 * Get message when user said no but didn't specify what's wrong
 */
export function getWhatToCorrectMessage(): string {
  return 'No problem! What would you like to change?';
}

/**
 * Get message when we detected a correction
 */
export function getCorrectionAcknowledgmentMessage(field: string): string {
  const fieldNames: Record<string, string> = {
    'first_name': 'first name',
    'last_name': 'last name',
    'phone': 'phone number',
    'service_type': 'service type',
    'problem_description': 'problem description',
    'service_address': 'service address',
    'selected_slot': 'service time'
  };

  const fieldName = fieldNames[field] || field;
  return `Let me update the ${fieldName}. Could you tell me the correct information?`;
}

// ============================================
// Utilities
// ============================================

/**
 * Format phone number for display
 */
function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return phone;
}

/**
 * Check if action should be blocked due to pending confirmation
 */
export function shouldBlockAction(state: OrchestrationState): boolean {
  // Action steps require confirmation first
  const actionSteps = ['create_job', 'execute_reschedule', 'execute_cancel'];

  if (actionSteps.includes(state.step)) {
    return !isConfirmed(state);
  }

  return false;
}

/**
 * Get action blocking message
 */
export function getActionBlockedMessage(): string {
  return 'Before I proceed, I need to confirm the details with you. Is everything correct?';
}
