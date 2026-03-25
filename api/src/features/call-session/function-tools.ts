import { FunctionTool } from './types';
import type { TradeContext } from './services/trade-context.service.js';

/**
 * OpenAI Function Tools - Lean descriptions for token efficiency
 *
 * Domain: Home Services (multi-trade job booking)
 *
 * Functions accept optional TradeContext to customize descriptions
 * for the resolved trade. Falls back to generic text when null.
 */

export function getCaptureCustomerDataTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_customer_data',
    description: `Capture a data field from what the customer ACTUALLY said.

⛔ RULES:
- NEVER assume or invent data - only capture what customer ACTUALLY said`,
    parameters: {
      type: 'object',
      required: ['field', 'value'],
      properties: {
        field: {
          type: 'string',
          enum: ['full_name', 'first_name', 'last_name', 'phone_number', 'service_type', 'problem_description', 'service_address', 'preferred_time'],
          description: 'Field to capture'
        },
        value: {
          type: 'string',
          description: 'EXACTLY what customer said IN RESPONSE TO YOUR QUESTION - never invent or assume'
        }
      }
    }
  };
}

export function getEndCallTool(): FunctionTool {
  return {
    type: 'function',
    name: 'end_call',
    description: 'End the call AFTER speaking your farewell message. You MUST generate audio for the farewell BEFORE calling this. This function only signals call end - it does NOT speak anything.',
    parameters: {
      type: 'object',
      required: ['reason'],
      properties: {
        reason: {
          type: 'string',
          enum: ['completed', 'customer_goodbye', 'job_booked', 'transferred', 'no_response'],
          description: 'Why the call is ending'
        }
      }
    }
  };
}

export function getCaptureGreetingDataTool(tradeContext?: TradeContext | null): FunctionTool {
  const tradeName = tradeContext?.resolvedTrade?.name?.toLowerCase() || 'service';
  const serviceExamples = tradeContext?.services?.slice(0, 4).map(s => s.name).join(', ') || 'repair, installation, maintenance';

  return {
    type: 'function',
    name: 'capture_greeting_data',
    description: `Call ONCE after customer's first response to your greeting.
Extract: intent (what they want), service type (${tradeName} work needed), and name (if introduced).
Leave fields empty/null ONLY if truly not mentioned. Never invent or assume.`,
    parameters: {
      type: 'object',
      required: ['intent'],
      properties: {
        intent: {
          type: 'string',
          enum: ['book_job', 'manage_appointment', 'unclear'],
          description: `What the customer wants to do. Use "book_job" if they mention any ${tradeName} issue, repair need, or wanting service. Use "manage_appointment" if they mention checking, rescheduling, or cancelling an existing appointment. Only use "unclear" if they gave zero indication.`
        },
        appointment_action: {
          type: 'string',
          enum: ['lookup', 'reschedule', 'cancel'],
          description: 'If intent is "manage_appointment", what they want to do: lookup (check/view), reschedule (change time), or cancel. Empty if not clear.'
        },
        service_type: {
          type: 'string',
          description: `Service type if mentioned (e.g., ${serviceExamples}). Empty if not stated.`
        },
        customer_name: {
          type: 'string',
          description: 'Full name if mentioned in any form (e.g., "I am...", "This is...", "My name is..."). Extract exactly as spoken. Empty only if no name mentioned.'
        }
      }
    }
  };
}

export function getSearchKnowledgeBaseTool(): FunctionTool {
  return {
    type: 'function',
    name: 'search_knowledge_base',
    description: 'Search knowledge base for company info, services, policies, service areas.',
    parameters: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: 'Search query' }
      }
    }
  };
}

export function getAvailabilityTool(): FunctionTool {
  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const dayOfWeek = now.toLocaleDateString('en-US', { weekday: 'long' });
  const currentDayNum = now.getDay(); // 0=Sunday, 1=Monday, ..., 6=Saturday

  // Helper to calculate next occurrence of a weekday
  const getNextWeekday = (targetDay: number): string => {
    let daysUntil = targetDay - currentDayNum;
    if (daysUntil <= 0) {
      daysUntil += 7; // Next week
    }
    const date = new Date(now.getTime() + daysUntil * 86400000);
    return date.toISOString().split('T')[0];
  };

  // Calculate all day dates for reference
  const nextMonday = getNextWeekday(1);
  const nextTuesday = getNextWeekday(2);
  const nextWednesday = getNextWeekday(3);
  const nextThursday = getNextWeekday(4);
  const nextFriday = getNextWeekday(5);
  const nextSaturday = getNextWeekday(6);
  const nextSunday = getNextWeekday(0);

  // Calculate tomorrow
  const tomorrowDate = new Date(now.getTime() + 86400000);
  const tomorrowStr = tomorrowDate.toISOString().split('T')[0];

  return {
    type: 'function',
    name: 'get_availability',
    description: `Check available service slots.

TODAY is ${dayOfWeek}, ${todayStr}
TOMORROW is ${tomorrowStr}

CRITICAL — ALWAYS use YYYY-MM-DD format for dates. NEVER pass words like "tomorrow".

DATE MAPPING (use these exact values):
• "today" / "ASAP" / "as soon as possible" → start_date: "${todayStr}"
• "tomorrow" → start_date: "${tomorrowStr}"
• "Monday" → start_date: "${nextMonday}"
• "Tuesday" → start_date: "${nextTuesday}"
• "Wednesday" → start_date: "${nextWednesday}"
• "Thursday" → start_date: "${nextThursday}"
• "Friday" → start_date: "${nextFriday}"
• "Saturday" → start_date: "${nextSaturday}"
• "Sunday" → start_date: "${nextSunday}"

All days including weekends are available.
Set end_date = start_date for a single day, or a few days later for a range.`,
    parameters: {
      type: 'object',
      required: ['start_date', 'end_date'],
      properties: {
        start_date: { type: 'string', description: 'YYYY-MM-DD - Use dates from reference above.' },
        end_date: { type: 'string', description: 'YYYY-MM-DD - Same as start_date or a few days later.' },
        min_time: { type: 'string', description: 'HH:MM - slots at or after' },
        max_time: { type: 'string', description: 'HH:MM - slots before' },
        time_preference: { type: 'string', enum: ['morning', 'afternoon', 'any'], description: 'Broad preference' }
      }
    }
  };
}

export function getCreateJobTool(tradeContext?: TradeContext | null): FunctionTool {
  const tradeName = tradeContext?.resolvedTrade?.name?.toLowerCase() || 'service';

  return {
    type: 'function',
    name: 'create_job',
    description: `Create a ${tradeName} job after customer confirms all details. Backend auto-executes this after confirmation.`,
    parameters: {
      type: 'object',
      required: ['slot_id', 'customer_first_name', 'customer_last_name', 'customer_phone', 'service_type', 'service_address'],
      properties: {
        slot_id: { type: 'string', description: 'From get_availability' },
        customer_first_name: { type: 'string', description: 'First name' },
        customer_last_name: { type: 'string', description: 'Last name' },
        customer_phone: { type: 'string', description: 'Phone (10 digits)' },
        service_type: { type: 'string', description: `Type of ${tradeName}` },
        problem_description: { type: 'string', description: 'Description of the issue (optional)' },
        service_address: { type: 'string', description: 'Service location address' }
      }
    }
  };
}

export function getCaptureSlotSelectionTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_slot_selection',
    description: 'Capture customer slot selection. ONLY call AFTER customer has spoken and chosen a slot. NEVER assume - use slot they ACTUALLY selected.',
    parameters: {
      type: 'object',
      required: ['slot_id'],
      properties: {
        slot_id: { type: 'string', description: 'The slot_id customer selected from the options' },
        display_date: { type: 'string', description: 'Display date' },
        display_time: { type: 'string', description: 'Display time' }
      }
    }
  };
}

export function getCaptureConfirmationResponseTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_confirmation_response',
    description: `ONLY call AFTER customer has actually spoken and responded to confirmation.
NEVER call this to confirm for the customer - wait for their ACTUAL response.

Detect what customer ACTUALLY said:
- "yes": Customer confirms (yes, yeah, good, sounds good, correct, ok, sure, perfect, great, etc.)
- "no": Customer rejects (no, nope, wrong, not correct, etc.)
- "correction": Customer wants to fix something
- "unclear": Can't tell what they meant`,
    parameters: {
      type: 'object',
      required: ['response'],
      properties: {
        response: {
          type: 'string',
          enum: ['yes', 'no', 'correction', 'unclear'],
          description: 'Customer confirmation response'
        },
        corrected_field: {
          type: 'string',
          description: 'If response is "correction", which field they want to correct (first_name, last_name, phone, service_type, service_address, selected_slot, etc.)'
        },
        corrected_value: {
          type: 'string',
          description: 'If response is "correction", the new value they provided'
        }
      }
    }
  };
}

export function getCaptureIntentChangeTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_intent_change',
    description: 'Call ONLY when customer explicitly wants a completely different action. Changing preferences within the same job (different day, time, address) is NOT an intent change.',
    parameters: {
      type: 'object',
      required: ['new_intent'],
      properties: {
        new_intent: {
          type: 'string',
          enum: ['book_job', 'manage_appointment'],
          description: 'The action the customer wants to take'
        },
        reason: {
          type: 'string',
          description: 'Why the customer is changing (optional)'
        }
      }
    }
  };
}

export function getCaptureAdditionalHelpResponseTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_additional_help_response',
    description: `Call when customer indicates they are DONE (no more questions/help needed).

Detect when customer is finished:
- "no": Customer is done (no, that's all, I'm good, nope, thanks, goodbye, bye, no more questions, etc.)

DO NOT call this if customer asks a question - use capture_additional_question instead.`,
    parameters: {
      type: 'object',
      required: ['response'],
      properties: {
        response: {
          type: 'string',
          enum: ['no'],
          description: 'Always "no" - only call when customer is done'
        }
      }
    }
  };
}

export function getCaptureAdditionalQuestionTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_additional_question',
    description: `Call when customer asks a question during the "anything else?" phase.
This logs the question for service manager review.

Use this for questions like:
- Business hours, service area, location
- Pricing, payment methods
- Services offered, what's included
- What to prepare, how to get ready
- Warranty, guarantees

After calling this, answer their question and ask if there's anything else.`,
    parameters: {
      type: 'object',
      required: ['question', 'topic'],
      properties: {
        question: {
          type: 'string',
          description: 'The question customer asked (their exact words or close paraphrase)'
        },
        topic: {
          type: 'string',
          enum: ['pricing', 'hours', 'location', 'services', 'warranty', 'preparation', 'other'],
          description: 'Category of the question'
        }
      }
    }
  };
}

export function getCaptureBatchDataTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_batch_data',
    description: `Capture multiple data fields at once when the customer provided more than one piece of information in a single response.

Use this instead of calling capture_customer_data multiple times.
Example: Customer says "I'm John Smith at 123 Main Street" → capture both full_name and service_address.

⛔ RULES:
- ONLY capture what customer ACTUALLY said — never invent data
- Each field must have been explicitly mentioned by the customer`,
    parameters: {
      type: 'object',
      required: ['fields'],
      properties: {
        fields: {
          type: 'array',
          description: 'Array of field-value pairs to capture',
          items: {
            type: 'object',
            required: ['field', 'value'],
            properties: {
              field: {
                type: 'string',
                enum: ['full_name', 'first_name', 'last_name', 'phone_number', 'service_type', 'problem_description', 'service_address', 'preferred_time'],
                description: 'Field to capture'
              },
              value: {
                type: 'string',
                description: 'EXACTLY what customer said for this field'
              }
            }
          }
        }
      }
    }
  };
}

export function getRequestDataCorrectionTool(): FunctionTool {
  return {
    type: 'function',
    name: 'request_data_correction',
    description: `Call when customer says previously captured information is WRONG and wants to correct it.
Use when customer says things like:
- "That's not right" / "That's wrong" / "That's not correct"
- "Actually my number is..." / "I gave you the wrong..."
- "You got my [name/phone/address] wrong"
This rolls back to re-collect the correct data. At final_confirmation, prefer capture_confirmation_response instead.`,
    parameters: {
      type: 'object',
      required: ['field'],
      properties: {
        field: {
          type: 'string',
          enum: ['first_name', 'last_name', 'phone', 'service_type', 'problem_description', 'service_address', 'preferred_time', 'selected_slot'],
          description: 'Which field the customer wants to correct'
        },
        corrected_value: {
          type: 'string',
          description: 'The corrected value if the customer already provided it (e.g., "Actually it\'s 555-1234"). Leave empty if they just said it\'s wrong without giving the correction.'
        },
        reason: {
          type: 'string',
          description: 'Brief note about what was wrong (optional)'
        }
      }
    }
  };
}

// ============================================
// Appointment Management Tools
// ============================================

export function getLookupAppointmentsTool(): FunctionTool {
  return {
    type: 'function',
    name: 'lookup_appointments',
    description: `Look up customer's existing appointments by phone number.
Call this after capturing the customer's phone number during appointment management.`,
    parameters: {
      type: 'object',
      required: ['customer_phone'],
      properties: {
        customer_phone: {
          type: 'string',
          description: 'Customer phone number (10 digits)'
        }
      }
    }
  };
}

export function getCaptureAppointmentSelectionTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_appointment_selection',
    description: `Capture which appointment the customer selected from the list.
ONLY call AFTER customer has spoken and chosen an appointment. Use 1-based index.`,
    parameters: {
      type: 'object',
      required: ['appointment_index'],
      properties: {
        appointment_index: {
          type: 'number',
          description: 'Which appointment the customer chose (1-based: 1 for first, 2 for second, etc.)'
        }
      }
    }
  };
}

export function getCaptureAppointmentActionTool(): FunctionTool {
  return {
    type: 'function',
    name: 'capture_appointment_action',
    description: `Capture what the customer wants to do with their appointment.
Call when customer indicates they want to reschedule, cancel, or were just checking details.`,
    parameters: {
      type: 'object',
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['lookup', 'reschedule', 'cancel'],
          description: 'What customer wants: lookup (just checking), reschedule (change time), cancel (remove)'
        }
      }
    }
  };
}

/**
 * Get all function tools for an agent
 */
export function getAllFunctionTools(): FunctionTool[] {
  return [
    getCaptureGreetingDataTool(),
    getCaptureCustomerDataTool(),
    getCaptureBatchDataTool(),
    getEndCallTool(),
    getSearchKnowledgeBaseTool(),
    getAvailabilityTool(),
    getCreateJobTool(),
    getCaptureSlotSelectionTool(),
    getCaptureConfirmationResponseTool(),
    getCaptureAdditionalHelpResponseTool(),
    getCaptureAdditionalQuestionTool(),
    getRequestDataCorrectionTool(),
    getLookupAppointmentsTool(),
    getCaptureAppointmentSelectionTool(),
    getCaptureAppointmentActionTool(),
    getCaptureIntentChangeTool()
  ];
}

// ============================================
// Dynamic Tool Categories
// ============================================

/**
 * Tool categories for dynamic filtering
 * Each category contains the minimal set of tools needed for that phase
 */
export type ToolCategory =
  | 'GREETING'             // Initial greeting - capture intent/name/service
  | 'INTENT_CLARIFICATION' // Clarifying intent when greeting was unclear
  | 'DATA_COLLECTION'      // Collecting name, phone, service info
  | 'SERVICE_INFO'         // Service type, problem description
  | 'ADDRESS'              // Service address collection
  | 'SCHEDULING'           // Getting availability and selecting slots
  | 'CONFIRMATION'         // Confirming and executing actions
  | 'POST_ACTION'          // After job creation - offer additional help
  | 'APPOINTMENT_LOOKUP'   // Looking up appointments by phone
  | 'APPOINTMENT_SELECT'   // Selecting from multiple appointments + choosing action
  | 'APPOINTMENT_RESCHEDULE' // Reschedule flow - availability + slot selection
  | 'FULL';                // All tools (fallback)

/**
 * Map step to tool category
 * CRITICAL: Default to FULL if step is unknown to prevent breaking
 */
export function getToolCategoryForStep(step: string, intent?: string): ToolCategory {
  switch (step) {
    // Greeting phase
    case 'greeting':
      return 'GREETING';

    // Intent clarification
    case 'clarify_intent':
      return 'INTENT_CLARIFICATION';

    // Trade selection (multi-trade orgs)
    case 'trade_selection':
      return 'SERVICE_INFO';

    // Service info phase
    case 'service_type':
    case 'problem_description':
      return 'SERVICE_INFO';

    // Data collection phase
    case 'full_name':
    case 'first_name':
    case 'last_name':
    case 'phone':
      return 'DATA_COLLECTION';

    // Address collection
    case 'service_address':
      return 'ADDRESS';

    // Scheduling phase
    case 'preferred_time':
    case 'slot_selection':
      return 'SCHEDULING';

    // Confirmation and action execution
    case 'final_confirmation':
    case 'create_job':
    case 'confirm_reschedule':
    case 'execute_reschedule':
    case 'confirm_cancel':
    case 'execute_cancel':
      return 'CONFIRMATION';

    // Post-action phase
    case 'offer_additional_help':
    case 'appointment_post_action':
      return 'POST_ACTION';

    // Appointment management
    case 'appointment_lookup':
      return 'APPOINTMENT_LOOKUP';

    case 'appointment_select':
    case 'appointment_action':
      return 'APPOINTMENT_SELECT';

    case 'reschedule_time':
    case 'reschedule_slot_selection':
      return 'APPOINTMENT_RESCHEDULE';

    // End call - minimal tools
    case 'end_call':
    case 'escalate':
      return 'POST_ACTION'; // Use POST_ACTION for end (has end_call)

    // SAFETY: Unknown step - use ALL tools
    default:
      return 'FULL';
  }
}

/**
 * Get tools for a specific category
 * CRITICAL: Always includes end_call for safety
 */
export function getToolsForCategory(category: ToolCategory, intent?: string, tradeContext?: TradeContext | null): FunctionTool[] {
  // end_call is ALWAYS included for safety
  const endCall = getEndCallTool();

  switch (category) {
    case 'GREETING':
      return [
        getCaptureGreetingDataTool(tradeContext),
        endCall
      ];

    case 'INTENT_CLARIFICATION':
      return [
        getCaptureGreetingDataTool(tradeContext),
        getCaptureIntentChangeTool(),
        endCall
      ];

    case 'SERVICE_INFO':
      return [
        getCaptureCustomerDataTool(),
        getCaptureBatchDataTool(),
        getRequestDataCorrectionTool(),
        endCall
      ];

    case 'DATA_COLLECTION':
      return [
        getCaptureCustomerDataTool(),
        getCaptureBatchDataTool(),
        getRequestDataCorrectionTool(),
        endCall
      ];

    case 'ADDRESS':
      return [
        getCaptureCustomerDataTool(),
        getCaptureBatchDataTool(),
        getRequestDataCorrectionTool(),
        endCall
      ];

    case 'SCHEDULING':
      return [
        getCaptureCustomerDataTool(),
        getCaptureBatchDataTool(),
        getAvailabilityTool(),
        getCaptureSlotSelectionTool(),
        getRequestDataCorrectionTool(),
        endCall
      ];

    case 'CONFIRMATION':
      // Only confirmation-handling tools — action tools removed to prevent LLM from
      // calling create_job directly. Actions auto-execute via orchestration
      // after capture_confirmation_response(response: 'yes').
      return [
        getCaptureConfirmationResponseTool(),
        getRequestDataCorrectionTool(),
        endCall
      ];

    case 'POST_ACTION':
      return [
        getCaptureAdditionalHelpResponseTool(),
        getCaptureAdditionalQuestionTool(),
        endCall
      ];

    case 'APPOINTMENT_LOOKUP':
      return [
        getCaptureCustomerDataTool(),
        getLookupAppointmentsTool(),
        endCall
      ];

    case 'APPOINTMENT_SELECT':
      return [
        getLookupAppointmentsTool(),
        getCaptureAppointmentSelectionTool(),
        getCaptureAppointmentActionTool(),
        endCall
      ];

    case 'APPOINTMENT_RESCHEDULE':
      return [
        getCaptureCustomerDataTool(),
        getAvailabilityTool(),
        getCaptureSlotSelectionTool(),
        endCall
      ];

    case 'FULL':
    default:
      // Return ALL tools as fallback - guards in handleFunctionCall block direct action execution
      return [
        getCaptureGreetingDataTool(tradeContext),
        getCaptureCustomerDataTool(),
        getCaptureBatchDataTool(),
        getAvailabilityTool(),
        getCreateJobTool(tradeContext),
        getCaptureSlotSelectionTool(),
        getCaptureConfirmationResponseTool(),
        getCaptureAdditionalHelpResponseTool(),
        getCaptureAdditionalQuestionTool(),
        getRequestDataCorrectionTool(),
        getCaptureIntentChangeTool(),
        getLookupAppointmentsTool(),
        getCaptureAppointmentSelectionTool(),
        getCaptureAppointmentActionTool(),
        endCall
      ];
  }
}
