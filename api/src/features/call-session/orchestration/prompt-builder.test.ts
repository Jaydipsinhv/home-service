/**
 * Prompt Builder Tests
 *
 * Tests the prompt generation for each conversation step.
 * All tests are pure — no mocking needed. The prompt builder
 * takes state + context in, returns instruction strings out.
 */

import { describe, it, expect, vi } from 'vitest';
import { buildPrompt, PromptContext, getTimeGreeting, buildValidationErrorPrompt } from './prompt-builder.js';
import { createInitialState, OrchestrationState, Step } from './types.js';
import { getStepDefinition } from './flow-definitions.js';

// ============================================
// Helpers
// ============================================

function makeContext(overrides: Partial<PromptContext> & { step?: Step } = {}): PromptContext {
  const step = overrides.step || 'greeting';
  const state = overrides.state || createInitialState('test-session');
  state.step = step;

  return {
    state,
    stepDefinition: getStepDefinition(step),
    question: '',
    simplify: false,
    ...overrides,
  };
}

function buildForStep(step: Step, stateOverrides?: Partial<OrchestrationState>, contextOverrides?: Partial<PromptContext>): string {
  const state = { ...createInitialState('test-session'), ...stateOverrides, step };
  const ctx = makeContext({ step, state, ...contextOverrides });
  return buildPrompt(ctx).instructions;
}

// ============================================
// Tests
// ============================================

describe('Prompt Builder', () => {

  // ------------------------------------------
  // getTimeGreeting
  // ------------------------------------------
  describe('getTimeGreeting', () => {
    it('returns a valid greeting string', () => {
      const result = getTimeGreeting('America/New_York');
      expect(['Good morning', 'Good afternoon', 'Good evening']).toContain(result);
    });

    it('falls back to ET for invalid timezone', () => {
      const result = getTimeGreeting('Invalid/Zone');
      expect(['Good morning', 'Good afternoon', 'Good evening']).toContain(result);
    });

    it('falls back to ET when no timezone provided', () => {
      const result = getTimeGreeting();
      expect(['Good morning', 'Good afternoon', 'Good evening']).toContain(result);
    });
  });

  // ------------------------------------------
  // Greeting step
  // ------------------------------------------
  describe('greeting step', () => {
    it('includes capture_greeting_data instructions', () => {
      const prompt = buildForStep('greeting');
      expect(prompt).toContain('capture_greeting_data');
      expect(prompt).toContain('intent');
    });

    it('includes agent name', () => {
      const prompt = buildForStep('greeting');
      // Default agent name is Alex
      expect(prompt).toContain('Alex');
    });

    it('uses trade context company name when available', () => {
      const prompt = buildForStep('greeting', {}, {
        tradeContext: {
          agentName: 'Sam',
          companyName: 'Bright Electric',
          resolvedTrade: null,
          services: [],
          promptTemplates: {},
          safetyRules: '',
          serviceExamples: '',
          serviceKeywords: '',
        } as any,
      });
      expect(prompt).toContain('Sam');
      expect(prompt).toContain('Bright Electric');
    });

    it('warns not to capture name when customer addresses agent', () => {
      const prompt = buildForStep('greeting');
      expect(prompt).toContain('Do NOT capture a name when the customer is addressing YOU');
    });
  });

  // ------------------------------------------
  // Service type step
  // ------------------------------------------
  describe('service_type step', () => {
    it('includes generic examples without trade context', () => {
      const prompt = buildForStep('service_type', {
        intent: 'BOOK_JOB',
        intentLocked: true,
      });
      expect(prompt).toContain('repairs, installations, or maintenance');
    });

    it('includes org service names when trade context loaded', () => {
      const prompt = buildForStep('service_type', {
        intent: 'BOOK_JOB',
        intentLocked: true,
      }, {
        tradeContext: {
          agentName: 'Alex',
          companyName: 'Test Co',
          resolvedTrade: { id: 1, name: 'Electrical', slug: 'electrical' },
          services: [
            { id: 1, name: 'Outlet Repair', matchKeywords: 'outlet' },
            { id: 2, name: 'Panel Upgrade', matchKeywords: 'panel' },
          ],
          promptTemplates: {},
          safetyRules: '',
          serviceExamples: '',
          serviceKeywords: '',
        } as any,
      });
      expect(prompt).toContain('outlet repair');
      expect(prompt).toContain('panel upgrade');
    });

    it('includes MULTI-FIELD capture instruction', () => {
      const prompt = buildForStep('service_type', {
        intent: 'BOOK_JOB',
        intentLocked: true,
      });
      expect(prompt).toContain('MULTI-FIELD');
      expect(prompt).toContain('capture_batch_data');
    });
  });

  // ------------------------------------------
  // Problem description step
  // ------------------------------------------
  describe('problem_description step', () => {
    it('includes context when service_type already collected', () => {
      const prompt = buildForStep('problem_description', {
        intent: 'BOOK_JOB',
        intentLocked: true,
        collectedData: { service_type: 'outlet repair' },
      });
      expect(prompt).toContain('outlet repair');
      expect(prompt).toContain('Acknowledge');
    });

    it('asks generic question when no service_type', () => {
      const prompt = buildForStep('problem_description', {
        intent: 'BOOK_JOB',
        intentLocked: true,
        collectedData: {},
      });
      expect(prompt).toContain('Can you tell me a bit more');
    });

    it('includes MULTI-FIELD instruction', () => {
      const prompt = buildForStep('problem_description', {
        intent: 'BOOK_JOB',
        intentLocked: true,
      });
      expect(prompt).toContain('MULTI-FIELD');
    });
  });

  // ------------------------------------------
  // Name steps
  // ------------------------------------------
  describe('full_name step', () => {
    it('asks for full name', () => {
      const prompt = buildForStep('full_name');
      expect(prompt).toContain('full name');
      expect(prompt).toContain('capture_customer_data');
    });

    it('includes MULTI-FIELD instruction', () => {
      const prompt = buildForStep('full_name');
      expect(prompt).toContain('MULTI-FIELD');
    });
  });

  describe('last_name step', () => {
    it('asks for last name specifically', () => {
      const prompt = buildForStep('last_name');
      expect(prompt).toContain('last name');
    });
  });

  // ------------------------------------------
  // Phone step
  // ------------------------------------------
  describe('phone step', () => {
    it('mentions word-to-digit conversion', () => {
      const prompt = buildForStep('phone');
      expect(prompt).toContain('words');
      expect(prompt).toContain('digits');
    });

    it('instructs not to read number back', () => {
      const prompt = buildForStep('phone');
      expect(prompt).toContain('NEVER read back or confirm the phone number');
    });

    it('includes MULTI-FIELD instruction', () => {
      const prompt = buildForStep('phone');
      expect(prompt).toContain('MULTI-FIELD');
    });
  });

  // ------------------------------------------
  // Service address step
  // ------------------------------------------
  describe('service_address step', () => {
    it('asks for service location', () => {
      const prompt = buildForStep('service_address');
      expect(prompt).toContain('address');
      expect(prompt).toContain('service');
    });

    it('includes MULTI-FIELD instruction', () => {
      const prompt = buildForStep('service_address');
      expect(prompt).toContain('MULTI-FIELD');
    });
  });

  // ------------------------------------------
  // Preferred time step
  // ------------------------------------------
  describe('preferred_time step', () => {
    it('asks when works best', () => {
      const prompt = buildForStep('preferred_time');
      expect(prompt).toContain('When works best');
    });

    it('skips asking when preference already captured', () => {
      const prompt = buildForStep('preferred_time', {
        collectedData: { preferred_time: 'tomorrow morning' },
      });
      expect(prompt).toContain('tomorrow morning');
      expect(prompt).toContain('get_availability');
    });

    it('includes MULTI-FIELD instruction when asking', () => {
      const prompt = buildForStep('preferred_time', {
        collectedData: {},
      });
      expect(prompt).toContain('MULTI-FIELD');
    });
  });

  // ------------------------------------------
  // Slot selection step
  // ------------------------------------------
  describe('slot_selection step', () => {
    it('without slots, instructs to call get_availability', () => {
      const prompt = buildForStep('slot_selection', {
        collectedData: { preferred_time: 'Monday' },
      });
      expect(prompt).toContain('get_availability');
      expect(prompt).toContain('YYYY-MM-DD');
    });

    it('with slots, presents them grouped by day', () => {
      const prompt = buildForStep('slot_selection', {
        collectedData: { preferred_time: 'Monday' },
      }, {
        availableSlots: [
          { slotId: 'slot-1', displayDate: 'Monday, Jan 20th', displayTime: '9:00 AM' },
          { slotId: 'slot-2', displayDate: 'Monday, Jan 20th', displayTime: '2:00 PM' },
          { slotId: 'slot-3', displayDate: 'Tuesday, Jan 21st', displayTime: '10:00 AM' },
        ],
      });
      expect(prompt).toContain('slot-1');
      expect(prompt).toContain('slot-2');
      expect(prompt).toContain('GROUP BY DAY');
      expect(prompt).toContain('capture_slot_selection');
    });

    it('with stale slots, indicates they are from previous search', () => {
      const prompt = buildForStep('slot_selection', {
        collectedData: { preferred_time: 'Monday' },
        lastSlotQueryEmpty: true,
      }, {
        availableSlots: [
          { slotId: 'slot-1', displayDate: 'Monday, Jan 20th', displayTime: '9:00 AM' },
        ],
      });
      expect(prompt).toContain('previous search');
    });

    it('with no slots available, suggests alternatives', () => {
      const prompt = buildForStep('slot_selection', {
        collectedData: { preferred_time: 'Monday' },
      }, {
        availableSlots: [],
      });
      expect(prompt).toContain('No Slots Available');
    });
  });

  // ------------------------------------------
  // Final confirmation step
  // ------------------------------------------
  describe('final_confirmation step', () => {
    const fullData = {
      service_type: 'outlet repair',
      first_name: 'John',
      last_name: 'Smith',
      phone: '5551234567',
      service_address: '123 Main St',
      preferred_time: 'Monday morning',
      selected_slot: {
        slotId: 'slot-1',
        date: '2025-01-20',
        time: '9:00 AM',
        displayDate: 'Monday, January 20th',
        displayTime: '9:00 AM',
      },
    };

    it('includes confirmation summary', () => {
      const prompt = buildForStep('final_confirmation', {
        collectedData: fullData,
        confirmation: { pending: true },
      });
      expect(prompt).toContain('John');
      expect(prompt).toContain('capture_confirmation_response');
    });

    it('after correction, does NOT re-read entire summary', () => {
      const prompt = buildForStep('final_confirmation', {
        collectedData: fullData,
        confirmation: { pending: true, correctedField: 'phone' },
      });
      expect(prompt).toContain('Re-Confirmation');
      expect(prompt).toContain('updated your phone');
      expect(prompt).not.toContain('Read this to the customer');
    });

    it('handles multi-field correction labels', () => {
      const prompt = buildForStep('final_confirmation', {
        collectedData: fullData,
        confirmation: { pending: true, correctedField: 'phone,first_name' },
      });
      expect(prompt).toContain('phone');
      expect(prompt).toContain('first name');
    });
  });

  // ------------------------------------------
  // Create job step
  // ------------------------------------------
  describe('create_job step', () => {
    it('without action result, instructs to call create_job', () => {
      const prompt = buildForStep('create_job');
      expect(prompt).toContain('create_job');
      expect(prompt).toContain('SILENT');
    });

    it('with success result, includes confirmation number', () => {
      const prompt = buildForStep('create_job', {}, {
        actionResult: { success: true, confirmationNumber: 'JOB-123' },
      });
      expect(prompt).toContain('JOB-123');
      expect(prompt).toContain('confirmed');
    });

    it('with failure result, instructs to apologize', () => {
      const prompt = buildForStep('create_job', {}, {
        actionResult: { success: false, message: 'Slot no longer available' },
      });
      expect(prompt).toContain('FAILED');
      expect(prompt).toContain('Apologize');
    });
  });

  // ------------------------------------------
  // Offer additional help step
  // ------------------------------------------
  describe('offer_additional_help step', () => {
    it('with confirmation number, tells agent to share it', () => {
      const prompt = buildForStep('offer_additional_help', {}, {
        actionResult: { success: true, confirmationNumber: 'JOB-456' },
      });
      expect(prompt).toContain('JOB-456');
      expect(prompt).toContain('anything else');
    });

    it('without action result, asks if anything else', () => {
      const prompt = buildForStep('offer_additional_help');
      expect(prompt).toContain('anything else');
      expect(prompt).toContain('capture_additional_help_response');
    });
  });

  // ------------------------------------------
  // End call step
  // ------------------------------------------
  describe('end_call step', () => {
    it('includes goodbye with customer name when available', () => {
      const prompt = buildForStep('end_call', {
        collectedData: { first_name: 'Sarah' },
      });
      expect(prompt).toContain('Sarah');
      expect(prompt).toContain('end_call');
    });

    it('uses generic goodbye when no name', () => {
      const prompt = buildForStep('end_call', { collectedData: {} });
      expect(prompt).toContain('end_call');
      expect(prompt).not.toContain('undefined');
    });
  });

  // ------------------------------------------
  // Escalate step
  // ------------------------------------------
  describe('escalate step', () => {
    it('includes transfer language', () => {
      const prompt = buildForStep('escalate');
      expect(prompt).toContain('connect');
      expect(prompt).toContain('end_call');
    });

    it('adapts for customer-requested escalation', () => {
      const prompt = buildForStep('escalate', {
        escalationReason: 'customer_requested_human',
      });
      expect(prompt).toContain('asked to speak with a person');
    });

    it('adapts for phone validation failures', () => {
      const prompt = buildForStep('escalate', {
        escalationReason: 'validation failures for phone',
      });
      expect(prompt).toContain('phone numbers');
    });
  });

  // ------------------------------------------
  // Validation feedback
  // ------------------------------------------
  describe('buildValidationErrorPrompt', () => {
    it('tier 1: gentle retry on first failure', () => {
      const result = buildValidationErrorPrompt('phone', {
        error: 'Invalid phone',
        calmMessage: 'That doesn\'t look like a complete phone number.',
        retryCount: 1,
      });
      expect(result).toContain('Gently');
      expect(result).not.toContain('last attempt');
    });

    it('tier 2: warm last-try cue on repeated failure', () => {
      const result = buildValidationErrorPrompt('phone', {
        error: 'Invalid phone',
        calmMessage: 'That doesn\'t look like a complete phone number.',
        retryCount: 2,
      });
      expect(result).toContain('last attempt');
      expect(result).toContain('connect');
    });
  });

  // ------------------------------------------
  // Data context
  // ------------------------------------------
  describe('data context', () => {
    it('shows collected data as DO NOT ask again', () => {
      const prompt = buildForStep('phone', {
        collectedData: {
          service_type: 'outlet repair',
          first_name: 'John',
          last_name: 'Smith',
        },
      });
      expect(prompt).toContain('DO NOT ask again');
      expect(prompt).toContain('outlet repair');
      expect(prompt).toContain('John');
    });

    it('shows STILL NEEDED when few fields remain', () => {
      const prompt = buildForStep('phone', {
        collectedData: {
          service_type: 'outlet repair',
          first_name: 'John',
          last_name: 'Smith',
          service_address: '123 Main St',
        },
      });
      expect(prompt).toContain('STILL NEEDED');
      expect(prompt).toContain('phone');
      expect(prompt).toContain('preferred time');
    });

    it('suggests asking together when 2 fields remain', () => {
      const prompt = buildForStep('phone', {
        collectedData: {
          service_type: 'outlet repair',
          first_name: 'John',
          last_name: 'Smith',
          service_address: '123 Main St',
        },
      });
      expect(prompt).toContain('I just need your');
      expect(prompt).toContain('and');
    });

    it('does not show STILL NEEDED when many fields remain', () => {
      const prompt = buildForStep('service_type', {
        intent: 'BOOK_JOB',
        intentLocked: true,
        collectedData: {},
      });
      // 6 fields remain — too many to show STILL NEEDED
      expect(prompt).not.toContain('STILL NEEDED');
    });
  });

  // ------------------------------------------
  // Emotional context
  // ------------------------------------------
  describe('emotional context', () => {
    it('adds anxious instructions', () => {
      const prompt = buildForStep('phone', {}, {
        emotionalContext: { emotion: 'anxious', confusion: 0, urgency: 'low' },
      });
      expect(prompt).toContain('anxious');
      expect(prompt).toContain('calm');
    });

    it('adds confusion tier 2 instructions', () => {
      const prompt = buildForStep('phone', {}, {
        emotionalContext: { emotion: 'neutral', confusion: 2, urgency: 'low' },
      });
      expect(prompt).toContain('very simple language');
    });
  });

  // ------------------------------------------
  // Simplification
  // ------------------------------------------
  describe('simplification', () => {
    it('adds simplified language instructions when simplify=true', () => {
      const prompt = buildForStep('phone', {}, { simplify: true });
      expect(prompt).toContain('SIMPLE language');
      expect(prompt).toContain('Short sentences');
    });
  });

  // ------------------------------------------
  // Single question rule
  // ------------------------------------------
  describe('single question rule', () => {
    it('includes single question rule for data steps', () => {
      const prompt = buildForStep('phone');
      expect(prompt).toContain('SINGLE QUESTION RULE');
    });

    it('does NOT include single question rule for greeting', () => {
      const prompt = buildForStep('greeting');
      expect(prompt).not.toContain('SINGLE QUESTION RULE');
    });

    it('does NOT include single question rule for create_job', () => {
      const prompt = buildForStep('create_job');
      expect(prompt).not.toContain('SINGLE QUESTION RULE');
    });
  });

  // ------------------------------------------
  // BuiltPrompt metadata
  // ------------------------------------------
  describe('BuiltPrompt metadata', () => {
    it('isGreeting=true for greeting step', () => {
      const ctx = makeContext({ step: 'greeting' });
      const result = buildPrompt(ctx);
      expect(result.isGreeting).toBe(true);
    });

    it('isGreeting=false for other steps', () => {
      const ctx = makeContext({ step: 'phone' });
      const result = buildPrompt(ctx);
      expect(result.isGreeting).toBe(false);
    });

    it('isActionStep=true for create_job', () => {
      const stepDef = getStepDefinition('create_job');
      const ctx = makeContext({ step: 'create_job', stepDefinition: stepDef });
      const result = buildPrompt(ctx);
      expect(result.isActionStep).toBe(true);
    });

    it('continuationType comes from step definition', () => {
      const stepDef = getStepDefinition('slot_selection');
      const ctx = makeContext({ step: 'slot_selection', stepDefinition: stepDef });
      const result = buildPrompt(ctx);
      expect(result.continuationType).toBe(stepDef.continuationType || 'brief');
    });
  });
});
