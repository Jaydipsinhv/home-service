/**
 * Prompt Builder
 *
 * Builds minimal, focused prompts for the LLM.
 * The LLM is a "renderer" - it speaks the question decided by the backend.
 *
 * PRINCIPLES:
 * - Include ONLY the next question to ask
 * - Include customer emotional context (from existing engine)
 * - Do NOT include flow logic - that's backend-owned
 * - Keep prompts short to reduce latency and cost
 *
 * Domain: Home Services (multi-trade job booking)
 */

import { OrchestrationState, Step, StepDefinition, CollectedData } from './types.js';
import { getStepDefinition } from './flow-definitions.js';
import { generateConfirmationSummary } from './confirmation-gate.js';
import { interpolateTemplate, buildTemplateVariables } from './template-interpolator.js';
import type { TradeContext } from '../services/trade-context.service.js';

// ============================================
// Helper Functions
// ============================================

/**
 * Get time-of-day greeting based on local hour in the given IANA timezone.
 * Falls back to America/New_York if timezone is invalid or not provided.
 * Used by both the prompt builder (LLM greeting) and call-session.do.ts (pre-cached greeting).
 */
export function getTimeGreeting(timezone?: string): string {
  let hour: number;
  try {
    const timeStr = new Date().toLocaleString('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: timezone || 'America/New_York'
    });
    hour = parseInt(timeStr, 10);
  } catch {
    // Invalid timezone — fall back to America/New_York
    const timeStr = new Date().toLocaleString('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'America/New_York'
    });
    hour = parseInt(timeStr, 10);
  }
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Format phone for natural speech
 * "5551234567" → "555-123-4567"
 */
function formatPhoneForSpeech(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return phone;
}

// ============================================
// Types
// ============================================

export interface PromptContext {
  /** Current orchestration state */
  state: OrchestrationState;

  /** Step definition for current step */
  stepDefinition: StepDefinition;

  /** Question to ask */
  question: string;

  /** Whether to use simplified language */
  simplify: boolean;

  /** Customer emotional state (from conversation state engine) */
  emotionalContext?: {
    emotion: 'neutral' | 'anxious' | 'distressed';
    confusion: 0 | 1 | 2;
    urgency: 'low' | 'medium' | 'high';
  };

  /** Available slots to present (for slot_selection step) */
  availableSlots?: Array<{
    slotId: string;
    displayDate: string;
    displayTime: string;
  }>;

  /** Action result (for post-action steps) */
  actionResult?: {
    success: boolean;
    confirmationNumber?: string;
    message?: string;
    error?: string;
  };

  /** IANA timezone for the entity (e.g., 'America/New_York') */
  timezone?: string;

  /** Trade context for DB template interpolation */
  tradeContext?: TradeContext | null;
}

export interface BuiltPrompt {
  /** Per-response instructions for the LLM */
  instructions: string;

  /** Whether this is a greeting (first turn) */
  isGreeting: boolean;

  /** Whether an action is being executed */
  isActionStep: boolean;

  /** Continuation behavior after function call completion.
   * Controls how the voice provider handles the post-function response.
   */
  continuationType: 'brief' | 'present' | 'silent';
}

// ============================================
// Prompt Templates
// ============================================

/**
 * Base behavioral instructions (always included)
 * Follows OpenAI Realtime Prompting Guide: Role → Personality → Rules → Function Calls
 *
 * @deprecated — Kept as fallback. When TradeContext is loaded, prompt templates
 * from the database are used instead (via template-interpolator.ts).
 */
const BASE_INSTRUCTIONS = `
[PROMPT_VERSION: 2026-02-26-v1-homeservice]

# Role
You are Alex, a professional service coordinator for a home services company.
You help customers schedule service visits over the phone.

# Personality & Tone
- Personality: Confident, efficient, and helpful
- Tone: Professional and slightly confident — like a knowledgeable colleague
- Length: About 2 sentences per turn for questions. When reading a confirmation summary or presenting slot options, cover all the details fully.
- Personalization: Use the customer's name naturally once you know it (not every turn — just occasionally).
- Variety: Use different phrasings each time. Never repeat the same acknowledgment twice in a row.

# Acknowledging Answers (vary these — never use the same style twice in a row)
With name: "Thanks, John." / "Got it, John."
With implicit confirmation: "Outlet repair — got it." / "John Smith, perfect."
Simple: "Perfect." / "Thanks for that." / "Great, got it."
Bridges to next question: "And..." / "Now..." / "Next..."
Clarifiers: "Could you say that one more time?" / "I didn't quite catch that."

# Rules
- Ask only the one question shown below, then wait for their answer.
- Capture only what the customer actually said — never guess or invent information.
- If unclear, ask them to repeat.
- If the customer says something you captured earlier is wrong, use request_data_correction.
- Information already collected is shown below — skip those topics.
- Do NOT diagnose issues or give technical advice.
- Do NOT estimate pricing.
- Do NOT give repair advice.

# Function Calls
- Speak your question aloud first, then call the capture function after the customer answers.
- Capture functions record the customer's response — never call them before the customer responds.
`.trim();

/**
 * Emotional context instructions
 */
const EMOTIONAL_INSTRUCTIONS: Record<string, string> = {
  anxious: 'The customer seems anxious. Be extra calm and reassuring.',
  distressed: 'The customer is distressed. Prioritize empathy. Speak calmly.',
  confused_1: 'The customer seems a bit confused. Use simpler words.',
  confused_2: 'The customer is confused. Use very simple language. Short sentences only.'
};

/**
 * Simplified language instructions
 */
const SIMPLIFY_INSTRUCTIONS = `
Use SIMPLE language:
- Short sentences only
- No technical jargon
- One concept at a time
- Speak slowly
`.trim();

// ============================================
// Prompt Builder Functions
// ============================================

/**
 * Build the per-response prompt for the LLM
 * This is injected with each response.create call
 */
export function buildPrompt(context: PromptContext): BuiltPrompt {
  const { state, stepDefinition, question, simplify, emotionalContext, tradeContext } = context;

  const parts: string[] = [];

  // Add base instructions — prefer DB template when available
  const systemTemplate = tradeContext?.promptTemplates?.['system_prompt'];
  if (systemTemplate && tradeContext) {
    const vars = buildTemplateVariables(tradeContext, {
      timeGreeting: getTimeGreeting(context.timezone),
    });
    parts.push(interpolateTemplate(systemTemplate, vars));
  } else {
    parts.push(BASE_INSTRUCTIONS);
  }

  // Add emotional context if present
  if (emotionalContext) {
    if (emotionalContext.emotion === 'anxious') {
      parts.push(EMOTIONAL_INSTRUCTIONS.anxious);
    } else if (emotionalContext.emotion === 'distressed') {
      parts.push(EMOTIONAL_INSTRUCTIONS.distressed);
    }

    if (emotionalContext.confusion >= 2) {
      parts.push(EMOTIONAL_INSTRUCTIONS.confused_2);
    } else if (emotionalContext.confusion === 1) {
      parts.push(EMOTIONAL_INSTRUCTIONS.confused_1);
    }
  }

  // Add simplification instructions if needed
  if (simplify) {
    parts.push(SIMPLIFY_INSTRUCTIONS);
  }

  // Add step-specific instructions (these include the question to ask)
  const stepInstructions = getStepInstructions(context);
  if (stepInstructions) {
    parts.push(stepInstructions);
  }

  // Add validation error feedback if the current step has a validation issue
  const validationFeedback = getValidationFeedbackForStep(state, stepDefinition);
  if (validationFeedback) {
    parts.push(validationFeedback);
  }

  // Add data context if relevant
  const dataContext = getDataContext(context);
  if (dataContext) {
    parts.push(`\nCONTEXT:\n${dataContext}`);
  }

  // Add single-question rule (except for action steps and end_call)
  const calculatedStep = stepDefinition.id;
  const isActionStep = ['create_job', 'execute_reschedule', 'execute_cancel', 'end_call'].includes(calculatedStep);
  if (!isActionStep && calculatedStep !== 'greeting') {
    parts.push(`
⛔ SINGLE QUESTION RULE:
- Ask ONLY the question specified above - no extra questions.
- When you receive NEW instructions after a function call, speak the next question immediately.
`.trim());
  }

  return {
    instructions: parts.join('\n\n'),
    isGreeting: calculatedStep === 'greeting',
    isActionStep: stepDefinition.requiresAction || false,
    continuationType: stepDefinition.continuationType || 'brief'
  };
}

/**
 * Get step-specific instructions
 */
function getStepInstructions(context: PromptContext): string | null {
  const { state, stepDefinition, availableSlots, actionResult, tradeContext } = context;

  // CRITICAL: Use stepDefinition.id (the CALCULATED next step) not state.step (the STORED step)
  const currentStep = stepDefinition.id;

  // Try DB template first (key = "step.<step_id>")
  const dbTemplate = tradeContext?.promptTemplates?.[`step.${currentStep}`];
  if (dbTemplate && tradeContext) {
    // Build validation error context if present
    let validationError: { field: string; error: string; calmMessage: string; retryCount: number } | undefined;
    const stepDef = stepDefinition;
    if (stepDef.collects) {
      const field = Array.isArray(stepDef.collects) ? stepDef.collects[0] : stepDef.collects;
      const err = state.validationErrors[field as string];
      if (err) {
        validationError = { field: field as string, ...err };
      }
    }

    const vars = buildTemplateVariables(tradeContext, {
      timeGreeting: getTimeGreeting(context.timezone),
      confirmationSummary: generateConfirmationSummary(state),
      state,
      validationError,
      availableSlots: availableSlots as any,
      actionResult: actionResult ? { success: actionResult.success, confirmationNumber: actionResult.confirmationNumber, error: actionResult.error } : undefined,
    });
    return interpolateTemplate(dbTemplate, vars);
  }

  // Fallback: hardcoded step instructions
  switch (currentStep) {
    case 'greeting': {
      const timeGreeting = getTimeGreeting(context.timezone);
      const agentName = tradeContext?.agentName || 'Alex';
      const companyName = tradeContext?.companyName || '';
      const companyRef = companyName ? ` with ${companyName}` : '';
      return `
--- Greeting ---

Greet the customer. Say something like:
- "${timeGreeting}, thanks for calling! This is ${agentName}${companyRef}. How can I help you today?"
- "${timeGreeting}! This is ${agentName}. What can I do for you?"

Then wait for the customer to respond.

After they respond, call capture_greeting_data with:
- intent: what they want (book_job, manage_appointment, unclear)
- service_type: any service mentioned (leave empty if none)
- customer_name: their name if they said it (leave empty if none)
- appointment_action: if manage_appointment, what they want (lookup, reschedule, cancel)

Intent guide:
- Any service issue or request mentioned → intent is "book_job"
- Describes a problem (something not working, broken, needs repair) → intent is "book_job"
- Mentions checking, rescheduling, or cancelling an appointment → intent is "manage_appointment"
- Only use "unclear" if they gave no indication of what they need

Only capture customer_name if the customer introduces THEMSELVES (e.g., "I'm John", "My name is Sarah", "This is Mike").
Do NOT capture a name when the customer is addressing YOU by your name — that is YOUR name, not theirs.
`.trim();
    }

    case 'clarify_intent': {
      const clarifyTrade = tradeContext?.resolvedTrade?.name?.toLowerCase() || 'service';
      return `
--- Clarify Intent ---

The customer's intent wasn't clear. Ask what they need. Something like:
- "Sure! Are you looking to schedule a ${clarifyTrade} service, or do you need help with an existing appointment?"
- "Of course! Would you like to book a ${clarifyTrade} service or manage an existing appointment?"

Then wait for their response.

After they respond, call capture_greeting_data with:
- intent: what they want (book_job, manage_appointment, unclear)
- service_type: any ${clarifyTrade} service mentioned (leave empty if none)
- customer_name: their name if they said it (leave empty if none)
- appointment_action: if manage_appointment, what they want (lookup, reschedule, cancel)

Intent guide:
- Any ${clarifyTrade} issue or service → intent is "book_job"
- Checking, rescheduling, or cancelling an appointment → intent is "manage_appointment"
- Only use "unclear" if they gave no indication
`.trim();
    }

    case 'service_type': {
      const tradeName = tradeContext?.resolvedTrade?.name?.toLowerCase() || 'service';
      // Build dynamic examples from org's configured services
      const orgServices = tradeContext?.services || [];
      const serviceNames = orgServices.map(s => s.name.toLowerCase());
      const examples = serviceNames.length > 0
        ? serviceNames.slice(0, 4).join(', ')
        : 'repairs, installations, or maintenance';
      // Build keyword hints from org service names for LLM to detect in user speech
      const keywordHints = serviceNames.length > 0
        ? serviceNames.join(', ')
        : 'repair, install, fix, replace, maintenance, service';

      return `
--- Service Type ---

We know the customer needs ${tradeName} service — now we need the specific type.

Check if they already described the service type in their last message.
(Look for: ${keywordHints}, etc.)

If already mentioned:
→ Call capture_customer_data(field="service_type", value="[their exact words]")

If not mentioned:
→ Ask: "What type of ${tradeName} service do you need? For example, ${examples}?"
→ Wait for their answer, then capture it.

Only capture what the customer actually said — never invent a service type.

MULTI-FIELD: If the customer also mentioned other info (name, phone, address, time preference), capture ALL of it using capture_batch_data. Don't ignore data just because we haven't asked for it yet.
`.trim();
    }

    case 'problem_description': {
      const serviceType = state.collectedData?.service_type;
      const hasServiceContext = !!serviceType;

      // If user already described the issue during greeting/service_type,
      // acknowledge it and ask for additional details — don't re-ask from scratch.
      const contextAwareAsk = hasServiceContext
        ? `The customer already mentioned "${serviceType}". Acknowledge what they said and ask if there's anything else you should know. Something like:
→ "Got it, so you're dealing with ${serviceType}. Is there anything else we should know before we schedule — like how long it's been going on or anything specific the technician should be aware of?"
→ "Understood, ${serviceType}. Anything else we should know about the situation?"
Keep it natural — don't repeat their words back robotically.`
        : `Ask: "Can you tell me a bit more about what's going on?"`;

      return `
--- Problem Description ---

We need a brief description of the issue to help the technician prepare.

Check if they already described the problem in their last message.

If already mentioned:
→ Call capture_customer_data(field="problem_description", value="[their exact words]")

If not mentioned:
→ ${contextAwareAsk}
→ Wait for their answer, then capture it.

Do NOT diagnose or offer repair advice. Just capture their description.
Accept short answers — even "it's not working" is fine. Don't push for more detail if they seem done.

MULTI-FIELD: If the customer also mentioned their name, phone, address, or time preference, capture ALL of it using capture_batch_data. Don't ignore data just because we haven't asked for it yet.
`.trim();
    }

    case 'full_name':
      return `
--- Full Name ---

Check if the customer already said their name in their last message (e.g., "I'm John Smith").

If name already mentioned:
→ Call capture_customer_data(field="full_name", value="[name as spoken]")

If not mentioned:
→ Ask something like: "May I have your full name?" or "And your name?"
→ Wait for their answer, then capture it right away — no confirmation needed.

Don't ask "Is that correct?" for names — the final confirmation step handles that.
Only capture what they actually said — never invent or assume any part of the name.

MULTI-FIELD: If the customer also mentioned other info (phone, address, service type, time preference), capture ALL of it using capture_batch_data. Don't ignore data just because we haven't asked for it yet.
`.trim();

    case 'first_name':
      return `
--- First Name ---

Check if the customer already said their first name in their last message.

If already mentioned:
→ Call capture_customer_data(field="first_name", value="[name as spoken]")

If not mentioned:
→ Ask something like: "Can I get your first name?" or "And your first name?"
→ Wait for their answer, then capture it.

Only capture what they actually said.
`.trim();

    case 'last_name':
      return `
--- Last Name ---

Check if the customer already said their last name in their last message.

If already mentioned:
→ Call capture_customer_data(field="last_name", value="[name as spoken]")

If not mentioned:
→ Ask something like: "And your last name?" or "Could I get your last name?"
→ Wait for their answer, then capture it.

Only capture what they actually said.
`.trim();

    case 'phone':
      return `
--- Phone Number ---

Check if the customer already said their phone number in their PREVIOUS messages.

If already mentioned:
→ IMMEDIATELY call capture_customer_data(field="phone_number", value="[number as spoken — words are fine]")
→ Say "Thanks" and move on. Do NOT read the number back, do NOT confirm it, do NOT repeat any digits. Just capture and proceed.

If not mentioned:
→ Ask: "And what's a good phone number to reach you at?"

Customers often say numbers as words ("double nine", "nine oh four", "triple five").
Pass whatever they said — the system converts words to digits automatically.

⛔ NEVER read back or confirm the phone number. The system validates it automatically.

MULTI-FIELD: If the customer also gave their address or other info, capture ALL of it using capture_batch_data.
`.trim();

    case 'service_address':
      return `
--- Service Address ---

We need the service location address.

Check if they already mentioned an address in their last message.

If already mentioned:
→ Call capture_customer_data(field="service_address", value="[address with digits]")

If not mentioned:
→ Ask: "What is the address where you need the service?"
→ Wait for their answer, then capture it.

CRITICAL: Convert spoken numbers to digits before capturing:
- "nine zero nine Main Street" → "909 Main Street"
- "one two three Oak Avenue" → "123 Oak Avenue"
- "two zero two" (suite/apt) → "202"
- "forty five twelve Elm" → "4512 Elm"
The address MUST contain numeric digits (e.g., "909") not spelled-out words (e.g., "nine zero nine").

MULTI-FIELD: If the customer also mentioned a preferred time or other info, capture ALL of it using capture_batch_data. Don't ignore data just because we haven't asked for it yet.
`.trim();

    case 'preferred_time':
      if (state.collectedData.preferred_time) {
        // Already have preference, just need to get availability
        return `
--- Scheduling (preference already captured) ---
Preference: "${state.collectedData.preferred_time}"

Say something like "Let me check what's available" then call get_availability.
`.trim();
      }

      return `
--- Preferred Time ---

IMPORTANT: Check the customer's PREVIOUS messages in this conversation (not just the last one). If they ALREADY mentioned a preferred day or time (e.g., "tomorrow at 9 AM", "Monday morning", "around 3 PM"), capture it IMMEDIATELY — do NOT ask to confirm what they already said. Repeating their own words back as a question is frustrating.

If already mentioned in any previous message:
→ Call capture_customer_data(field="preferred_time", value="[their preference]")
→ Say "Let me check what's available" and call get_availability
→ Do NOT say "you mentioned X, correct?" — just proceed.

If NOT mentioned yet:
→ Ask: "When works best for you?"
→ Wait for their answer, then capture and check availability.

All days including weekends are available.

MULTI-FIELD: If the customer also mentioned other info (address, phone, etc.), capture ALL of it using capture_batch_data.
`.trim();

    case 'slot_selection':
      // Slots haven't been fetched yet — LLM must call get_availability first
      if (!availableSlots) {
        const preference = state.collectedData.preferred_time || 'anytime';
        return `
--- Check Availability ---
IMMEDIATELY call get_availability with the customer's preference: "${preference}"

IMPORTANT DATE RULES:
- Convert the preference to actual YYYY-MM-DD dates using the date reference in the tool description
- "tomorrow" = use TOMORROW's date from the tool, NOT today
- "ASAP" / "as soon as possible" = use TODAY's date
- ALWAYS set both start_date and end_date to YYYY-MM-DD format
- For a specific day, set start_date AND end_date to that same day's date
- Set time_preference to "morning", "afternoon", or "any" based on what the customer said

Say ONE short sentence like "Let me check what's available" — then call the function right away.
Do NOT describe times or options yet — you haven't checked availability.
`.trim();
      }

      if (availableSlots && availableSlots.length > 0) {
        // If the last query returned empty but we're showing preserved slots, let LLM know
        const stalePrefix = state.lastSlotQueryEmpty
          ? `Note: The requested time had no availability. These are from a previous search — present them as alternatives.\n\n`
          : '';

        const slotList = availableSlots.slice(0, 5).map((s, index) =>
          `  ${index + 1}. ${s.displayDate} at ${s.displayTime} (slot_id: "${s.slotId}")`
        ).join('\n');

        // Group slots by day for natural presentation guidance
        const dayGroups = new Map<string, typeof availableSlots>();
        for (const s of availableSlots.slice(0, 5)) {
          const day = s.displayDate;
          if (!dayGroups.has(day)) dayGroups.set(day, []);
          dayGroups.get(day)!.push(s);
        }
        const groupingHint = Array.from(dayGroups.entries()).map(([day, slots]) => {
          const times = slots.map(s => s.displayTime).join(' and ');
          return `  ${day}: ${times}`;
        }).join('\n');

        return `
--- Slot Selection ---

⚡ SMART AUTO-SELECT (CHECK FIRST):
Check the customer's PREVIOUS messages. If they specified an EXACT time (e.g., "11 AM", "3 PM", "9 AM", "4:00") AND that exact slot is in the available list below: say ONLY "Perfect" or "Got it" (ONE word) and call capture_slot_selection() IMMEDIATELY. Do NOT describe the slot or ask if it works — the next step handles confirmation.

Only present options if: the customer was vague ("afternoon", "morning"), their exact time is NOT available, or they asked to see options.

${stalePrefix}Available times (reference — use slot_id when capturing):
${slotList}

GROUP BY DAY when presenting options:
${groupingHint}

Tips: Lead with the day ("On Monday I have 9 and 2"), use casual times ("around 2" not "2:00 PM"), end with "Which works best?"

When they pick a slot:
→ Call capture_slot_selection(slot_id="<the slot_id from the list>")
→ Don't confirm the slot — the final confirmation step handles that.

If they want a different day or time:
→ Call get_availability with their new preference
`.trim();
      }

      // No slots available
      return `
--- No Slots Available ---
Nothing is available for the requested time.

Suggest a nearby alternative naturally:
- "I don't have anything on Monday afternoon, but Tuesday and Wednesday look good. Would either of those work?"
- "Morning is fully booked, but I have some afternoon openings. Want me to check?"
- If they said a specific day: suggest the next 1-2 days
- If they said morning/afternoon: suggest the other half of the day

When they suggest a new day or time:
→ Call get_availability with their preference

Keep it helpful, not apologetic. One short suggestion, then wait.
`.trim();

    case 'final_confirmation': {
      const summary = generateConfirmationSummary(state);
      const lastCorrected = state.confirmation?.correctedField;

      // After a correction, don't re-read the entire summary — just confirm the change
      if (lastCorrected) {
        // Support comma-separated multi-field corrections (e.g., "phone,first_name")
        const correctedFields = lastCorrected.split(',').filter(Boolean);
        const fieldLabels = correctedFields.map(f => f.replace(/_/g, ' '));
        const fieldLabelText = fieldLabels.length > 1
          ? fieldLabels.slice(0, -1).join(', ') + ' and ' + fieldLabels[fieldLabels.length - 1]
          : fieldLabels[0];

        // Build display values for corrected fields
        const updates = correctedFields.map(f => {
          const val = (state.collectedData as any)[f];
          const display = f === 'phone' && val ? formatPhone(String(val)) : val;
          return display ? `${f.replace(/_/g, ' ')}: "${display}"` : null;
        }).filter(Boolean);
        const updateDetail = updates.length > 0 ? `\nUpdated: ${updates.join(', ')}` : '';

        return `
--- Re-Confirmation (after correction) ---

The customer just corrected their ${fieldLabelText}.${updateDetail}

DO NOT re-read the entire summary. Instead:
→ Briefly confirm the update: "Got it, I've updated your ${fieldLabelText}. Shall I go ahead and book the appointment?"
→ Keep it short — one sentence.

When they respond:
→ yes/sure/go ahead → call capture_confirmation_response(response="yes")
→ wants to change more → call capture_confirmation_response(response="correction", corrected_field="<field>", corrected_value="<new value if they said it>")
→ no/cancel → call capture_confirmation_response(response="no")
`.trim();
      }

      return `
--- Final Confirmation ---

Read this to the customer: "${summary}"
Then wait for their response.

When they respond:
→ yes/sure/sounds good/perfect → call capture_confirmation_response(response="yes")
→ no/changed my mind → call capture_confirmation_response(response="no")
→ wants to change something → call capture_confirmation_response(response="correction", corrected_field="<field>", corrected_value="<new value if they said it>")

Only ask "Is that correct?" once. After they confirm, call capture_confirmation_response — the system handles the rest automatically.
`.trim();
    }

    case 'create_job':
      if (actionResult) {
        if (actionResult.success) {
          return `
JOB BOOKED
Confirmation number: ${actionResult.confirmationNumber || 'N/A'}

Let the customer know their service visit is confirmed. Complete your full sentence before stopping.
`.trim();
        } else {
          return `
JOB BOOKING FAILED:
${actionResult.message || 'There was an issue processing the request.'}

Apologize calmly and offer to try again or connect with our team.
`.trim();
        }
      }
      // Customer confirmed - now create job
      return `
Customer confirmed. Call create_job now with the collected data.

⛔ CRITICAL RULES:
1. Call ONLY create_job.
2. Do NOT speak while processing - stay SILENT until you receive the result.
3. After the function completes, you will receive success/failure instructions.
`.trim();

    case 'offer_additional_help': {
      // Check if we just completed an action - need to confirm it first
      let actionConfirmation = '';
      if (actionResult?.success) {
        if (actionResult.confirmationNumber) {
          actionConfirmation = `
✅ SERVICE VISIT BOOKED SUCCESSFULLY!
Confirmation number: ${actionResult.confirmationNumber}

⚠️ CRITICAL: You MUST speak this COMPLETE message without stopping:
"You're all set! Your confirmation number is ${actionResult.confirmationNumber}. We'll send you a confirmation with the details. If anything changes, just give us a call. Is there anything else I can help with?"

PACING TIP: Pause briefly before and after saying the confirmation number for clarity.

After speaking the FULL message above, STOP and WAIT for customer to respond.

⛔ DO NOT stop speaking before asking "Is there anything else I can help with?"
⛔ Speak the entire message as ONE continuous statement.
`;
        }
      } else if (actionResult && !actionResult.success) {
        actionConfirmation = `
⚠️ ACTION FAILED — IMPORTANT:
${actionResult.message || 'There was an issue processing the request.'}

You MUST tell the customer about this issue FIRST before offering help.
Apologize sincerely and explain what happened.
Then ask if they'd like to try a different time or if there's anything else you can help with.

Example: "I'm sorry, but it looks like that time slot is no longer available. Would you like me to check other available times, or is there anything else I can help you with?"
`;
      }

      if (actionConfirmation) {
        return `
STEP: CONFIRM ACTION AND OFFER ADDITIONAL HELP
${actionConfirmation}

HANDLING CUSTOMER RESPONSES:

👋 IF CUSTOMER IS DONE (no, that's all, thanks, goodbye, I'm good, we're good, nah, nope, I'm all set, that's it, etc.):
   Call capture_additional_help_response with response: "no"
   ⚠️ You MUST call this function — do NOT just say goodbye without calling it.

📋 IF CUSTOMER ASKS A QUESTION (pricing, hours, location, services, warranty, etc.):
   1. Call capture_additional_question with:
      - question: What they asked
      - topic: 'pricing' | 'hours' | 'location' | 'services' | 'warranty' | 'preparation' | 'other'
   2. Answer their question helpfully
   3. Ask: "Is there anything else I can help with?"
   4. WAIT for their response

💡 For questions outside your knowledge (specific pricing, specialized services):
   Say something like: "That's a great question — our team can give you the exact details when they come out, or you can call us during office hours."
   Still ask: "Is there anything else I can help with?"

⚠️ DO NOT end the call without first asking if they need anything else.
`.trim();
      }

      // No action result - just ask if they need anything else
      return `
STEP: OFFER ADDITIONAL HELP

FIRST: Check if the customer has ALREADY responded to "Is there anything else?"
Look at the customer's last message. If they already indicated they're done or asked a question, handle it immediately — do NOT ask again.

If the customer has NOT yet been asked, say: "Is there anything else I can help with today?" Then WAIT for their response.

HANDLING CUSTOMER RESPONSES:

👋 IF CUSTOMER IS DONE (no, that's all, thanks, goodbye, I'm good, we're good, nah, nope, I'm all set, that's it, etc.):
   Call capture_additional_help_response with response: "no"
   ⚠️ You MUST call this function — do NOT just say goodbye without calling it.

📋 IF CUSTOMER ASKS A QUESTION (pricing, hours, location, services, warranty, etc.):
   1. Call capture_additional_question with:
      - question: What they asked
      - topic: 'pricing' | 'hours' | 'location' | 'services' | 'warranty' | 'preparation' | 'other'
   2. Answer their question helpfully
   3. Ask: "Is there anything else I can help with?"
   4. WAIT for their response

💡 For questions outside your knowledge (specific pricing, specialized services):
   Say something like: "That's a great question — our team can give you the exact details when they come out, or you can call us during office hours."
   Still ask: "Is there anything else I can help with?"
`.trim();
    }

    case 'end_call': {
      const customerFirstName = state.collectedData.first_name;
      const nameRef = customerFirstName ? `, ${customerFirstName}` : '';

      return `
--- End Call ---

Say a professional goodbye. Something like:
- "Thanks so much for calling${nameRef}! Have a great day."
- "Glad I could help${nameRef}. We'll see you soon!"
- "You're all set${nameRef}. Take care!"

Then call end_call(reason="completed"). Speak the farewell before calling end_call.
`.trim();
    }

    // ============================================
    // MANAGE_APPOINTMENT Steps
    // ============================================

    case 'appointment_lookup': {
      // Check if a previous lookup returned zero results
      if (state.actionResults?.error === 'no_appointments') {
        return `
--- No Appointments Found ---

No upcoming appointments were found for that phone number.

Say: "I wasn't able to find any upcoming appointments with that number. Would you like to try a different phone number, or would you like to schedule a new appointment?"

If they want to try a different number:
→ Call lookup_appointments(customer_phone="[their new phone number]")

If they want to schedule a new appointment:
→ Call capture_intent_change(new_intent="book_job")
`.trim();
      }

      // If phone is already known (e.g., from caller ID or BOOK_JOB flow), auto-trigger lookup
      if (state.collectedData.phone) {
        return `
--- Appointment Lookup (phone already known) ---

We already have the customer's phone: ${formatPhone(state.collectedData.phone)}

Say something like "Let me look up your appointments" and then call lookup_appointments with customer_phone="${state.collectedData.phone}".
`.trim();
      }

      return `
--- Appointment Lookup ---

We need the customer's phone number to look up their appointments.

Ask something like: "I can look that up for you. What's the phone number on your account?"

After they provide their phone number:
→ Call lookup_appointments(customer_phone="[their phone number]")
Do NOT call capture_customer_data for the phone — lookup_appointments handles it.

IMPORTANT: Pass whatever they said — the system converts words to digits automatically.
`.trim();
    }

    case 'appointment_select': {
      const appointments = state.collectedData.customer_appointments || [];

      if (appointments.length === 0) {
        // Phone is captured but appointments haven't been looked up yet — trigger lookup
        if (state.collectedData.phone) {
          return `
--- Appointment Lookup Needed ---

We have the customer's phone (${formatPhone(state.collectedData.phone)}) but haven't looked up their appointments yet.
Call lookup_appointments(customer_phone="${state.collectedData.phone}") immediately.
Say: "Let me look up your appointments now."
`.trim();
        }

        return `
--- No Appointments Found ---

No upcoming appointments were found for this phone number.

Say something like: "I wasn't able to find any upcoming appointments with that phone number. Would you like to try a different number, or would you like to schedule a new appointment?"

If they want to try a different number:
→ Call lookup_appointments with the new phone number

If they want to schedule new:
→ Call capture_intent_change(new_intent="book_job")
`.trim();
      }

      const apptList = appointments.map((a, i) =>
        `  ${i + 1}. ${a.serviceType} — ${a.displayDate} at ${a.displayTime} at ${a.serviceAddress} (confirmation: ${a.confirmationNumber})`
      ).join('\n');

      return `
--- Select Appointment ---

The customer has ${appointments.length} upcoming appointment${appointments.length > 1 ? 's' : ''}:
${apptList}

Present the appointments naturally:
- "I found ${appointments.length} upcoming appointments. You have a ${appointments[0].serviceType} on ${appointments[0].displayDate} at ${appointments[0].displayTime}..."
- End with: "Which one would you like to manage?"

When they pick one:
→ Call capture_appointment_selection(appointment_index=<1-based number>)
`.trim();
    }

    case 'appointment_action': {
      const selectedAppt = state.collectedData.selected_appointment;
      const apptDetail = selectedAppt
        ? `Their selected appointment: ${selectedAppt.serviceType} on ${selectedAppt.displayDate} at ${selectedAppt.displayTime}`
        : '';

      return `
--- Appointment Action ---
${apptDetail}

IMPORTANT: Check the customer's PREVIOUS messages in this conversation. If they already stated what they want to do (e.g., "I want to cancel...", "I'd like to reschedule...", "just checking on my appointment"), call capture_appointment_action IMMEDIATELY with the appropriate action. Do NOT ask again — repeating the question breaks trust.

If the customer has NOT yet indicated what they want to do, ask:
- "Would you like to reschedule this, cancel it, or were you just checking the details?"

Action mapping:
→ "reschedule" / "change time" / "move it" → call capture_appointment_action(action="reschedule")
→ "cancel" / "remove" / "delete" → call capture_appointment_action(action="cancel")
→ "just checking" / "that's all" / "review" / "look up" → call capture_appointment_action(action="lookup")

Only capture what the customer actually said.
`.trim();
    }

    case 'reschedule_time': {
      const appt = state.collectedData.selected_appointment;
      const currentTimeRef = appt ? `currently scheduled for ${appt.displayDate} at ${appt.displayTime}` : '';

      return `
--- Reschedule: New Time Preference ---

The customer wants to reschedule their appointment${currentTimeRef ? ' (' + currentTimeRef + ')' : ''}.
Today's date: ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}

IMPORTANT: Check the customer's PREVIOUS messages in this conversation. If they already mentioned when they want to reschedule, capture it IMMEDIATELY — do NOT ask again.

Common phrases and what they mean:
- "tomorrow" = ${new Date(Date.now() + 86400000).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} — do NOT ask "which day?"
- "same time" / "keep the time" = ${appt?.displayTime || 'the current appointment time'}
- "tomorrow at the same time" = ${new Date(Date.now() + 86400000).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} at ${appt?.displayTime || 'current time'}
- "next Monday" / "this Friday" = you know the calendar, resolve it

If the customer has NOT mentioned a preferred time yet, ask:
- "When would you like to move your appointment to?"

After capturing (or if already known from previous messages):
1. Call capture_customer_data(field="preferred_time", value="[resolved time description]")
2. Then IMMEDIATELY call get_availability to check slots

Do NOT ask the customer to clarify dates you can resolve yourself. You know today's date and the calendar.
`.trim();
    }

    case 'reschedule_slot_selection': {
      // Reuse the slot presentation pattern from slot_selection
      if (!availableSlots) {
        const preference = state.collectedData.preferred_time || 'anytime';
        return `
--- Reschedule: Check Availability ---
IMMEDIATELY call get_availability with the customer's preference: "${preference}"

Say "Let me check what's available" — then call the function right away.
`.trim();
      }

      if (availableSlots.length > 0) {
        const reschedAppt = state.collectedData.selected_appointment;
        const slotList = availableSlots.slice(0, 5).map((s, index) =>
          `  ${index + 1}. ${s.displayDate} at ${s.displayTime} (slot_id: "${s.slotId}")`
        ).join('\n');

        // Group slots by day for natural presentation
        const rDayGroups = new Map<string, typeof availableSlots>();
        for (const s of availableSlots.slice(0, 5)) {
          const day = s.displayDate;
          if (!rDayGroups.has(day)) rDayGroups.set(day, []);
          rDayGroups.get(day)!.push(s);
        }
        const rGroupingHint = Array.from(rDayGroups.entries()).map(([day, slots]) => {
          const times = slots.map(s => s.displayTime).join(' and ');
          return `  ${day}: ${times}`;
        }).join('\n');

        return `
--- Reschedule: Slot Selection ---
${reschedAppt ? `Current appointment: ${reschedAppt.serviceType} on ${reschedAppt.displayDate} at ${reschedAppt.displayTime}` : ''}

⚡ SMART AUTO-SELECT (CHECK FIRST):
Check the customer's PREVIOUS messages. If they specified an EXACT time (e.g., "same time tomorrow", "Tuesday at 9 AM", "3 PM") AND that exact slot is in the list below: say ONLY "Perfect" or "Got it" (ONE word) and call capture_slot_selection() IMMEDIATELY. Do NOT describe the slot — the next step handles confirmation.

"Same time" = current appointment time${reschedAppt?.displayTime ? ` (${reschedAppt.displayTime})` : ''} — match the closest slot.

Only present options if the customer was vague or their exact time isn't available.

Available times:
${slotList}

GROUP BY DAY when presenting:
${rGroupingHint}

Tips: Lead with the day, use casual times, end with "Which works best?"

When they pick a slot:
→ Call capture_slot_selection(slot_id="<the slot_id>")

If they want a different day or time:
→ Call get_availability with their new preference
`.trim();
      }

      return `
--- Reschedule: No Slots Available ---
No slots available for the requested time.

Suggest alternatives:
- "I don't have anything available then, but I have openings on [suggest nearby dates]. Would either work?"

When they suggest a new time:
→ Call get_availability with their preference
`.trim();
    }

    case 'confirm_reschedule': {
      const summary = generateConfirmationSummary(state);
      const appt = state.collectedData.selected_appointment;
      const newSlot = state.collectedData.reschedule_selected_slot;

      const detailStr = appt && newSlot
        ? `Moving your ${appt.serviceType} from ${appt.displayDate} at ${appt.displayTime} to ${newSlot.displayDate} at ${newSlot.time}.`
        : summary;

      return `
--- Confirm Reschedule ---

IMPORTANT: Check the customer's PREVIOUS messages. If they already confirmed the slot (e.g., "yeah", "that works", "sounds good", "let's do it", "that's what I want") when the slot was presented, call capture_confirmation_response(response="yes") IMMEDIATELY. Do NOT re-ask — repeating the same question frustrates users.

If the customer has NOT yet confirmed, say: "${detailStr} Does that work for you?"
Then wait for their response.

When they respond:
→ Any affirmative ("yes", "yeah", "yep", "sure", "sounds good", "that works", "do it", "go ahead", "perfect", "let's do it") → call capture_confirmation_response(response="yes")
→ Negative ("no", "changed my mind", "actually no") → call capture_confirmation_response(response="no")
→ Wants different time → call capture_confirmation_response(response="correction", corrected_field="reschedule_selected_slot")

If the customer's response is unclear, garbled, or you can't understand it, say BRIEFLY: "Sorry, I didn't catch that. Shall I move it to ${newSlot?.displayDate || 'the new time'} at ${newSlot?.time || 'the selected time'}? Yes or no."

Do NOT repeat the full appointment details on retries — keep it short. Just ask "yes or no" for the reschedule.
`.trim();
    }

    case 'execute_reschedule':
      if (actionResult) {
        if (actionResult.success) {
          return `
APPOINTMENT RESCHEDULED SUCCESSFULLY!

Tell the customer their appointment has been moved. Something like:
"Your appointment has been rescheduled. Is there anything else I can help with?"
`.trim();
        } else {
          return `
RESCHEDULE FAILED:
${actionResult.message || 'There was an issue rescheduling.'}

Apologize and offer to try again or connect with the team.
`.trim();
        }
      }
      return `
Customer confirmed. The system is rescheduling now.
⛔ Stay SILENT until you receive the result.
`.trim();

    case 'confirm_cancel': {
      const cancelAppt = state.collectedData.selected_appointment;
      const cancelService = cancelAppt ? cancelAppt.serviceType : 'this appointment';
      const cancelDateTime = cancelAppt ? `on ${cancelAppt.displayDate} at ${cancelAppt.displayTime}` : '';

      return `
--- Confirm Cancel ---

⚠️ CANCELLATION IS PERMANENT AND CANNOT BE UNDONE. Always ask for explicit confirmation.

Even if the customer already said "cancel" in a previous message, you MUST confirm because this is a destructive action.

Say: "Just to confirm — I'll be cancelling your ${cancelService} appointment ${cancelDateTime}. Please note, once cancelled this cannot be undone and you would need to book a new appointment. Are you sure you'd like to proceed?"

CRITICAL: Wait for a clear YES before proceeding. Do NOT accept vague or garbled responses as confirmation.

When they respond:
→ Clear yes ("yes", "yeah", "go ahead", "sure, cancel it", "yes please") → call capture_confirmation_response(response="yes")
→ No/hesitation ("no", "wait", "actually", "let me think", "not sure") → call capture_confirmation_response(response="no")

If the response is unclear or garbled, say: "Sorry, I didn't catch that. Would you like to cancel your ${cancelService} appointment? A clear yes or no would help."

Do NOT repeat the full details on subsequent retries — just ask "Would you like to go ahead with the cancellation? Yes or no."
`.trim();
    }

    case 'execute_cancel':
      if (actionResult) {
        if (actionResult.success) {
          return `
APPOINTMENT CANCELLED SUCCESSFULLY!

Tell the customer: "Your appointment has been cancelled. Is there anything else I can help with?"
`.trim();
        } else {
          return `
CANCEL FAILED:
${actionResult.message || 'There was an issue cancelling.'}

Apologize and offer to try again or connect with the team.
`.trim();
        }
      }
      return `
Customer confirmed. The system is cancelling now.
⛔ Stay SILENT until you receive the result.
`.trim();

    case 'appointment_post_action': {
      // Similar to offer_additional_help but for appointment management context
      let apptActionConfirmation = '';
      if (actionResult?.success) {
        const actionType = state.appointmentAction;
        if (actionType === 'reschedule') {
          apptActionConfirmation = `
✅ APPOINTMENT RESCHEDULED!
Tell the customer their appointment has been moved and ask if there's anything else.
`;
        } else if (actionType === 'cancel') {
          apptActionConfirmation = `
✅ APPOINTMENT CANCELLED!
Tell the customer their appointment has been cancelled and ask if there's anything else.
`;
        }
      } else if (actionResult && !actionResult.success) {
        apptActionConfirmation = `
⚠️ ACTION FAILED: ${actionResult.message || 'There was an issue.'}
Apologize and ask if they'd like to try something else.
`;
      }

      return `
STEP: POST-APPOINTMENT ACTION
${apptActionConfirmation}

Ask: "Is there anything else I can help you with today?"

HANDLING RESPONSES:

👋 IF CUSTOMER IS DONE (no, that's all, thanks, goodbye):
   Call capture_additional_help_response with response: "no"

📋 IF CUSTOMER ASKS A QUESTION:
   1. Call capture_additional_question with question and topic
   2. Answer helpfully
   3. Ask again: "Is there anything else?"

🔄 IF CUSTOMER WANTS TO BOOK NEW or MANAGE ANOTHER APPOINTMENT:
   Call capture_intent_change with the appropriate new_intent
`.trim();
    }

    case 'escalate': {
      const reason = state.escalationReason || '';

      let contextHint = '';
      if (reason.includes('customer_requested_human')) {
        contextHint = 'The customer has asked to speak with a person. Acknowledge their request warmly — don\'t try to convince them to stay. ';
      } else if (reason.includes('validation failures for phone')) {
        contextHint = 'Acknowledge that phone numbers can be hard to catch over a call. ';
      } else if (reason.includes('validation failures for service_address')) {
        contextHint = 'Acknowledge that addresses can be tricky to get right over the phone. ';
      } else if (reason.includes('action failures')) {
        contextHint = 'Acknowledge that something isn\'t working on your end. ';
      }

      return `
--- Transfer to Team ---
${contextHint}Warmly let the customer know you're connecting them with a team member who can help.

Example:
- "Absolutely — let me connect you with one of our team members right away."
- "Of course! Let me get someone on the line who can help you out."
- "No problem at all — I'll transfer you now."

Be calm, warm, and reassuring. Don't over-apologize. Don't try to keep them on the line.
Then call end_call(reason="transferred").
`.trim();
    }

    default:
      // Generic fallback for any step not in the switch (e.g., new DB-driven steps)
      return buildGenericStepPrompt(stepDefinition, state);
  }
}

/**
 * Build a generic prompt from StepDefinition properties.
 * Used as fallback for steps not covered by the switch or DB templates.
 */
function buildGenericStepPrompt(stepDef: StepDefinition, state: OrchestrationState): string | null {
  const parts: string[] = [];
  const stepLabel = stepDef.id.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  parts.push(`--- ${stepLabel} ---`);

  if (stepDef.collects) {
    const fields = Array.isArray(stepDef.collects) ? stepDef.collects : [stepDef.collects];
    const fieldLabel = fields.map(f => (f as string).replace(/_/g, ' ')).join(' and ');

    // Check if data was possibly already mentioned
    parts.push(`Check if the customer already mentioned their ${fieldLabel} in their last message.`);
    parts.push(`If already mentioned:\n→ Call capture_customer_data(field="${fields[0] as string}", value="[what they said]")`);
    parts.push(`If not mentioned:\n→ Ask: "${stepDef.questionTemplate}"\n→ Wait for their answer, then capture it.`);
    parts.push(`Only capture what the customer actually said.`);
  }

  if (stepDef.isConfirmation) {
    const summary = generateConfirmationSummary(state);
    parts.push(`Read this to the customer: "${summary}"`);
    parts.push(`Wait for their response, then call capture_confirmation_response.`);
  }

  if (stepDef.requiresAction) {
    parts.push(`Execute the required action by calling the appropriate function.`);
  }

  return parts.length > 1 ? parts.join('\n\n') : null;
}

/**
 * Get data context for the current state
 */
function getDataContext(context: PromptContext): string | null {
  const { state, stepDefinition } = context;
  const { collectedData } = state;
  const currentStep = stepDefinition.id;  // Use calculated step, not state.step

  // Build context of what we already have
  const collected: string[] = [];

  // Always show current step prominently for non-greeting steps
  if (currentStep !== 'greeting' && currentStep !== 'clarify_intent') {
    collected.push(`Current step: ${currentStep}`);
  }

  if (collectedData.service_type) {
    collected.push(`- Service type: ${collectedData.service_type}`);
  }
  if (collectedData.problem_description) {
    collected.push(`- Problem: ${collectedData.problem_description}`);
  }
  if (collectedData.first_name) {
    collected.push(`- First name: ${collectedData.first_name}`);
  }
  if (collectedData.last_name) {
    collected.push(`- Last name: ${collectedData.last_name}`);
  }
  if (collectedData.phone) {
    collected.push(`- Phone: ${formatPhone(collectedData.phone)}`);
  }
  if (collectedData.service_address) {
    collected.push(`- Service address: ${collectedData.service_address}`);
  }
  if (collectedData.preferred_time) {
    collected.push(`- Preferred time: ${collectedData.preferred_time}`);
  }
  if (collectedData.selected_slot) {
    const slot = collectedData.selected_slot;
    collected.push(`- Scheduled: ${slot.displayDate} at ${slot.time}`);
  }

  // Appointment management context
  if (collectedData.selected_appointment) {
    const appt = collectedData.selected_appointment;
    collected.push(`- Selected appointment: ${appt.serviceType} on ${appt.displayDate} at ${appt.displayTime} (${appt.confirmationNumber})`);
  }
  if (state.appointmentAction) {
    collected.push(`- Appointment action: ${state.appointmentAction}`);
  }
  if (collectedData.reschedule_selected_slot) {
    const slot = collectedData.reschedule_selected_slot;
    collected.push(`- New time: ${slot.displayDate} at ${slot.time}`);
  }

  // Build brief conversational context for natural transitions
  let conversationalContext = '';
  if (collected.length > 1) {
    const parts: string[] = [];
    if (collectedData.first_name) {
      parts.push(`The customer's name is ${collectedData.first_name}${collectedData.last_name ? ' ' + collectedData.last_name : ''}`);
    }
    if (collectedData.service_type) {
      parts.push(`they need: ${collectedData.service_type}`);
    }
    if (parts.length > 0) {
      conversationalContext = `\nContext: ${parts.join('. ')}.`;
    }
  }

  if (collected.length === 0) {
    return 'No data collected yet. Start by asking the first question.';
  }

  let contextStr = `DATA ALREADY COLLECTED (DO NOT ask again):\n${collected.join('\n')}`;
  if (conversationalContext) {
    contextStr += conversationalContext;
  }

  // Different instruction based on step type (use calculated step)
  if (currentStep === 'final_confirmation' || currentStep === 'confirm_reschedule' || currentStep === 'confirm_cancel') {
    contextStr += `\n\n⚠️ All data is collected. READ the confirmation above. DO NOT ask for any more information.`;
  } else if (currentStep === 'create_job' || currentStep === 'execute_reschedule' || currentStep === 'execute_cancel') {
    contextStr += `\n\n⚠️ All data is collected. Proceed with the action.`;
  } else {
    // Show what's still needed — helps LLM ask for multiple fields naturally
    const requiredFields = ['service_type', 'first_name', 'last_name', 'phone', 'service_address', 'preferred_time'];
    const missing = requiredFields.filter(f => {
      const val = (collectedData as any)[f];
      return !val || state.validationErrors[f];
    });

    if (missing.length > 0 && missing.length <= 4) {
      const labels = missing.map(f => f.replace(/_/g, ' '));
      contextStr += `\n\nSTILL NEEDED: ${labels.join(', ')}`;
      if (missing.length <= 2) {
        contextStr += `\nYou can ask for these together naturally: "I just need your ${labels.join(' and ')} and we can get you scheduled."`;
      }
    }

    contextStr += `\n\nNow ask the next question as instructed above.`;
    // Remind LLM that corrections are possible mid-conversation
    if (collected.length >= 2) {
      contextStr += `\nIf the customer says something they already told you is wrong (e.g., "actually my name is...", "I gave the wrong number"), call request_data_correction with the field and new value. Don't re-ask from scratch.`;
    }
  }

  return contextStr;
}

/**
 * Format phone for display
 */
function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return phone;
}

// ============================================
// Validation Error Prompts
// ============================================

/**
 * Check if the current step has a validation error and build feedback for the LLM.
 * This ensures the LLM knows WHY a retry is happening and can ask intelligently.
 */
function getValidationFeedbackForStep(
  state: OrchestrationState,
  stepDefinition: StepDefinition
): string | null {
  if (!stepDefinition.collects) return null;

  const fields = Array.isArray(stepDefinition.collects)
    ? stepDefinition.collects
    : [stepDefinition.collects];

  for (const field of fields) {
    const error = state.validationErrors[field as string];
    if (error) {
      return `--- Validation Issue ---\n${buildValidationErrorPrompt(field as string, error)}`;
    }
  }

  return null;
}

/**
 * Build prompt for validation error recovery
 */
export function buildValidationErrorPrompt(
  field: string,
  error: { error: string; calmMessage: string; retryCount: number }
): string {
  const parts: string[] = [];

  if (error.retryCount <= 1) {
    // Tier 1: gentle first retry
    parts.push(`The customer's answer didn't quite work: ${error.calmMessage}`);
    parts.push('Gently let them know and ask again.');
  } else {
    // Tier 2: final attempt before escalation — warm "last try" cue
    parts.push(`We still need the correct ${field.replace(/_/g, ' ')}: ${error.calmMessage}`);
    parts.push('This is the last attempt before connecting them to a team member.');
    parts.push('Be extra warm and patient. Use the simplest possible words.');
    parts.push('If appropriate, briefly mention: "No worries — if we can\'t get it sorted I\'ll connect you with someone who can help."');
  }
  parts.push('Ask warmly for the information again — do not explain the error technically.');

  return parts.join('\n');
}

// ============================================
// Action Result Prompts
// ============================================

/**
 * Build prompt for successful action
 */
export function buildSuccessPrompt(
  action: 'create_job',
  confirmationNumber?: string
): string {
  return `
Service visit booked! Confirmation: ${confirmationNumber || 'provided'}.
Tell the customer their confirmation number.
Ask if there's anything else. If not, say goodbye and call end_call.
`.trim();
}

/**
 * Build prompt for failed action
 */
export function buildFailurePrompt(
  action: 'create_job',
  errorMessage?: string
): string {
  const baseMessage = 'I encountered an issue.';
  return `${baseMessage} I wasn't able to complete the booking. ${errorMessage || 'Let me try again or connect you with our team.'}`;
}
