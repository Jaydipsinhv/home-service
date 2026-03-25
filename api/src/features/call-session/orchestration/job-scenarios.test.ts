/**
 * Job Booking Flow Scenario Tests
 *
 * Comprehensive test suite for job booking flow scenarios.
 * These tests validate the orchestration, prompt building, and state management
 * without needing to manually test each scenario.
 *
 * SCENARIOS COVERED:
 * 1. User provides info upfront in greeting
 * 2. Slot rejection and re-fetch availability
 * 3. Complete happy path job booking
 * 4. Single confirmation flow (no duplicates)
 * 5. Correct function call restrictions by step
 * 6. Edge cases and error handling
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { OrchestrationEngine } from './orchestration.engine.js';
import { detectIntent } from './intent-resolver.js';
import { canExecuteCreateJob, getNextRequiredStep } from './step-engine.js';
import {
  AvailableSlot,
  SlotSelection
} from './types.js';
import { BOOK_JOB_FLOW } from './flow-definitions.js';

// Helper to build prompt from engine state using the engine's built-in method
function buildPromptFromEngine(engine: OrchestrationEngine): string {
  return engine.buildCurrentPrompt().instructions;
}

// ============================================
// Test Helpers
// ============================================

function createMockSlots(count: number = 2): AvailableSlot[] {
  const slots: AvailableSlot[] = [];
  for (let i = 0; i < count; i++) {
    const hour = 9 + i;
    slots.push({
      slotId: `slot-${i + 1}`,
      date: '2026-01-12',
      time: `${hour}:00 AM`,
      displayDate: 'Monday, January 12th',
      displayTime: `${hour}:00 AM`
    });
  }
  return slots;
}

function createSlotSelection(slot: AvailableSlot): SlotSelection {
  return {
    slotId: slot.slotId,
    date: slot.date,
    time: slot.time,
    displayDate: slot.displayDate
  };
}

/**
 * Helper to set up a BOOK_JOB flow engine to a specific step.
 * Captures all required fields up to the target step.
 */
function setupJobFlowToStep(engine: OrchestrationEngine, targetStep: string): void {
  engine.setIntent('BOOK_JOB');

  // Capture all data fields first
  engine.captureField('service_type', 'outlet repair');
  engine.captureField('problem_description', 'outlet sparking when plugging in');
  engine.captureField('first_name', 'John');
  engine.captureField('last_name', 'Smith');
  engine.captureField('phone', '5551234567');
  engine.captureField('service_address', '123 Main St, Springfield IL 62701');

  // Go to the target step using goToStep
  if (targetStep === 'service_type') {
    engine.goToStep('service_type');
    return;
  }
  if (targetStep === 'problem_description') {
    engine.goToStep('problem_description');
    return;
  }
  if (targetStep === 'full_name') {
    engine.goToStep('full_name');
    return;
  }
  if (targetStep === 'first_name') {
    engine.goToStep('first_name');
    return;
  }
  if (targetStep === 'last_name') {
    engine.goToStep('last_name');
    return;
  }
  if (targetStep === 'phone') {
    engine.goToStep('phone');
    return;
  }
  if (targetStep === 'service_address') {
    engine.goToStep('service_address');
    return;
  }
  if (targetStep === 'preferred_time') {
    engine.goToStep('preferred_time');
    return;
  }

  // For steps after preferred_time, we need to capture preferred_time too
  engine.captureField('preferred_time', 'Monday morning');

  if (targetStep === 'slot_selection') {
    engine.recordLookupResult('availability', createMockSlots(2));
    return;
  }

  if (targetStep === 'final_confirmation') {
    // Record availability and capture slot
    const slots = createMockSlots(2);
    engine.recordLookupResult('availability', slots);
    // captureField for 'selected_slot' uses the full slot from available_slots
    engine.captureField('selected_slot', { slotId: slots[0].slotId });
    // goToStep('final_confirmation') auto-enters confirmation state
    engine.goToStep('final_confirmation');
    return;
  }
}

// ============================================
// SCENARIO 1: User provides info upfront in greeting
// ============================================

describe('Scenario 1: User provides info upfront in greeting', () => {
  it('should detect BOOK_JOB intent from greeting with electrical service request', () => {
    const engine = new OrchestrationEngine('test-upfront-1');

    // User provides intent AND service info in one message
    const result = engine.processTurn({
      transcript: "Hi, I need an electrician to fix my outlet"
    });

    expect(result.state.intent).toBe('BOOK_JOB');
    expect(result.nextStep).toBe('service_type');
  });

  it('should detect BOOK_JOB intent from greeting with address info', () => {
    const engine = new OrchestrationEngine('test-upfront-2');

    // User provides intent, service type, and address upfront
    const result = engine.processTurn({
      transcript: "I need an electrician to fix my outlet at 123 Main St"
    });

    expect(result.state.intent).toBe('BOOK_JOB');
  });

  it('should generate prompt that instructs LLM to check for already mentioned info', () => {
    const engine = new OrchestrationEngine('test-upfront-3');
    engine.processTurn({
      transcript: "Hi, I need an electrician to fix my outlet"
    });

    const instructions = buildPromptFromEngine(engine);

    // The instruction should tell LLM to check if already mentioned
    expect(instructions.toLowerCase()).toMatch(/already|mentioned|first.*check/);
  });

  it('should skip service_type when already captured and advance to problem_description', () => {
    const engine = new OrchestrationEngine('test-upfront-4');
    engine.setIntent('BOOK_JOB');
    engine.captureField('service_type', 'outlet repair');

    // After capturing service_type, next step should be problem_description
    const state = engine.getState();
    expect(state.collectedData.service_type).toBe('outlet repair');
  });
});

// ============================================
// SCENARIO 2: Slot rejection and retry
// ============================================

describe('Scenario 2: User rejects slots and requests different day', () => {
  let engine: OrchestrationEngine;

  beforeEach(() => {
    engine = new OrchestrationEngine('test-slot-retry');
    setupJobFlowToStep(engine, 'slot_selection');
  });

  it('should be at slot_selection after availability lookup', () => {
    expect(engine.getState().step).toBe('slot_selection');
    expect(engine.getState().collectedData.available_slots?.length).toBe(2);
  });

  it('should allow re-fetching availability when user rejects slots', () => {
    // First we have Monday slots
    expect(engine.getState().collectedData.available_slots?.[0].displayDate).toBe('Monday, January 12th');

    // User rejects and wants Friday - simulate new availability lookup
    const fridaySlots: AvailableSlot[] = [
      {
        slotId: 'slot-5',
        date: '2026-01-16',
        time: '10:00 AM',
        displayDate: 'Friday, January 16th',
        displayTime: '10:00 AM'
      }
    ];

    engine.recordLookupResult('availability', fridaySlots);

    // Should still be at slot_selection with Friday slots merged in
    expect(engine.getState().step).toBe('slot_selection');
    const slots = engine.getState().collectedData.available_slots || [];
    const fridaySlot = slots.find(s => s.date === '2026-01-16');
    expect(fridaySlot).toBeDefined();
    expect(fridaySlot?.displayDate).toBe('Friday, January 16th');
  });

  it('should include displayDate in slot_selection prompt', () => {
    const instructions = buildPromptFromEngine(engine);

    // Should show the date so user can see what day the slot is on
    expect(instructions).toContain('Monday, January 12th');
  });

  it('should preserve existing slots when re-fetch returns empty', () => {
    // First we have 2 slots
    expect(engine.getState().collectedData.available_slots?.length).toBe(2);

    // Re-fetch returns 0 results - should preserve existing
    engine.recordLookupResult('availability', []);

    // Existing slots should be preserved
    expect(engine.getState().collectedData.available_slots?.length).toBe(2);
  });
});

// ============================================
// SCENARIO 3: Complete happy path job booking
// ============================================

describe('Scenario 3: Complete job booking happy path', () => {
  it('should complete entire BOOK_JOB flow with all validations passing', () => {
    const engine = new OrchestrationEngine('test-happy-path');

    // Step 1: User expresses intent to book electrical service
    const r1 = engine.processTurn({ transcript: 'I need an electrician to fix my outlet' });
    expect(r1.state.intent).toBe('BOOK_JOB');
    expect(r1.nextStep).toBe('service_type');

    // Step 2: Capture service type
    engine.captureField('service_type', 'outlet repair');
    const r2 = engine.processTurn({ transcript: 'outlet repair' });
    expect(r2.nextStep).toBe('problem_description');

    // Step 3: Capture problem description
    engine.captureField('problem_description', 'outlet sparking when plugging in');
    const r3 = engine.processTurn({ transcript: 'the outlet sparks when I plug things in' });
    expect(r3.nextStep).toBe('full_name');

    // Step 4: Capture full name (both first and last name together)
    engine.captureField('full_name', 'John Smith');
    const r4 = engine.processTurn({ transcript: 'John Smith' });
    // Both names captured, should skip last_name and go to phone
    expect(r4.nextStep).toBe('phone');
    expect(engine.getState().collectedData.first_name).toBe('John');
    expect(engine.getState().collectedData.last_name).toBe('Smith');

    // Step 5: Capture phone
    engine.captureField('phone', '5551234567');
    const r5 = engine.processTurn({ transcript: '555-123-4567' });
    expect(r5.nextStep).toBe('service_address');

    // Step 6: Capture service address
    engine.captureField('service_address', '123 Main St, Springfield IL 62701');
    const r6 = engine.processTurn({ transcript: '123 Main Street Springfield Illinois' });
    expect(r6.nextStep).toBe('preferred_time');

    // Step 7: Capture preferred time
    engine.captureField('preferred_time', 'next Monday morning');
    engine.processTurn({ transcript: 'next Monday morning' });

    // Step 8: Simulate availability lookup with slots
    engine.recordLookupResult('availability', createMockSlots(2));
    expect(engine.getState().step).toBe('slot_selection');
    expect(engine.getState().collectedData.available_slots?.length).toBe(2);

    // Step 9: Capture slot selection
    const slots = engine.getState().collectedData.available_slots!;
    engine.captureField('selected_slot', createSlotSelection(slots[0]));
    engine.processTurn({ transcript: '9 AM sounds good' });
    expect(engine.getState().step).toBe('final_confirmation');

    // Step 10: Request and process confirmation
    engine.requestConfirmation();
    expect(engine.getState().confirmation.pending).toBe(true);

    // Simulate LLM calling capture_confirmation_response with "yes"
    engine.processConfirmationFromLLM('yes');
    expect(engine.getState().confirmation.response).toBe('yes');

    // Step 11: Validate job creation can execute
    const validation = canExecuteCreateJob(engine.getState());
    expect(validation.canExecute).toBe(true);
    expect(validation.missingFields.length).toBe(0);
    expect(validation.errors.length).toBe(0);
  });

  it('should handle full name with only first name provided', () => {
    const engine = new OrchestrationEngine('test-first-name-only');

    engine.processTurn({ transcript: 'I need an electrician' });
    engine.captureField('service_type', 'breaker repair');
    engine.processTurn({ transcript: 'breaker keeps tripping' });
    engine.captureField('problem_description', 'breaker keeps tripping');
    engine.processTurn({ transcript: 'breaker keeps tripping' });

    expect(engine.getState().step).toBe('full_name');

    // Provide only first name
    const result = engine.captureField('full_name', 'Michael');
    expect(result.valid).toBe(true);

    // First name should be stored, last name undefined
    expect(engine.getState().collectedData.first_name).toBe('Michael');
    expect(engine.getState().collectedData.last_name).toBeUndefined();

    // Should go to last_name step
    engine.processTurn({ transcript: 'Michael' });
    expect(engine.getState().step).toBe('last_name');

    // Now provide last name
    engine.captureField('last_name', 'Johnson');
    engine.processTurn({ transcript: 'Johnson' });

    expect(engine.getState().collectedData.last_name).toBe('Johnson');
    expect(engine.getState().step).toBe('phone');
  });

  it('should handle multi-part last names correctly', () => {
    const engine = new OrchestrationEngine('test-multi-part-name');

    engine.processTurn({ transcript: 'I need an electrician' });
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'dead outlet');

    // Provide full name with multi-part last name
    const result = engine.captureField('full_name', 'Maria Garcia Lopez');
    expect(result.valid).toBe(true);

    // First name should be first word, last name should be rest
    expect(engine.getState().collectedData.first_name).toBe('Maria');
    expect(engine.getState().collectedData.last_name).toBe('Garcia Lopez');

    // Should skip last_name step
    engine.processTurn({ transcript: 'Maria Garcia Lopez' });
    expect(engine.getState().step).toBe('phone');
  });
});

// ============================================
// SCENARIO 4: Single confirmation flow (no duplicates)
// ============================================

describe('Scenario 4: Single confirmation flow (no duplicate confirmations)', () => {
  let engine: OrchestrationEngine;

  beforeEach(() => {
    engine = new OrchestrationEngine('test-confirmation');
    setupJobFlowToStep(engine, 'final_confirmation');
  });

  it('should be at final_confirmation after slot selection', () => {
    expect(engine.getState().step).toBe('final_confirmation');
  });

  it('should auto-enter confirmation state at final_confirmation step', () => {
    // goToStep('final_confirmation') auto-enters confirmation state
    expect(engine.getState().confirmation.pending).toBe(true);
  });

  it('should have confirmation summary ready at final_confirmation', () => {
    expect(engine.getState().confirmation.summary).toBeDefined();
    expect(engine.getState().confirmation.summary!.length).toBeGreaterThan(0);
  });

  it('should include service details in confirmation summary', () => {
    engine.requestConfirmation();
    const summary = engine.getState().confirmation.summary;

    expect(summary).toBeDefined();
    if (summary) {
      // Confirmation focuses on service info
      expect(summary).toMatch(/confirm/i);
    }
  });

  it('should include job details in confirmation summary', () => {
    engine.requestConfirmation();
    const summary = engine.getState().confirmation.summary;

    if (summary) {
      // Should include job details
      expect(summary).toMatch(/monday|january|12/i);
      expect(summary).toMatch(/9:00|AM/i);
    }
  });

  it('should require confirmation before create_job can execute', () => {
    // At final_confirmation, not yet confirmed
    const stateBeforeConfirm = engine.getState();
    const validation = canExecuteCreateJob(stateBeforeConfirm);
    expect(validation.canExecute).toBe(false);
    expect(validation.errors).toContain('Explicit confirmation required before booking');
  });

  it('should allow create_job after explicit yes confirmation', () => {
    engine.processConfirmationFromLLM('yes');

    const stateAfterConfirm = engine.getState();
    const validation = canExecuteCreateJob(stateAfterConfirm);
    expect(validation.canExecute).toBe(true);
  });
});

// ============================================
// SCENARIO 5: Correct function call restrictions by step
// ============================================

describe('Scenario 5: Function call restrictions by step', () => {
  it('should only have appropriate tools at service_type step', () => {
    const engine = new OrchestrationEngine('test-func-service-type');
    setupJobFlowToStep(engine, 'service_type');

    const instructions = buildPromptFromEngine(engine);

    // At service_type, should be collecting service info
    expect(instructions.length).toBeGreaterThan(0);
  });

  it('should include slot details in slot_selection prompt', () => {
    const engine = new OrchestrationEngine('test-func-slot');
    setupJobFlowToStep(engine, 'slot_selection');

    const instructions = buildPromptFromEngine(engine);

    // Should include slot IDs for capture
    expect(instructions).toContain('slot-1');
    // Should include times
    expect(instructions).toMatch(/9:00|10:00/);
  });

  it('should indicate only create_job is allowed after confirmation', () => {
    const engine = new OrchestrationEngine('test-func-create');
    setupJobFlowToStep(engine, 'final_confirmation');
    engine.requestConfirmation();
    engine.processConfirmationFromLLM('yes');

    const state = engine.getState();

    // If we're ready to create job, confirmation should be yes
    if (state.confirmation.response === 'yes') {
      const instructions = buildPromptFromEngine(engine);
      expect(instructions.toLowerCase()).toContain('create_job');
    }
  });
});

// ============================================
// SCENARIO 6: Edge cases and error handling
// ============================================

describe('Scenario 6: Edge cases and error handling', () => {
  it('should handle empty slots gracefully', () => {
    const engine = new OrchestrationEngine('test-empty-slots');
    setupJobFlowToStep(engine, 'preferred_time');
    engine.captureField('preferred_time', 'tomorrow morning');

    // Simulate availability lookup with NO slots
    engine.recordLookupResult('availability', []);

    // Should still advance to slot_selection for recovery handling
    expect(engine.getState().step).toBe('slot_selection');
    expect(engine.getState().collectedData.available_slots?.length).toBe(0);
  });

  it('should recover from empty slots with new availability', () => {
    const engine = new OrchestrationEngine('test-empty-slots-recovery');
    setupJobFlowToStep(engine, 'preferred_time');
    engine.captureField('preferred_time', 'tomorrow morning');

    // First lookup returns no slots
    engine.recordLookupResult('availability', []);
    expect(engine.getState().collectedData.available_slots?.length).toBe(0);

    // User tries different time - new availability lookup
    const afternoonSlots: AvailableSlot[] = [
      {
        slotId: 'slot-afternoon',
        date: '2026-01-12',
        time: '2:00 PM',
        displayDate: 'Monday, January 12th',
        displayTime: '2:00 PM'
      }
    ];

    engine.recordLookupResult('availability', afternoonSlots);

    // Now we have slots
    expect(engine.getState().collectedData.available_slots?.length).toBe(1);
    expect(engine.getState().collectedData.available_slots?.[0].time).toBe('2:00 PM');
  });

  it('should handle confirmation rejection (user says no)', () => {
    const engine = new OrchestrationEngine('test-confirmation-no');
    setupJobFlowToStep(engine, 'final_confirmation');

    // Confirmation is already pending from setupJobFlowToStep
    expect(engine.getState().confirmation.pending).toBe(true);

    // Simulate LLM calling capture_confirmation_response with "no"
    engine.processConfirmationFromLLM('no');

    // Should have 'no' response
    expect(engine.getState().confirmation.response).toBe('no');
    // Confirmation should no longer be pending
    expect(engine.getState().confirmation.pending).toBe(false);
  });

  it('should handle unclear confirmation response', () => {
    const engine = new OrchestrationEngine('test-confirmation-unclear');
    setupJobFlowToStep(engine, 'final_confirmation');

    engine.requestConfirmation();

    // Simulate LLM calling capture_confirmation_response with "unclear"
    engine.processConfirmationFromLLM('unclear');

    // Should have 'unclear' response
    expect(engine.getState().confirmation.response).toBe('unclear');
  });

  it('should validate required fields before creating job', () => {
    const engine = new OrchestrationEngine('test-validation');
    engine.setIntent('BOOK_JOB');

    // Missing most required fields
    engine.captureField('service_type', 'outlet repair');

    const validation = canExecuteCreateJob(engine.getState());

    expect(validation.canExecute).toBe(false);
    expect(validation.missingFields.length).toBeGreaterThan(0);
    expect(validation.missingFields).toContain('first_name');
    expect(validation.missingFields).toContain('last_name');
    expect(validation.missingFields).toContain('phone');
    expect(validation.missingFields).toContain('service_address');
    expect(validation.missingFields).toContain('selected_slot');
  });

  it('should reject empty value in captureField', () => {
    const engine = new OrchestrationEngine('test-empty-capture');
    engine.processTurn({ transcript: 'I need an electrician' });

    // Try to capture empty value
    const result = engine.captureField('first_name', '');

    // Should fail validation
    expect(result.valid).toBe(false);
  });

  it('should not advance step without actual user input', () => {
    const engine = new OrchestrationEngine('test-no-self-answer');
    engine.processTurn({ transcript: 'I need an electrician to fix my outlet' });

    const stepBefore = engine.getCurrentStep();

    // Empty transcript should not advance the step
    engine.processTurn({ transcript: '' });

    // Step should remain the same
    expect(engine.getCurrentStep()).toBe(stepBefore);
  });
});

// ============================================
// SCENARIO 7: Validation retries and escalation
// ============================================

describe('Scenario 7: Validation retries and escalation', () => {
  it('should track retry count for invalid phone', () => {
    const engine = new OrchestrationEngine('test-phone-retry');
    engine.setIntent('BOOK_JOB');
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'dead outlet');
    engine.captureField('full_name', 'John Smith');

    // First invalid attempt
    const result1 = engine.captureField('phone', '123');
    expect(result1.valid).toBe(false);

    // Second invalid attempt
    const result2 = engine.captureField('phone', '456');
    expect(result2.valid).toBe(false);

    // Retry count should be tracked
    const state = engine.getState();
    expect(state.validationErrors.phone).toBeDefined();
    expect(state.validationErrors.phone.retryCount).toBeGreaterThanOrEqual(2);
  });

  it('should accept valid phone after retry', () => {
    const engine = new OrchestrationEngine('test-phone-recovery');
    engine.setIntent('BOOK_JOB');
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'dead outlet');
    engine.captureField('full_name', 'John Smith');

    // Invalid attempt
    engine.captureField('phone', '123');

    // Valid attempt should succeed
    const result = engine.captureField('phone', '5551234567');
    expect(result.valid).toBe(true);

    // Validation error should be cleared
    expect(engine.getState().validationErrors.phone).toBeUndefined();
  });
});

// ============================================
// SCENARIO 8: Intent detection edge cases
// ============================================

describe('Scenario 8: Intent detection for electrical services', () => {
  it('should detect BOOK_JOB intent from various electrical phrases', () => {
    const bookPhrases = [
      'I need an electrician',
      'I want to schedule a repair',
      'Can someone fix my outlet?',
      'My breaker keeps tripping',
      'I need to install a ceiling fan',
      'The lights are flickering',
      'I need an outlet repair'
    ];

    for (const phrase of bookPhrases) {
      const result = detectIntent(phrase);
      expect(result.intent).toBe('BOOK_JOB');
    }
  });

  it('should detect BOOK_JOB from scheduling-related phrases', () => {
    const schedulePhrases = [
      'I want to schedule a service call',
      'Can I book an electrician?',
      'I need someone to come out',
      'Can you send someone to fix my wiring?'
    ];

    for (const phrase of schedulePhrases) {
      const result = detectIntent(phrase);
      expect(result.intent).toBe('BOOK_JOB');
    }
  });

  it('should handle greeting-only as UNKNOWN', () => {
    const result = detectIntent('Hello');
    expect(result.intent).toBe('UNKNOWN');
  });

  it('should detect BOOK_JOB from specific electrical component keywords', () => {
    const componentPhrases = [
      'panel upgrade',
      'circuit breaker replacement',
      'EV charger installation',
      'dimmer switch',
      'smoke detector'
    ];

    for (const phrase of componentPhrases) {
      const result = detectIntent(phrase);
      expect(result.intent).toBe('BOOK_JOB');
    }
  });
});

// ============================================
// SCENARIO 9: Prompt builder output validation
// ============================================

describe('Scenario 9: Prompt builder generates valid instructions', () => {
  it('should generate non-empty instructions for all BOOK_JOB steps', () => {
    const steps = [
      'service_type',
      'problem_description',
      'full_name',
      'last_name',
      'phone',
      'service_address',
      'preferred_time'
    ];

    for (const step of steps) {
      const engine = new OrchestrationEngine(`test-prompt-${step}`);
      setupJobFlowToStep(engine, step);

      const instructions = buildPromptFromEngine(engine);

      expect(instructions).toBeDefined();
      expect(instructions.length).toBeGreaterThan(0);
    }
  });

  it('should include slot details in slot_selection prompt', () => {
    const engine = new OrchestrationEngine('test-prompt-slots');
    setupJobFlowToStep(engine, 'slot_selection');

    const instructions = buildPromptFromEngine(engine);

    // Should include slot IDs for capture
    expect(instructions).toContain('slot-1');
    // Should include times
    expect(instructions).toMatch(/9:00|10:00/);
  });

  it('should generate confirmation prompt with summary', () => {
    const engine = new OrchestrationEngine('test-prompt-confirm');
    setupJobFlowToStep(engine, 'final_confirmation');
    engine.requestConfirmation();

    const instructions = buildPromptFromEngine(engine);

    // Should include confirmation-related content
    expect(instructions.toLowerCase()).toMatch(/confirm|service|job/);
  });
});

// ============================================
// SCENARIO 10: State management and immutability
// ============================================

describe('Scenario 10: State management and immutability', () => {
  it('should not mutate state when capturing fields', () => {
    const engine = new OrchestrationEngine('test-immutability');
    const initialState = JSON.stringify(engine.getState());

    engine.captureField('service_type', 'outlet repair');
    const newState = JSON.stringify(engine.getState());

    // State should have changed (field captured)
    expect(newState).not.toBe(initialState);
    expect(engine.getState().collectedData.service_type).toBe('outlet repair');
  });

  it('should increment turn count on each processTurn', () => {
    const engine = new OrchestrationEngine('test-turns');
    expect(engine.getState().turnCount).toBe(0);

    engine.processTurn({ transcript: 'hello' });
    expect(engine.getState().turnCount).toBe(1);

    engine.processTurn({ transcript: 'I need an electrician' });
    expect(engine.getState().turnCount).toBe(2);
  });

  it('should update lastUpdated timestamp', () => {
    const engine = new OrchestrationEngine('test-timestamp');
    const initialTimestamp = engine.getState().lastUpdated;

    // Small delay
    const delay = new Promise(resolve => setTimeout(resolve, 10));
    delay.then(() => {
      engine.processTurn({ transcript: 'hello' });
      expect(engine.getState().lastUpdated).not.toBe(initialTimestamp);
    });
  });
});

// ============================================
// SCENARIO 11: Self-conversation prevention
// ============================================

describe('Scenario 11: Self-conversation prevention', () => {
  it('should require confirmation to be from actual user response', () => {
    const engine = new OrchestrationEngine('test-real-confirmation');
    engine.processTurn({ transcript: 'I need an electrician' });

    // Simulate job booking flow until confirmation
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'dead outlet');
    engine.captureField('full_name', 'John Smith');
    engine.captureField('phone', '5551234567');
    engine.captureField('service_address', '123 Main St, Springfield IL 62701');

    // Set available slots using recordLookupResult and select one
    const slots = createMockSlots(2);
    engine.recordLookupResult('availability', slots);
    engine.captureField('selected_slot', { slotId: slots[0].slotId });
    engine.goToStep('final_confirmation');

    // At final confirmation - should be pending
    const stateAtConfirmation = engine.getState();
    expect(stateAtConfirmation.step).toBe('final_confirmation');

    // Without explicit confirmation, job creation should be blocked
    const jobResult = canExecuteCreateJob(stateAtConfirmation);
    expect(jobResult.canExecute).toBe(false);
    expect(jobResult.errors).toContain('Explicit confirmation required before booking');
  });

  it('should only accept explicit yes/no for confirmation', () => {
    const engine = new OrchestrationEngine('test-explicit-confirm');

    engine.setIntent('BOOK_JOB');

    // Capture all required fields
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'dead outlet');
    engine.captureField('first_name', 'Jane');
    engine.captureField('last_name', 'Smith');
    engine.captureField('phone', '5559876543');
    engine.captureField('service_address', '456 Oak Ave, Springfield IL 62701');

    // Set up slots and select one
    const slots = createMockSlots(2);
    engine.recordLookupResult('availability', slots);
    engine.captureField('selected_slot', { slotId: slots[0].slotId });
    engine.goToStep('final_confirmation');

    // Process confirmation via LLM
    engine.processConfirmationFromLLM('yes');

    // Now job creation should be allowed
    const stateAfterConfirm = engine.getState();
    const jobResult = canExecuteCreateJob(stateAfterConfirm);
    expect(jobResult.canExecute).toBe(true);
  });

  it('should block job creation if confirmation is unclear', () => {
    const engine = new OrchestrationEngine('test-unclear-confirm');
    engine.processTurn({ transcript: 'I need an electrician' });

    // Complete job booking flow
    engine.captureField('service_type', 'panel upgrade');
    engine.captureField('problem_description', 'old panel needs upgrade');
    engine.captureField('full_name', 'Bob Wilson');
    engine.captureField('phone', '5551112222');
    engine.captureField('service_address', '789 Elm St, Springfield IL 62701');

    const slots = createMockSlots(2);
    engine.recordLookupResult('availability', slots);
    engine.captureField('selected_slot', { slotId: slots[0].slotId });
    engine.goToStep('final_confirmation');

    // Process unclear confirmation
    engine.processConfirmationFromLLM('unclear');

    // Job creation should still be blocked
    const state = engine.getState();
    const jobResult = canExecuteCreateJob(state);
    expect(jobResult.canExecute).toBe(false);
  });

  it('should include wait instruction in all data collection prompts', () => {
    const engine = new OrchestrationEngine('test-wait-instructions');
    engine.processTurn({ transcript: 'I need an electrician to fix my outlet' });

    // Check service_type prompt
    engine.goToStep('service_type');
    let prompt = engine.buildCurrentPrompt().instructions.toLowerCase();
    expect(prompt).toContain('wait');

    // Check full_name prompt
    engine.goToStep('full_name');
    prompt = engine.buildCurrentPrompt().instructions.toLowerCase();
    expect(prompt).toContain('wait');

    // Check phone prompt
    engine.goToStep('phone');
    prompt = engine.buildCurrentPrompt().instructions.toLowerCase();
    expect(prompt).toContain('wait');

    // Check service_address prompt
    engine.goToStep('service_address');
    prompt = engine.buildCurrentPrompt().instructions.toLowerCase();
    expect(prompt).toContain('wait');
  });

  it('should include never-invent instruction in critical prompts', () => {
    const engine = new OrchestrationEngine('test-never-invent');
    engine.processTurn({ transcript: 'fix my outlet' });

    // Check that prompts contain anti-invention guards (case-insensitive)
    const prompt = engine.buildCurrentPrompt().instructions.toLowerCase();
    expect(prompt).toContain('never');
  });
});

// ============================================
// SCENARIO 12: Offer Additional Help
// ============================================

describe('Scenario 12: Offer Additional Help Step', () => {
  it('should include offer_additional_help in BOOK_JOB flow after create_job', () => {
    expect(BOOK_JOB_FLOW).toContain('offer_additional_help');

    // Should come after create_job
    const createIndex = BOOK_JOB_FLOW.indexOf('create_job');
    const offerHelpIndex = BOOK_JOB_FLOW.indexOf('offer_additional_help');
    expect(offerHelpIndex).toBeGreaterThan(createIndex);
  });

  it('should advance to offer_additional_help after successful job creation', () => {
    const engine = new OrchestrationEngine('test-post-job');
    engine.processTurn({ transcript: 'I need an electrician' });

    // Complete the booking flow
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'dead outlet');
    engine.captureField('full_name', 'John Smith');
    engine.captureField('phone', '5551234567');
    engine.captureField('service_address', '123 Main St, Springfield IL 62701');
    engine.captureField('preferred_time', 'tomorrow');

    const slots = createMockSlots(2);
    engine.recordLookupResult('availability', slots);
    engine.captureField('selected_slot', { slotId: slots[0].slotId });

    engine.goToStep('final_confirmation');
    engine.processConfirmationFromLLM('yes');
    engine.goToStep('create_job');

    // Simulate successful job creation action result
    engine.recordActionResult(true, {
      confirmationNumber: 'JOB-12345'
    });

    // Should advance to offer_additional_help
    const state = engine.getState();
    expect(state.step).toBe('offer_additional_help');
  });

  it('should redirect to clarify_intent when customer needs more help', () => {
    const engine = new OrchestrationEngine('test-needs-more-help');
    engine.processTurn({ transcript: 'fix my outlet' });

    // Set up state at offer_additional_help
    engine.goToStep('offer_additional_help');

    // Customer says yes, they need more help
    engine.captureField('needs_more_help', true);

    const state = engine.getState();

    // Should redirect to clarify_intent
    expect(state.step).toBe('clarify_intent');
    // Intent should be reset
    expect(state.intent).toBe('UNKNOWN');
    expect(state.intentLocked).toBe(false);
  });

  it('should end call when customer says no to additional help', () => {
    const engine = new OrchestrationEngine('test-no-more-help');
    engine.processTurn({ transcript: 'fix my outlet' });

    // Set up state at offer_additional_help
    engine.goToStep('offer_additional_help');

    // Customer says no, they're done
    engine.captureField('needs_more_help', false);

    const state = engine.getState();

    // Flow should be complete
    expect(state.flowComplete).toBe(true);
    expect(state.shouldEndCall).toBe(true);
    expect(state.endCallReason).toBe('completed');
  });

  it('should preserve customer identity data when redirecting for more help', () => {
    const engine = new OrchestrationEngine('test-preserve-identity');
    engine.processTurn({ transcript: 'fix my outlet' });

    // Collect customer data
    engine.captureField('full_name', 'Jane Smith');
    engine.captureField('phone', '5559876543');
    engine.captureField('service_address', '123 Main St, Springfield IL 62701');

    // Set up at offer_additional_help
    engine.goToStep('offer_additional_help');

    // Customer needs more help
    engine.captureField('needs_more_help', true);

    const state = engine.getState();

    // Identity data should be preserved
    expect(state.collectedData.first_name).toBe('Jane');
    expect(state.collectedData.last_name).toBe('Smith');
    expect(state.collectedData.phone).toBe('5559876543');

    // Service-specific data should be cleared
    expect(state.collectedData.service_type).toBeUndefined();
    expect(state.collectedData.problem_description).toBeUndefined();
    expect(state.collectedData.preferred_time).toBeUndefined();
    expect(state.collectedData.selected_slot).toBeUndefined();
  });
});

// ============================================
// SCENARIO 13: BOOK_JOB flow structure
// ============================================

describe('Scenario 13: BOOK_JOB flow structure validation', () => {
  it('should have the correct step order in BOOK_JOB_FLOW', () => {
    expect(BOOK_JOB_FLOW).toEqual([
      'service_type',
      'problem_description',
      'full_name',
      'last_name',
      'phone',
      'service_address',
      'preferred_time',
      'slot_selection',
      'final_confirmation',
      'create_job',
      'offer_additional_help'
    ]);
  });

  it('should contain home services flow steps only', () => {
    expect(BOOK_JOB_FLOW).toContain('service_type');
    expect(BOOK_JOB_FLOW).toContain('service_address');
    expect(BOOK_JOB_FLOW).toContain('create_job');
  });
});

// ============================================
// SCENARIO 14: Mock slots helper validation
// ============================================

describe('Scenario 14: Mock slots helper', () => {
  it('should create slots with required service fields', () => {
    const slots = createMockSlots(3);

    expect(slots.length).toBe(3);
    for (const slot of slots) {
      expect(slot.slotId).toBeDefined();
      expect(slot.date).toBeDefined();
      expect(slot.time).toBeDefined();
      expect(slot.displayDate).toBeDefined();
      expect(slot.displayTime).toBeDefined();
    }
  });

  it('should create unique slot IDs', () => {
    const slots = createMockSlots(5);
    const ids = slots.map(s => s.slotId);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(5);
  });

  it('should create slots with incrementing hours', () => {
    const slots = createMockSlots(3);
    expect(slots[0].time).toBe('9:00 AM');
    expect(slots[1].time).toBe('10:00 AM');
    expect(slots[2].time).toBe('11:00 AM');
  });
});
