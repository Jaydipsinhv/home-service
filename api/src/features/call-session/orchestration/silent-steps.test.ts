/**
 * Silent Steps Tests
 *
 * Tests for Issue #1: LLM Speaking When It Should Be Silent
 *
 * These tests verify:
 * 1. Silent steps are correctly identified
 * 2. Action step prompts contain "stay SILENT" instruction
 * 3. offer_additional_help includes action confirmation when actionResult exists
 * 4. No "stay SILENT" in prompts after action completes
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  SILENT_STEPS,
  isSilentStep,
  Step,
  createInitialState,
  OrchestrationState
} from './types.js';
import { buildPrompt, PromptContext } from './prompt-builder.js';
import { getStepDefinition } from './flow-definitions.js';
import { OrchestrationEngine } from './orchestration.engine.js';

// ============================================
// Silent Step Detection Tests
// ============================================

describe('Silent Step Detection', () => {
  describe('SILENT_STEPS constant', () => {
    it('should include all action steps that need silence', () => {
      expect(SILENT_STEPS).toContain('create_job');
    });

    it('should NOT include data collection steps', () => {
      expect(SILENT_STEPS).not.toContain('full_name');
      expect(SILENT_STEPS).not.toContain('phone');
      expect(SILENT_STEPS).not.toContain('service_address');
      expect(SILENT_STEPS).not.toContain('service_type');
    });

    it('should NOT include conversation steps', () => {
      expect(SILENT_STEPS).not.toContain('greeting');
      expect(SILENT_STEPS).not.toContain('clarify_intent');
      expect(SILENT_STEPS).not.toContain('final_confirmation');
      expect(SILENT_STEPS).not.toContain('offer_additional_help');
      expect(SILENT_STEPS).not.toContain('end_call');
    });
  });

  describe('isSilentStep function', () => {
    it('should return true for silent steps', () => {
      expect(isSilentStep('create_job')).toBe(true);
    });

    it('should return false for non-silent steps', () => {
      expect(isSilentStep('greeting')).toBe(false);
      expect(isSilentStep('full_name')).toBe(false);
      expect(isSilentStep('phone')).toBe(false);
      expect(isSilentStep('service_address')).toBe(false);
      expect(isSilentStep('service_type')).toBe(false);
      expect(isSilentStep('final_confirmation')).toBe(false);
      expect(isSilentStep('offer_additional_help')).toBe(false);
      expect(isSilentStep('end_call')).toBe(false);
    });
  });
});

// ============================================
// Action Step Prompt Tests
// ============================================

describe('Action Step Prompts', () => {
  function createContextForStep(step: Step, actionResult?: any): PromptContext {
    const state = createInitialState('test-session');
    state.intent = 'BOOK_JOB';
    state.step = step;
    state.collectedData = {
      service_type: 'electrical',
      problem_description: 'outlet not working',
      first_name: 'John',
      last_name: 'Doe',
      phone: '5551234567',
      service_address: '123 Main St',
      preferred_time: 'tomorrow morning'
    };

    if (actionResult) {
      state.actionResults = actionResult;
    }

    return {
      state,
      stepDefinition: getStepDefinition(step),
      question: 'Test question',
      simplify: false,
      actionResult
    };
  }

  describe('create_job step', () => {
    it('should contain "stay SILENT" when no action result', () => {
      const context = createContextForStep('create_job');
      const prompt = buildPrompt(context);

      expect(prompt.instructions).toContain('stay SILENT until you receive the result');
    });

    it('should NOT contain "stay SILENT" after successful action', () => {
      const context = createContextForStep('create_job', {
        success: true,
        confirmationNumber: 'ABC123',
        message: 'Job booked'
      });
      const prompt = buildPrompt(context);

      expect(prompt.instructions).not.toContain('stay SILENT');
      expect(prompt.instructions).toContain('JOB BOOKED');
    });

    it('should NOT contain "stay SILENT" after failed action', () => {
      const context = createContextForStep('create_job', {
        success: false,
        message: 'Slot no longer available'
      });
      const prompt = buildPrompt(context);

      expect(prompt.instructions).not.toContain('stay SILENT');
      expect(prompt.instructions).toContain('JOB BOOKING FAILED');
    });
  });
});

// ============================================
// Action Confirmation in offer_additional_help Tests
// ============================================

describe('offer_additional_help Action Confirmation', () => {
  function createOfferHelpContext(actionResult?: any): PromptContext {
    const state = createInitialState('test-session');
    state.intent = 'BOOK_JOB';
    state.step = 'offer_additional_help';
    state.collectedData = {
      first_name: 'John',
      last_name: 'Doe'
    };

    if (actionResult) {
      state.actionResults = actionResult;
    }

    return {
      state,
      stepDefinition: getStepDefinition('offer_additional_help'),
      question: 'Is there anything else I can help you with?',
      simplify: false,
      actionResult
    };
  }

  it('should include confirmation message when job booking succeeded', () => {
    const context = createOfferHelpContext({
      success: true,
      confirmationNumber: 'CONF123'
    });
    const prompt = buildPrompt(context);

    expect(prompt.instructions).toContain('SERVICE VISIT BOOKED SUCCESSFULLY');
    expect(prompt.instructions).toContain('CONF123');
    expect(prompt.instructions).toContain('all set');
  });

  it('should fall through to standard offer_help when action succeeded without confirmation number', () => {
    const context = createOfferHelpContext({
      success: true
    });
    const prompt = buildPrompt(context);

    // Without a confirmation number, the prompt builder falls through to the
    // standard offer_additional_help prompt (no special success banner)
    expect(prompt.instructions).not.toContain('SERVICE VISIT BOOKED SUCCESSFULLY');
    expect(prompt.instructions).toContain('Is there anything else');
  });

  it('should NOT include confirmation when no action result', () => {
    const context = createOfferHelpContext();
    const prompt = buildPrompt(context);

    expect(prompt.instructions).not.toContain('ACTION COMPLETED SUCCESSFULLY');
    expect(prompt.instructions).toContain('Is there anything else');
  });

  it('should NOT include confirmation for failed action', () => {
    const context = createOfferHelpContext({
      success: false,
      message: 'Action failed'
    });
    const prompt = buildPrompt(context);

    // Failed actions shouldn't reach offer_additional_help with success message
    expect(prompt.instructions).not.toContain('SERVICE VISIT BOOKED SUCCESSFULLY');
  });

  it('should ask "anything else?" after confirmation', () => {
    const context = createOfferHelpContext({
      success: true,
      confirmationNumber: 'ABC999'
    });
    const prompt = buildPrompt(context);

    expect(prompt.instructions).toContain('Is there anything else I can help with');
  });
});

// ============================================
// Integration Test: Full Booking Flow Silent Behavior
// ============================================

describe('Booking Flow Silent Behavior Integration', () => {
  /**
   * These tests verify the end-to-end behavior using buildPrompt directly
   * since the OrchestrationEngine flow is complex and requires many steps.
   *
   * The unit tests above already verify each component works correctly.
   * These integration tests verify the prompt content at key moments.
   */

  it('should produce silent prompt when at create_job step ready to execute', () => {
    // Create state as if we've reached create_job step with confirmation
    const state = createInitialState('test-session');
    state.intent = 'BOOK_JOB';
    state.step = 'create_job';
    state.confirmation = { pending: false, response: 'yes' };
    state.collectedData = {
      first_name: 'John',
      last_name: 'Doe',
      phone: '5551234567',
      service_type: 'electrical',
      problem_description: 'outlet not working',
      service_address: '123 Main St',
      preferred_time: 'tomorrow morning',
      selected_slot: {
        slotId: 'slot1',
        date: '2024-01-20',
        time: '10:00 AM',
        displayDate: 'Tomorrow'
      }
    };

    const context: PromptContext = {
      state,
      stepDefinition: getStepDefinition('create_job'),
      question: 'Creating job',
      simplify: false,
      actionResult: undefined // No result yet - about to execute
    };

    const prompt = buildPrompt(context);

    // The prompt should contain "stay SILENT" because action hasn't executed yet
    expect(prompt.instructions).toContain('stay SILENT until you receive the result');
  });

  it('should produce speaking prompt after job booking success via offer_additional_help', () => {
    // After job booking succeeds, the step advances to offer_additional_help
    // and actionResults is set with the success data
    const state = createInitialState('test-session');
    state.intent = 'BOOK_JOB';
    state.step = 'offer_additional_help';
    state.actionResults = {
      success: true,
      confirmationNumber: 'TEST123',
      message: 'Job booked successfully'
    };
    state.collectedData = {
      first_name: 'John',
      last_name: 'Doe'
    };

    const context: PromptContext = {
      state,
      stepDefinition: getStepDefinition('offer_additional_help'),
      question: 'Anything else?',
      simplify: false,
      actionResult: state.actionResults
    };

    const prompt = buildPrompt(context);

    // Should NOT contain "stay SILENT"
    expect(prompt.instructions).not.toContain('stay SILENT');

    // Should contain confirmation details
    expect(prompt.instructions).toContain('TEST123');
    expect(prompt.instructions).toContain('all set');
    expect(prompt.instructions).toContain('SERVICE VISIT BOOKED SUCCESSFULLY');
  });

  it('should produce speaking prompt after job booking failure', () => {
    // When job booking fails, we stay at create_job but with actionResult
    const state = createInitialState('test-session');
    state.intent = 'BOOK_JOB';
    state.step = 'create_job';
    state.actionResults = {
      success: false,
      message: 'Slot no longer available'
    };

    const context: PromptContext = {
      state,
      stepDefinition: getStepDefinition('create_job'),
      question: 'Job booking failed',
      simplify: false,
      actionResult: state.actionResults
    };

    const prompt = buildPrompt(context);

    // Should NOT contain "stay SILENT" - need to tell customer about failure
    expect(prompt.instructions).not.toContain('stay SILENT');

    // Should contain failure info
    expect(prompt.instructions).toContain('JOB BOOKING FAILED');
    expect(prompt.instructions).toContain('Slot no longer available');
  });
});

// ============================================
// Voice Provider Silent Step Detection Tests
// ============================================

describe('Voice Provider Silent Step Detection Logic', () => {
  /**
   * This tests the logic used in openai-voice.provider.ts
   * to detect if a step should be silent
   */

  function shouldSkipResponseCreate(instructions: string): boolean {
    return instructions.includes('stay SILENT until you receive the result');
  }

  it('should detect silent instruction in create_job prompt', () => {
    const silentPrompt = `
Customer confirmed. Call create_job now with the collected data.

⛔ CRITICAL RULES:
1. Call ONLY create_job.
2. Do NOT speak while processing - stay SILENT until you receive the result.
3. After the function completes, you will receive success/failure instructions.
`;
    expect(shouldSkipResponseCreate(silentPrompt)).toBe(true);
  });

  it('should NOT detect silent instruction in success prompt', () => {
    const successPrompt = `
JOB BOOKED ✅
Confirmation number: ABC123

Say briefly: "Great, your job is confirmed!"
The system will provide detailed confirmation in the next step.
`;
    expect(shouldSkipResponseCreate(successPrompt)).toBe(false);
  });

  it('should NOT detect silent instruction in offer_additional_help prompt', () => {
    const offerHelpPrompt = `
STEP: OFFER ADDITIONAL HELP

Ask: "Is there anything else I can help you with today?"

STOP and WAIT for customer to respond.
`;
    expect(shouldSkipResponseCreate(offerHelpPrompt)).toBe(false);
  });
});
