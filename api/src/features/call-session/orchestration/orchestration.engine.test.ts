/**
 * Orchestration Engine Tests
 *
 * Tests the deterministic orchestration layer for home services voice agent.
 * Validates flow control, state management, validation, and confirmation.
 *
 * Domain: Home Services (Electrician job booking)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { OrchestrationEngine } from './orchestration.engine.js';
import {
  OrchestrationState,
  UserInput,
  Intent,
  Step,
  createInitialState
} from './types.js';
import { detectIntent } from './intent-resolver.js';
import { validatePhone, validateName, validateAddress, detectConfirmation } from './validators.js';
import { getFlowForIntent, getStepDefinition, BOOK_JOB_FLOW } from './flow-definitions.js';
import {
  getNextRequiredStep,
  canExecuteCreateJob
} from './step-engine.js';

// ============================================
// Intent Detection Tests
// ============================================

describe('Intent Detection', () => {
  it('should detect BOOK_JOB intent from electrical service phrases', () => {
    const bookJobPhrases = [
      'I need an electrician',
      'I want to fix my outlet',
      'Can someone install a ceiling fan?',
      'I need a panel upgrade',
      'My breaker keeps tripping',
      'I need some wiring work done',
      'Can you schedule a repair for my electrical panel?'
    ];

    for (const phrase of bookJobPhrases) {
      const result = detectIntent(phrase);
      expect(result.intent, `Failed for: "${phrase}"`).toBe('BOOK_JOB');
    }
  });

  it('should detect BOOK_JOB intent from scheduling phrases', () => {
    const schedulingPhrases = [
      'I want to schedule a service visit',
      'Can I book an electrical repair?',
      'I need someone to come out and look at my wiring',
      'Send someone to fix my lights'
    ];

    for (const phrase of schedulingPhrases) {
      const result = detectIntent(phrase);
      expect(result.intent, `Failed for: "${phrase}"`).toBe('BOOK_JOB');
    }
  });

  it('should detect BOOK_JOB intent from problem descriptions', () => {
    const problemPhrases = [
      'My lights are flickering',
      'I have a power issue in my kitchen',
      'The outlet is not working',
      'There is a buzzing sound from my switch'
    ];

    for (const phrase of problemPhrases) {
      const result = detectIntent(phrase);
      expect(result.intent, `Failed for: "${phrase}"`).toBe('BOOK_JOB');
    }
  });

  it('should return UNKNOWN for unclear phrases', () => {
    const unclearPhrases = [
      'Hello',
      'I have a question',
      'Not sure what I need'
    ];

    for (const phrase of unclearPhrases) {
      const result = detectIntent(phrase);
      expect(result.intent).toBe('UNKNOWN');
    }
  });
});

// ============================================
// Validation Tests
// ============================================

describe('Name Validation', () => {
  it('should accept valid names', () => {
    expect(validateName('John').valid).toBe(true);
    expect(validateName('Mary Jane').valid).toBe(true);
    expect(validateName("O'Brien").valid).toBe(true);
    expect(validateName('Kim-Lee').valid).toBe(true);
  });

  it('should reject placeholder names', () => {
    expect(validateName('Doe').valid).toBe(false);
    expect(validateName('Test').valid).toBe(false);
    expect(validateName('User').valid).toBe(false);
  });

  it('should reject empty names', () => {
    expect(validateName('').valid).toBe(false);
    expect(validateName('  ').valid).toBe(false);
    expect(validateName(undefined).valid).toBe(false);
  });

  it('should reject too short names', () => {
    expect(validateName('A').valid).toBe(false);
  });
});

describe('Phone Validation', () => {
  it('should accept valid 10-digit phone numbers', () => {
    expect(validatePhone('5551234567').valid).toBe(true);
    expect(validatePhone('555-123-4567').valid).toBe(true);
    expect(validatePhone('(555) 123-4567').valid).toBe(true);
    expect(validatePhone('555.123.4567').valid).toBe(true);
  });

  it('should reject incomplete phone numbers', () => {
    expect(validatePhone('555').valid).toBe(false);
    expect(validatePhone('5551234').valid).toBe(false);
    expect(validatePhone('555-1234').valid).toBe(false);
  });

  it('should accept 11-digit with country code (extracts last 10)', () => {
    const result = validatePhone('15551234567');
    expect(result.valid).toBe(true);
    expect(result.normalized).toBe('5551234567');
  });

  it('should reject empty phone', () => {
    expect(validatePhone('').valid).toBe(false);
    expect(validatePhone(undefined).valid).toBe(false);
  });
});

describe('Address Validation', () => {
  it('should accept valid addresses', () => {
    expect(validateAddress('123 Main Street').valid).toBe(true);
    expect(validateAddress('456 Oak Ave, Apt 2B').valid).toBe(true);
    expect(validateAddress('7890 Elm Blvd, Suite 100').valid).toBe(true);
  });

  it('should reject addresses without a street number', () => {
    expect(validateAddress('Main Street').valid).toBe(false);
    expect(validateAddress('Oak Avenue').valid).toBe(false);
  });

  it('should reject too-short addresses', () => {
    expect(validateAddress('123').valid).toBe(false);
  });

  it('should reject empty addresses', () => {
    expect(validateAddress('').valid).toBe(false);
    expect(validateAddress(undefined).valid).toBe(false);
  });
});

describe('Confirmation Detection', () => {
  it('should detect positive confirmations', () => {
    expect(detectConfirmation('yes')).toBe('yes');
    expect(detectConfirmation('Yeah that sounds good')).toBe('yes');
    expect(detectConfirmation('correct')).toBe('yes');
    expect(detectConfirmation("That's right")).toBe('yes');
    expect(detectConfirmation('go ahead')).toBe('yes');
  });

  it('should detect negative responses', () => {
    expect(detectConfirmation('no')).toBe('no');
    expect(detectConfirmation('nope')).toBe('no');
    expect(detectConfirmation("That's wrong")).toBe('no');
  });

  it('should detect corrections', () => {
    expect(detectConfirmation("No, it's actually January 15")).toBe('correction');
    expect(detectConfirmation("Actually my name is spelled differently")).toBe('correction');
  });

  it('should return unclear for ambiguous responses', () => {
    expect(detectConfirmation('I think so')).toBe('unclear');
    expect(detectConfirmation('maybe')).toBe('unclear');
    expect(detectConfirmation('hmm')).toBe('unclear');
  });
});

// ============================================
// Flow Definition Tests
// ============================================

describe('Flow Definitions', () => {
  it('should return correct steps for BOOK_JOB flow', () => {
    const flow = getFlowForIntent('BOOK_JOB');
    expect(flow).toContain('service_type');
    expect(flow).toContain('problem_description');
    expect(flow).toContain('full_name');
    expect(flow).toContain('last_name');
    expect(flow).toContain('phone');
    expect(flow).toContain('service_address');
    expect(flow).toContain('preferred_time');
    expect(flow).toContain('slot_selection');
    expect(flow).toContain('final_confirmation');
    expect(flow).toContain('create_job');
    expect(flow).toContain('offer_additional_help');

    // Verify order: service_type before name
    expect(flow.indexOf('service_type')).toBeLessThan(flow.indexOf('full_name'));
    // Verify order: phone before service_address
    expect(flow.indexOf('phone')).toBeLessThan(flow.indexOf('service_address'));
    // Verify confirmation before action
    expect(flow.indexOf('final_confirmation')).toBeLessThan(flow.indexOf('create_job'));
    // Verify create_job before offer_additional_help
    expect(flow.indexOf('create_job')).toBeLessThan(flow.indexOf('offer_additional_help'));
  });

  it('should match the exported BOOK_JOB_FLOW constant', () => {
    const flow = getFlowForIntent('BOOK_JOB');
    expect(flow).toEqual(BOOK_JOB_FLOW);
  });

  it('should return clarify_intent for UNKNOWN', () => {
    const flow = getFlowForIntent('UNKNOWN');
    expect(flow).toContain('clarify_intent');
  });

  it('should contain home services flow steps', () => {
    const flow = getFlowForIntent('BOOK_JOB');
    expect(flow).toContain('service_type');
    expect(flow).toContain('service_address');
    expect(flow).toContain('create_job');
    expect(flow).toContain('preferred_time');
  });
});

describe('Step Definitions', () => {
  it('should have valid step definitions for all steps', () => {
    const allSteps: Step[] = [
      'greeting', 'clarify_intent', 'end_call', 'escalate',
      'service_type', 'problem_description',
      'full_name', 'first_name', 'last_name', 'phone',
      'service_address', 'preferred_time',
      'slot_selection', 'final_confirmation', 'create_job',
      'offer_additional_help'
    ];

    for (const step of allSteps) {
      const definition = getStepDefinition(step);
      expect(definition).toBeDefined();
      expect(definition.id).toBe(step);
      expect(definition.questionTemplate).toBeDefined();
    }
  });

  it('should mark confirmation steps correctly', () => {
    const confirmDef = getStepDefinition('final_confirmation');
    expect(confirmDef.isConfirmation).toBe(true);
  });

  it('should mark create_job as action step with correct action type', () => {
    const createJobDef = getStepDefinition('create_job');
    expect(createJobDef.requiresAction).toBe(true);
    expect(createJobDef.actionType).toBe('create_job');
  });

  it('should have correct validators on data collection steps', () => {
    expect(getStepDefinition('phone').validator).toBe('phone');
    expect(getStepDefinition('service_address').validator).toBe('address');
    expect(getStepDefinition('full_name').validator).toBe('full_name');
    expect(getStepDefinition('first_name').validator).toBe('name');
    expect(getStepDefinition('last_name').validator).toBe('name');
    expect(getStepDefinition('slot_selection').validator).toBe('slot');
    expect(getStepDefinition('final_confirmation').validator).toBe('confirmation');
  });
});

// ============================================
// Orchestration Engine Tests
// ============================================

describe('OrchestrationEngine', () => {
  let engine: OrchestrationEngine;

  beforeEach(() => {
    engine = new OrchestrationEngine('test-session-123');
  });

  it('should initialize with correct initial state', () => {
    const state = engine.getState();
    expect(state.sessionId).toBe('test-session-123');
    expect(state.intent).toBe('UNKNOWN');
    expect(state.intentLocked).toBe(false);
    expect(state.step).toBe('greeting');
    expect(state.flowComplete).toBe(false);
    expect(state.turnCount).toBe(0);
  });

  it('should detect and lock BOOK_JOB intent from user input', () => {
    const result = engine.processTurn({
      transcript: 'I need an electrician to fix my outlet'
    });

    expect(result.state.intent).toBe('BOOK_JOB');
    expect(result.state.intentLocked).toBe(true);
  });

  it('should advance through BOOK_JOB flow correctly', () => {
    // Turn 1: Detect intent
    let result = engine.processTurn({ transcript: 'I need an electrician' });
    expect(result.state.intent).toBe('BOOK_JOB');

    // Turn 2: Provide service type
    engine.captureField('service_type', 'outlet repair');
    result = engine.processTurn({ transcript: 'outlet repair' });
    expect(result.state.collectedData.service_type).toBe('outlet repair');

    // Turn 3: Provide problem description
    engine.captureField('problem_description', 'outlet sparking when I plug things in');
    result = engine.processTurn({ transcript: 'outlet sparking when I plug things in' });
    expect(result.state.collectedData.problem_description).toBe('outlet sparking when I plug things in');

    // Turn 4: Provide name
    engine.captureField('first_name', 'John');
    engine.captureField('last_name', 'Smith');
    result = engine.processTurn({ transcript: 'John Smith' });
    expect(result.state.collectedData.first_name).toBe('John');
    expect(result.state.collectedData.last_name).toBe('Smith');

    // Turn 5: Provide phone
    engine.captureField('phone', '5551234567');
    result = engine.processTurn({ transcript: '555-123-4567' });
    expect(result.state.collectedData.phone).toBe('5551234567');

    // Turn 6: Provide service address
    engine.captureField('service_address', '123 Main Street');
    result = engine.processTurn({ transcript: '123 Main Street' });
    expect(result.state.collectedData.service_address).toBe('123 Main Street');

    // Turn 7: Provide preferred time
    engine.captureField('preferred_time', 'next Monday morning');
    result = engine.processTurn({ transcript: 'next Monday morning' });
    expect(result.state.collectedData.preferred_time).toBe('next Monday morning');
  });

  it('should reject invalid phone and track retries', () => {
    engine.setIntent('BOOK_JOB');

    // Try to capture incomplete phone
    const result = engine.captureField('phone', '555-1234');
    expect(result.valid).toBe(false);

    const state = engine.getState();
    expect(state.validationErrors['phone']).toBeDefined();
    expect(state.retryCountByField['phone']).toBe(1);
  });

  it('should handle confirmation flow', () => {
    engine.setIntent('BOOK_JOB');

    // Capture all required data
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'broken outlet');
    engine.captureField('first_name', 'John');
    engine.captureField('last_name', 'Smith');
    engine.captureField('phone', '5551234567');
    engine.captureField('service_address', '123 Main Street');

    // Request confirmation
    const summary = engine.requestConfirmation();
    expect(engine.isAwaitingConfirmation()).toBe(true);

    // Simulate LLM calling capture_confirmation_response with "yes"
    engine.processConfirmationFromLLM('yes');

    expect(engine.hasConfirmation()).toBe(true);
  });

  it('should trigger escalation after max retries', () => {
    engine.setIntent('BOOK_JOB');

    // Fail phone validation multiple times
    for (let i = 0; i < 4; i++) {
      engine.captureField('phone', 'invalid');
    }

    const state = engine.getState();
    expect(state.needsEscalation).toBe(true);
  });

  it('should reset state correctly', () => {
    engine.setIntent('BOOK_JOB');
    engine.captureField('first_name', 'John');

    engine.reset();

    const state = engine.getState();
    expect(state.intent).toBe('UNKNOWN');
    expect(state.collectedData.first_name).toBeUndefined();
    expect(state.turnCount).toBe(0);
  });

  it('should provide correct summary', () => {
    engine.setIntent('BOOK_JOB');
    engine.captureField('first_name', 'John');
    engine.captureField('last_name', 'Smith');

    const summary = engine.getSummary();
    expect(summary.sessionId).toBe('test-session-123');
    expect(summary.intent).toBe('BOOK_JOB');
    expect(summary.collectedFields).toContain('first_name');
    expect(summary.collectedFields).toContain('last_name');
  });
});

// ============================================
// Edge Case Tests
// ============================================

describe('Edge Cases', () => {
  let engine: OrchestrationEngine;

  beforeEach(() => {
    engine = new OrchestrationEngine('test-session-edge');
  });

  it('should handle empty transcript gracefully', () => {
    const result = engine.processTurn({ transcript: '' });
    expect(result.state.intent).toBe('UNKNOWN');
    expect(result.nextStep).toBe('clarify_intent');
  });

  it('should handle very long transcripts', () => {
    const longTranscript = 'I need an electrician to fix my outlet ' + 'please '.repeat(100);
    const result = engine.processTurn({ transcript: longTranscript });
    expect(result.state.intent).toBe('BOOK_JOB');
  });

  it('should handle special characters in names', () => {
    const result1 = engine.captureField('first_name', "O'Connor");
    expect(result1.valid).toBe(true);

    const result2 = engine.captureField('last_name', "Smith-Jones");
    expect(result2.valid).toBe(true);
  });

  it('should handle address with apartment/unit numbers', () => {
    const result = engine.captureField('service_address', '456 Oak Ave, Apt 2B');
    expect(result.valid).toBe(true);
    expect(engine.getState().collectedData.service_address).toBe('456 Oak Ave, Apt 2B');
  });
});

// ============================================
// Action Validation Gates
// ============================================

describe('Action Validation Gates', () => {
  let engine: OrchestrationEngine;

  beforeEach(() => {
    engine = new OrchestrationEngine('test-validation');
  });

  it('should block job creation without all required fields', () => {
    engine.setIntent('BOOK_JOB');

    // Only provide partial data
    engine.captureField('first_name', 'John');
    engine.captureField('last_name', 'Smith');

    const validation = canExecuteCreateJob(engine.getState());
    expect(validation.canExecute).toBe(false);
    expect(validation.missingFields).toContain('service_type');
    expect(validation.missingFields).toContain('phone');
    expect(validation.missingFields).toContain('service_address');
    expect(validation.missingFields).toContain('selected_slot');
  });

  it('should block job creation without confirmation', () => {
    engine.setIntent('BOOK_JOB');

    // Provide all fields but no confirmation
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'broken outlet');
    engine.captureField('first_name', 'John');
    engine.captureField('last_name', 'Smith');
    engine.captureField('phone', '5551234567');
    engine.captureField('service_address', '123 Main Street');

    // Record availability and select a slot
    engine.recordLookupResult('availability', [
      { slotId: 'slot-1', date: '2026-01-12', time: '9:00 AM', displayDate: 'Monday, January 12th', displayTime: '9:00 AM' }
    ]);
    engine.captureField('selected_slot', {
      slotId: 'slot-1',
      date: '2026-01-12',
      time: '9:00 AM',
      displayDate: 'Monday, January 12th'
    });

    const validation = canExecuteCreateJob(engine.getState());
    expect(validation.canExecute).toBe(false);
    expect(validation.errors).toContain('Explicit confirmation required before booking');
  });

  it('should allow job creation with all fields and confirmation', () => {
    engine.setIntent('BOOK_JOB');

    // Provide all fields - need available_slots first for slot validation
    engine.recordLookupResult('availability', [
      { slotId: 'slot-1', date: '2026-01-12', time: '9:00 AM', displayDate: 'Monday, January 12th', displayTime: '9:00 AM' }
    ]);

    const r1 = engine.captureField('service_type', 'outlet repair');
    expect(r1.valid).toBe(true);

    const r2 = engine.captureField('problem_description', 'broken outlet');
    expect(r2.valid).toBe(true);

    const r3 = engine.captureField('first_name', 'John');
    expect(r3.valid).toBe(true);

    const r4 = engine.captureField('last_name', 'Smith');
    expect(r4.valid).toBe(true);

    const r5 = engine.captureField('phone', '5551234567');
    expect(r5.valid).toBe(true);

    const r6 = engine.captureField('service_address', '123 Main Street');
    expect(r6.valid).toBe(true);

    const r7 = engine.captureField('selected_slot', {
      slotId: 'slot-1',
      date: '2026-01-12',
      time: '9:00 AM',
      displayDate: 'Monday, January 12th',
      displayTime: '9:00 AM'
    });
    expect(r7.valid).toBe(true);

    // At this point all fields are collected, but confirmation is not yes
    const validationBefore = canExecuteCreateJob(engine.getState());
    expect(validationBefore.missingFields.length).toBe(0); // All data fields present
    expect(validationBefore.canExecute).toBe(false); // But can't execute - needs confirmation
    expect(validationBefore.errors).toContain('Explicit confirmation required before booking');

    // Now simulate confirmation - enter confirmation state then LLM confirms
    engine.requestConfirmation();
    // Simulate LLM calling capture_confirmation_response with "yes"
    engine.processConfirmationFromLLM('yes');

    const validationAfter = canExecuteCreateJob(engine.getState());
    expect(validationAfter.canExecute).toBe(true);
    expect(validationAfter.missingFields.length).toBe(0);
    expect(validationAfter.errors.length).toBe(0);
  });
});

// ============================================
// Greeting Phase Tests
// ============================================

describe('Greeting Phase', () => {
  it('should return greeting step on turn 0', () => {
    const engine = new OrchestrationEngine('test-greeting');
    const state = engine.getState();

    // Initial state should be greeting with turnCount 0
    expect(state.step).toBe('greeting');
    expect(state.turnCount).toBe(0);

    // getNextRequiredStep should return greeting
    const { step, question } = getNextRequiredStep(state);
    expect(step).toBe('greeting');
    expect(question).toContain('Thanks for calling');
  });

  it('should move to clarify_intent after greeting if intent unknown', () => {
    const engine = new OrchestrationEngine('test-greeting-2');

    // Simulate user speaking after greeting
    const result = engine.processTurn({ transcript: 'hi there' });

    // Should move to clarify_intent since "hi there" does not indicate a clear intent
    expect(result.nextStep).toBe('clarify_intent');
  });

  it('should move to service_type after detecting BOOK_JOB intent', () => {
    const engine = new OrchestrationEngine('test-greeting-3');

    // User says they need an electrician
    const result = engine.processTurn({ transcript: 'I need an electrician to fix my outlet' });

    // Should detect BOOK_JOB intent and move to first step of BOOK_JOB flow
    expect(result.state.intent).toBe('BOOK_JOB');
    expect(result.nextStep).toBe('service_type');
  });
});

// ============================================
// Full BOOK_JOB Flow Integration Test
// ============================================

describe('Full BOOK_JOB Flow Integration', () => {
  let engine: OrchestrationEngine;

  beforeEach(() => {
    engine = new OrchestrationEngine('test-full-book-job');
  });

  it('should complete entire BOOK_JOB flow with all steps', () => {
    // Step 1: User expresses intent to schedule electrical service
    const r1 = engine.processTurn({ transcript: 'I need an electrician to fix my outlet' });
    expect(r1.state.intent).toBe('BOOK_JOB');
    expect(r1.nextStep).toBe('service_type');

    // Step 2: Capture service type
    engine.captureField('service_type', 'outlet repair');
    expect(engine.getState().collectedData.service_type).toBe('outlet repair');

    // Step 3: Process next turn to advance
    const r2 = engine.processTurn({ transcript: 'outlet repair' });
    expect(r2.nextStep).toBe('problem_description');

    // Step 4: Capture problem description
    engine.captureField('problem_description', 'sparking outlet in kitchen');
    const r3 = engine.processTurn({ transcript: 'the outlet is sparking in my kitchen' });
    expect(r3.nextStep).toBe('full_name');

    // Step 5: Capture full name (both first and last name together)
    engine.captureField('full_name', 'John Smith');
    const r4 = engine.processTurn({ transcript: 'John Smith' });
    // Both names captured, should skip last_name and go to phone
    expect(engine.getState().collectedData.first_name).toBe('John');
    expect(engine.getState().collectedData.last_name).toBe('Smith');
    expect(r4.nextStep).toBe('phone');

    // Step 6: Capture phone
    engine.captureField('phone', '5551234567');
    const r5 = engine.processTurn({ transcript: '555-123-4567' });
    expect(r5.nextStep).toBe('service_address');

    // Step 7: Capture service address
    engine.captureField('service_address', '123 Main Street, Austin TX');
    const r6 = engine.processTurn({ transcript: '123 Main Street, Austin TX' });
    expect(r6.nextStep).toBe('preferred_time');

    // Step 8: Capture preferred time
    engine.captureField('preferred_time', 'next Monday morning');
    const r7 = engine.processTurn({ transcript: 'next Monday morning' });
    // At this point, the flow expects get_availability to be called

    // Step 9: Simulate availability lookup with service slots
    engine.recordLookupResult('availability', [
      { slotId: 'slot-1', date: '2026-01-12', time: '9:00 AM', displayDate: 'Monday, January 12th', displayTime: '9:00 AM' },
      { slotId: 'slot-2', date: '2026-01-12', time: '10:00 AM', displayDate: 'Monday, January 12th', displayTime: '10:00 AM' }
    ]);

    // Should advance to slot_selection
    expect(engine.getState().step).toBe('slot_selection');
    expect(engine.getState().collectedData.available_slots?.length).toBe(2);

    // Step 10: Capture slot selection
    const slotResult = engine.captureField('selected_slot', {
      slotId: 'slot-1',
      date: '2026-01-12',
      time: '9:00 AM',
      displayDate: 'Monday, January 12th',
      displayTime: '9:00 AM'
    });
    expect(slotResult.valid).toBe(true);
    expect(engine.getState().collectedData.selected_slot).toBeDefined();

    // Process turn to advance step - should now go to final_confirmation
    const r9 = engine.processTurn({ transcript: '9 AM sounds good' });
    expect(r9.nextStep).toBe('final_confirmation');

    // Step 11: Enter confirmation
    engine.requestConfirmation();
    expect(engine.getState().confirmation.pending).toBe(true);

    // Step 12: Simulate LLM calling capture_confirmation_response with "yes"
    engine.processConfirmationFromLLM('yes');
    expect(engine.getState().confirmation.response).toBe('yes');

    // Validate job creation can now execute
    const validation = canExecuteCreateJob(engine.getState());
    expect(validation.canExecute).toBe(true);
    expect(validation.missingFields.length).toBe(0);
    expect(validation.errors.length).toBe(0);
  });

  it('should handle empty slots gracefully and allow retry', () => {
    // Set up flow to preferred_time
    engine.processTurn({ transcript: 'I need an electrician' });
    engine.captureField('service_type', 'panel upgrade');
    engine.captureField('problem_description', 'old panel needs replacement');
    engine.captureField('first_name', 'John');
    engine.captureField('last_name', 'Smith');
    engine.captureField('phone', '5551234567');
    engine.captureField('service_address', '123 Main Street');
    engine.captureField('preferred_time', 'tomorrow morning');

    // Simulate availability lookup with NO slots
    engine.recordLookupResult('availability', []);

    // Should still advance to slot_selection (for recovery handling)
    expect(engine.getState().step).toBe('slot_selection');
    expect(engine.getState().collectedData.available_slots?.length).toBe(0);

    // Now user tries a different time - simulate new availability lookup
    engine.recordLookupResult('availability', [
      { slotId: 'slot-3', date: '2026-01-12', time: '2:00 PM', displayDate: 'Monday, January 12th', displayTime: '2:00 PM' }
    ]);

    // Now we have slots
    expect(engine.getState().collectedData.available_slots?.length).toBe(1);

    // Can proceed with slot selection
    const result = engine.captureField('selected_slot', {
      slotId: 'slot-3',
      date: '2026-01-12',
      time: '2:00 PM',
      displayDate: 'Monday, January 12th',
      displayTime: '2:00 PM'
    });
    expect(result.valid).toBe(true);
  });
});

// ============================================
// Step Advancement After Lookup Tests
// ============================================

describe('Step Advancement After Lookup', () => {
  it('should advance to slot_selection after availability lookup', () => {
    const engine = new OrchestrationEngine('test-advance');
    engine.setIntent('BOOK_JOB');

    // Manually set state to preferred_time
    engine.captureField('service_type', 'outlet repair');
    engine.captureField('problem_description', 'broken outlet');
    engine.captureField('first_name', 'John');
    engine.captureField('last_name', 'Smith');
    engine.captureField('phone', '5551234567');
    engine.captureField('service_address', '123 Main Street');
    engine.captureField('preferred_time', 'tomorrow');

    // Simulate availability result
    engine.recordLookupResult('availability', [
      { slotId: 'slot-1', date: '2026-01-12', time: '9:00 AM', displayDate: 'Monday, January 12th', displayTime: '9:00 AM' }
    ]);

    // Should auto-advance to slot_selection
    expect(engine.getCurrentStep()).toBe('slot_selection');
  });
});
