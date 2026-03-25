/**
 * Template Interpolator
 *
 * {{variable}} replacement + simple conditional blocks for prompt templates.
 * Variables are built from TradeContext + OrchestrationState + runtime data.
 *
 * Template variables (TradeContext):
 *   {{agent_name}}             — from agent config or "Alex"
 *   {{company_name}}           — from organizations.name
 *   {{trade_name}}             — from trades.name ("Electrical", "Plumbing")
 *   {{service_examples}}       — auto-generated from org's active services
 *   {{service_examples_short}} — short list (first 5) for questions
 *   {{service_keywords}}       — match keywords for service detection
 *   {{safety_rules}}           — from trades.safety_rules JSON
 *   {{available_trades_list}}  — for trade_selection step
 *
 * Template variables (State / collected data):
 *   {{first_name}}, {{last_name}}, {{customer_name}}
 *   {{phone}}, {{phone_formatted}}
 *   {{service_type}}, {{problem_description}}
 *   {{service_address}}, {{preferred_time}}
 *   {{selected_slot_date}}, {{selected_slot_time}}, {{selected_slot_display}}
 *
 * Template variables (Runtime):
 *   {{time_greeting}}          — "Good morning" / "Good afternoon" / "Good evening"
 *   {{confirmation_summary}}   — computed from collected data
 *   {{available_slots_list}}   — formatted slot list for presentation
 *   {{slot_count}}             — number of available slots
 *   {{validation_error}}, {{validation_calm_message}}, {{retry_count}}
 *   {{action_success}}, {{confirmation_number}}, {{action_error}}
 *   {{corrected_field}}, {{corrected_field_label}}
 *
 * Conditional blocks:
 *   {{#if variable}}...{{/if}}       — include block if variable is truthy/non-empty
 *   {{#unless variable}}...{{/unless}} — include block if variable is falsy/empty
 */

import type { TradeContext } from '../services/trade-context.service.js';
import type { OrchestrationState, AvailableSlot } from './types.js';

// ============================================
// Template Interpolation
// ============================================

/**
 * Interpolate {{variable}} placeholders and conditional blocks in a template string.
 * Processes conditionals first, then variable substitution.
 */
export function interpolateTemplate(
  template: string,
  variables: Record<string, string>
): string {
  // 1. Process {{#if var}}...{{/if}} blocks
  let result = template.replace(
    /\{\{#if\s+(\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g,
    (_match, key, content) => {
      return variables[key] && variables[key].length > 0 ? content : '';
    }
  );

  // 2. Process {{#unless var}}...{{/unless}} blocks
  result = result.replace(
    /\{\{#unless\s+(\w+)\}\}([\s\S]*?)\{\{\/unless\}\}/g,
    (_match, key, content) => {
      return !variables[key] || variables[key].length === 0 ? content : '';
    }
  );

  // 3. Replace {{variable}} placeholders
  result = result.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return variables[key] !== undefined ? variables[key] : match;
  });

  // 4. Clean up empty lines left by removed conditional blocks
  result = result.replace(/\n{3,}/g, '\n\n');

  return result.trim();
}

// ============================================
// Variable Building
// ============================================

/**
 * Runtime data passed to buildTemplateVariables
 */
export interface TemplateRuntimeData {
  timeGreeting?: string;
  confirmationSummary?: string;
  collectedData?: Record<string, any>;
  state?: OrchestrationState;
  validationError?: {
    field: string;
    error: string;
    calmMessage: string;
    retryCount: number;
  };
  availableSlots?: AvailableSlot[];
  actionResult?: {
    success: boolean;
    confirmationNumber?: string;
    error?: string;
  };
}

/**
 * Build template variables from TradeContext and runtime data
 */
export function buildTemplateVariables(
  tradeContext: TradeContext | null,
  runtimeData?: TemplateRuntimeData
): Record<string, string> {
  const vars: Record<string, string> = {};

  // ---- TradeContext variables ----
  if (tradeContext) {
    vars.agent_name = tradeContext.agentName;
    vars.company_name = tradeContext.companyName;

    // Trade info (resolved trade)
    if (tradeContext.resolvedTrade) {
      vars.trade_name = tradeContext.resolvedTrade.name;
      vars.trade_slug = tradeContext.resolvedTrade.slug;
    } else {
      vars.trade_name = 'home services';
      vars.trade_slug = '';
    }

    // Service examples
    if (tradeContext.services.length > 0) {
      const names = tradeContext.services.map(s => s.name);
      vars.service_examples = names.join(', ');
      vars.service_examples_short = names.slice(0, 5).join(', ');
    } else {
      vars.service_examples = '';
      vars.service_examples_short = '';
    }

    // Service keywords
    if (tradeContext.serviceKeywords.length > 0) {
      vars.service_keywords = tradeContext.serviceKeywords.join(', ');
    } else {
      vars.service_keywords = '';
    }

    // Safety rules
    if (tradeContext.safetyRules.length > 0) {
      vars.safety_rules = tradeContext.safetyRules.join('\n');
    } else {
      vars.safety_rules = '';
    }

    // Available trades list (for trade_selection step)
    if (tradeContext.availableTrades.length > 0) {
      vars.available_trades_list = tradeContext.availableTrades
        .map(t => t.name)
        .join(', ');
    } else {
      vars.available_trades_list = '';
    }
  } else {
    // Defaults when no trade context
    vars.agent_name = 'Alex';
    vars.company_name = 'Home Services';
    vars.trade_name = 'home services';
    vars.trade_slug = '';
    vars.service_examples = '';
    vars.service_examples_short = '';
    vars.service_keywords = '';
    vars.safety_rules = '';
    vars.available_trades_list = '';
  }

  // ---- Runtime data ----
  if (runtimeData?.timeGreeting) {
    vars.time_greeting = runtimeData.timeGreeting;
  }
  if (runtimeData?.confirmationSummary) {
    vars.confirmation_summary = runtimeData.confirmationSummary;
  }

  // ---- State-derived variables (collected data) ----
  const state = runtimeData?.state;
  if (state) {
    const cd = state.collectedData;

    // Customer identity
    vars.first_name = cd.first_name || '';
    vars.last_name = cd.last_name || '';
    vars.customer_name = [cd.first_name, cd.last_name].filter(Boolean).join(' ');

    // Phone
    vars.phone = cd.phone || '';
    vars.phone_formatted = cd.phone ? formatPhoneDisplay(cd.phone) : '';

    // Service info
    vars.service_type = cd.service_type || '';
    vars.problem_description = cd.problem_description || '';

    // Location
    vars.service_address = cd.service_address || '';

    // Scheduling
    vars.preferred_time = cd.preferred_time || '';

    // Selected slot
    if (cd.selected_slot) {
      vars.selected_slot_date = cd.selected_slot.displayDate || cd.selected_slot.date || '';
      vars.selected_slot_time = cd.selected_slot.time || '';
      vars.selected_slot_display = `${cd.selected_slot.displayDate || ''} at ${cd.selected_slot.time || ''}`.trim();
    } else {
      vars.selected_slot_date = '';
      vars.selected_slot_time = '';
      vars.selected_slot_display = '';
    }

    // Confirmation correction tracking
    vars.corrected_field = state.confirmation?.correctedField || '';
    vars.corrected_field_label = state.confirmation?.correctedField
      ? formatFieldLabel(state.confirmation.correctedField)
      : '';

    // Appointment management variables
    vars.appointment_action = state.appointmentAction || '';

    if (cd.customer_appointments && cd.customer_appointments.length > 0) {
      vars.appointment_count = String(cd.customer_appointments.length);
      vars.available_appointments_list = cd.customer_appointments
        .map((a, i) => `${i + 1}. ${a.serviceType} — ${a.displayDate} at ${a.displayTime} at ${a.serviceAddress} (${a.confirmationNumber})`)
        .join('\n');
    } else {
      vars.appointment_count = '0';
      vars.available_appointments_list = '';
    }

    if (cd.selected_appointment) {
      vars.appointment_service_type = cd.selected_appointment.serviceType;
      vars.appointment_date = cd.selected_appointment.displayDate;
      vars.appointment_time = cd.selected_appointment.displayTime;
      vars.appointment_confirmation = cd.selected_appointment.confirmationNumber;
      vars.appointment_address = cd.selected_appointment.serviceAddress;
      // Original date/time for reschedule confirmation
      vars.original_date = cd.selected_appointment.displayDate;
      vars.original_time = cd.selected_appointment.displayTime;
    } else {
      vars.appointment_service_type = '';
      vars.appointment_date = '';
      vars.appointment_time = '';
      vars.appointment_confirmation = '';
      vars.appointment_address = '';
      vars.original_date = '';
      vars.original_time = '';
    }

    if (cd.reschedule_selected_slot) {
      vars.new_date = cd.reschedule_selected_slot.displayDate || '';
      vars.new_time = cd.reschedule_selected_slot.time || '';
    } else {
      vars.new_date = '';
      vars.new_time = '';
    }
  }

  // ---- Validation error variables ----
  if (runtimeData?.validationError) {
    const ve = runtimeData.validationError;
    vars.validation_error = ve.error;
    vars.validation_calm_message = ve.calmMessage;
    vars.retry_count = String(ve.retryCount);
    vars.validation_field = ve.field;
    vars.validation_field_label = formatFieldLabel(ve.field);
  } else {
    vars.validation_error = '';
    vars.validation_calm_message = '';
    vars.retry_count = '0';
    vars.validation_field = '';
    vars.validation_field_label = '';
  }

  // ---- Available slots ----
  if (runtimeData?.availableSlots && runtimeData.availableSlots.length > 0) {
    const slots = runtimeData.availableSlots;
    vars.slot_count = String(slots.length);
    vars.available_slots_list = slots
      .map((s, i) => `${i + 1}. ${s.displayDate} at ${s.displayTime || s.time}`)
      .join('\n');
  } else {
    vars.slot_count = '0';
    vars.available_slots_list = '';
  }

  // ---- Action result variables ----
  if (runtimeData?.actionResult) {
    const ar = runtimeData.actionResult;
    vars.action_success = ar.success ? 'true' : '';
    vars.confirmation_number = ar.confirmationNumber || '';
    vars.action_error = ar.error || '';
  } else {
    vars.action_success = '';
    vars.confirmation_number = '';
    vars.action_error = '';
  }

  return vars;
}

// ============================================
// Utilities
// ============================================

/**
 * Format phone number for display: 1234567890 → (123) 456-7890
 */
function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return phone;
}

/**
 * Format field name to human-readable label: service_address → service address
 */
function formatFieldLabel(field: string): string {
  const labels: Record<string, string> = {
    'first_name': 'first name',
    'last_name': 'last name',
    'full_name': 'name',
    'phone': 'phone number',
    'service_type': 'service type',
    'problem_description': 'problem description',
    'service_address': 'service address',
    'preferred_time': 'preferred time',
    'selected_slot': 'appointment time'
  };
  return labels[field] || field.replace(/_/g, ' ');
}
