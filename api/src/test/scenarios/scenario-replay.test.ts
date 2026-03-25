/**
 * Scenario Replay Tests
 *
 * Automated conversation flow testing for the orchestration engine.
 * Each scenario is a scripted conversation that replays through the engine
 * and verifies state at every turn.
 *
 * Domain: Home Services (Electrician job booking)
 *
 * Run: cd api && npm test -- scenario-replay
 */

import { describe, it, expect } from 'vitest';
import {
  Scenario,
  runScenario,
  createMockSlots
} from './scenario-runner.js';

// ============================================
// Shared Mock Data
// ============================================

const TWO_SLOTS = createMockSlots(2);
const THREE_SLOTS = createMockSlots(3);
const SLOT_1 = TWO_SLOTS[0];

// Slot selection value (what LLM function call would produce)
const SLOT_SELECTION_1 = {
  slotId: SLOT_1.slotId,
  date: SLOT_1.date,
  time: SLOT_1.time,
  displayDate: SLOT_1.displayDate
};

// ============================================
// BOOK_JOB FLOW SCENARIOS
// ============================================

const BOOK_JOB_HAPPY_PATH: Scenario = {
  name: 'BOOK_JOB - Happy path (complete booking)',
  description: 'Complete electrician job booking from start to finish',
  steps: [
    {
      turn: { type: 'user_speaks', transcript: 'I need an electrician', label: 'Express booking intent' },
      expect: { intent: 'BOOK_JOB', intentLocked: true, step: 'service_type', turnCount: 1 }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'I need an outlet repaired',
        capturedFields: [{ field: 'service_type', value: 'outlet repair' }],
        label: 'Provide service type'
      },
      expect: { step: 'problem_description', collectedData: { service_type: 'outlet repair' } }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'The outlet in my kitchen is sparking when I plug things in',
        capturedFields: [{ field: 'problem_description', value: 'outlet in kitchen is sparking when plugging things in' }],
        label: 'Describe the problem'
      },
      expect: { step: 'full_name', collectedData: { problem_description: 'outlet in kitchen is sparking when plugging things in' } }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'John Smith',
        capturedFields: [{ field: 'full_name', value: 'John Smith' }],
        label: 'Provide full name'
      },
      expect: {
        step: 'phone',
        collectedData: { first_name: 'John', last_name: 'Smith' }
      }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '555-123-4567',
        capturedFields: [{ field: 'phone', value: '5551234567' }],
        label: 'Provide phone'
      },
      expect: { step: 'service_address', collectedData: { phone: '5551234567' } }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '123 Main Street, Austin, Texas',
        capturedFields: [{ field: 'service_address', value: '123 Main Street, Austin, TX' }],
        label: 'Provide service address'
      },
      expect: { step: 'preferred_time', collectedData: { service_address: '123 Main Street, Austin, TX' } }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'next Monday morning',
        capturedFields: [{ field: 'preferred_time', value: 'next Monday morning' }],
        label: 'Preferred time'
      },
      expect: { collectedData: { preferred_time: 'next Monday morning' } }
    },
    {
      turn: {
        type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS,
        label: 'Availability results'
      },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'The 9 AM one please',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select 9 AM slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm booking' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-12345', message: 'Job booked' },
        label: 'Job creation succeeds'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'No thank you',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'No more help needed'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

const BOOK_JOB_SLOT_REJECTION_AND_RETRY: Scenario = {
  name: 'BOOK_JOB - Slot rejection and new preference',
  description: 'Customer rejects offered slots, provides new preferred_time, gets new slots',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'panel upgrade',
        capturedFields: [
          { field: 'service_type', value: 'panel upgrade' },
          { field: 'problem_description', value: 'need to upgrade electrical panel from 100A to 200A' },
          { field: 'full_name', value: 'Rachel Green' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '456 Oak Lane, Dallas, TX' },
          { field: 'preferred_time', value: 'Monday morning' }
        ],
        label: 'Bulk capture to reach slot selection'
      },
      expect: { collectedData: { preferred_time: 'Monday morning' } }
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'First batch of slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'None of those work for me, how about Tuesday afternoon?',
        capturedFields: [{ field: 'preferred_time', value: 'Tuesday afternoon' }],
        label: 'Reject slots, new preference'
      },
      expect: { collectedData: { preferred_time: 'Tuesday afternoon' } }
    },
    {
      turn: {
        type: 'lookup_result', lookupType: 'availability',
        results: [
          { slotId: 'slot-new-1', date: '2025-01-21', time: '2:00 PM', displayDate: 'Tuesday, January 21st', displayTime: '2:00 PM' },
          { slotId: 'slot-new-2', date: '2025-01-21', time: '3:00 PM', displayDate: 'Tuesday, January 21st', displayTime: '3:00 PM' }
        ],
        label: 'Second batch of slots'
      },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'The 2 PM one',
        capturedFields: [{
          field: 'selected_slot',
          value: { slotId: 'slot-new-1', date: '2025-01-21', time: '2:00 PM', displayDate: 'Tuesday, January 21st' }
        }],
        label: 'Select new slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-RETRY' },
        label: 'Job creation succeeds'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'No thanks',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'Done'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

const BOOK_JOB_CONFIRMATION_REJECTION_CORRECTION: Scenario = {
  name: 'BOOK_JOB - Confirmation rejection with correction',
  description: 'Customer says no at confirmation, corrects service address, flow resumes',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'lighting installation' },
          { field: 'problem_description', value: 'install recessed lighting in living room' },
          { field: 'full_name', value: 'Diana Ross' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '789 Pine St, Houston, TX' },
          { field: 'preferred_time', value: 'Wednesday afternoon' }
        ],
        label: 'Fill all data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: {
        type: 'confirmation', response: 'correction', correctedField: 'service_address',
        label: 'Customer says address is wrong'
      },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'request_correction', field: 'service_address',
        label: 'Correction clears address and goes back to service_address step'
      },
      expect: {
        step: 'service_address',
        collectedDataAbsent: ['service_address']
      }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '790 Pine St, Houston, TX',
        capturedFields: [{ field: 'service_address', value: '790 Pine St, Houston, TX' }],
        label: 'Provide corrected address'
      },
      expect: {
        step: 'final_confirmation',
        collectedData: { service_address: '790 Pine St, Houston, TX' },
        confirmationPending: true
      }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm with corrected address' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-ADDR-FIX' },
        label: 'Job creation succeeds'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'No',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'Done'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

const BOOK_JOB_VALIDATION_PHONE_FAILURE: Scenario = {
  name: 'BOOK_JOB - Invalid phone format, retries',
  description: 'Customer gives incomplete phone number, then provides correct one',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'outlet repair' },
          { field: 'problem_description', value: 'dead outlet in bedroom' },
          { field: 'full_name', value: 'Robert Chen' }
        ],
        label: 'Pre-fill to reach phone'
      },
      expect: { step: 'phone' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '555',
        capturedFields: [{ field: 'phone', value: '555' }],
        label: 'Incomplete phone (3 digits)'
      },
      expect: { step: 'phone', validationError: 'phone' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '5551234567',
        capturedFields: [{ field: 'phone', value: '5551234567' }],
        label: 'Valid phone on retry'
      },
      expect: { step: 'service_address', collectedData: { phone: '5551234567' }, noValidationErrors: true }
    }
  ]
};

const BOOK_JOB_ESCALATION_PHONE_EXHAUSTION: Scenario = {
  name: 'BOOK_JOB - Escalation after repeated phone failures',
  description: 'Customer fails phone validation 3 times, triggers escalation',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'wiring repair' },
          { field: 'problem_description', value: 'flickering lights throughout house' },
          { field: 'full_name', value: 'Priya Sharma' }
        ],
        label: 'Pre-fill to phone'
      },
      expect: { step: 'phone' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '555',
        capturedFields: [{ field: 'phone', value: '555' }],
        label: 'Bad phone attempt 1'
      },
      expect: { step: 'phone', validationError: 'phone', needsEscalation: false }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '55512',
        capturedFields: [{ field: 'phone', value: '55512' }],
        label: 'Bad phone attempt 2'
      },
      expect: { step: 'phone', validationError: 'phone', needsEscalation: false }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '123',
        capturedFields: [{ field: 'phone', value: '123' }],
        label: 'Bad phone attempt 3 — escalation triggered'
      },
      expect: { needsEscalation: true }
    }
  ]
};

const BOOK_JOB_END_CALL_EARLY: Scenario = {
  name: 'BOOK_JOB - Customer ends call mid-flow',
  description: 'Customer requests to end call during data collection',
  steps: [
    {
      turn: { type: 'user_speaks', transcript: 'I need an electrician for my house', label: 'Express intent' },
      expect: { intent: 'BOOK_JOB', intentLocked: true, step: 'service_type' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'circuit breaker keeps tripping',
        capturedFields: [{ field: 'service_type', value: 'circuit breaker repair' }],
        label: 'Service type'
      },
      expect: { step: 'problem_description' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Actually I need to go, can we do this later?',
        label: 'Customer wants to hang up'
      },
      expect: {}
    },
    {
      turn: {
        type: 'request_end_call', reason: 'user_request',
        label: 'End call requested'
      },
      expect: { shouldEndCall: true, endCallReason: 'user_request' }
    }
  ]
};

const BOOK_JOB_ADDITIONAL_HELP: Scenario = {
  name: 'BOOK_JOB - Customer books job then asks for more help',
  description: 'After booking, customer says yes to additional help, resets to clarify_intent',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'ceiling fan installation' },
          { field: 'problem_description', value: 'install new ceiling fan in master bedroom' },
          { field: 'full_name', value: 'Nina Brooks' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '321 Elm Ave, San Antonio, TX' },
          { field: 'preferred_time', value: 'Monday' }
        ],
        label: 'Fill data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation' }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm' },
      expect: {}
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-HELP' },
        label: 'Job created'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Yes I also need to schedule another service',
        capturedFields: [{ field: 'needs_more_help', value: true }],
        label: 'Wants more help — resets to clarify_intent'
      },
      expect: {
        step: 'clarify_intent',
        intent: 'UNKNOWN',
        intentLocked: false,
        flowComplete: false,
        shouldEndCall: false,
        // Identity data preserved, service-specific data cleared
        collectedData: { first_name: 'Nina', last_name: 'Brooks' },
        collectedDataAbsent: ['service_type', 'preferred_time', 'selected_slot']
      }
    }
  ]
};

// ============================================
// NAME HANDLING SCENARIOS
// ============================================

const BOOK_JOB_ONLY_FIRST_NAME_PROVIDED: Scenario = {
  name: 'BOOK_JOB - Only first name, last name asked separately',
  description: 'Customer gives only first name, engine asks for last name separately',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'outlet repair',
        capturedFields: [
          { field: 'service_type', value: 'outlet repair' },
          { field: 'problem_description', value: 'outlet not working' }
        ],
        label: 'Capture service type and problem'
      },
      expect: { step: 'full_name' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Michael',
        capturedFields: [{ field: 'full_name', value: 'Michael' }],
        label: 'Only first name provided'
      },
      expect: {
        step: 'last_name',
        collectedData: { first_name: 'Michael' },
        collectedDataAbsent: ['last_name']
      }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Anderson',
        capturedFields: [{ field: 'last_name', value: 'Anderson' }],
        label: 'Last name provided separately'
      },
      expect: {
        step: 'phone',
        collectedData: { first_name: 'Michael', last_name: 'Anderson' }
      }
    }
  ]
};

const BOOK_JOB_HYPHENATED_NAME: Scenario = {
  name: 'BOOK_JOB - Hyphenated last name',
  description: 'Customer with hyphenated last name is accepted',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'wiring inspection' },
          { field: 'problem_description', value: 'pre-purchase home inspection' }
        ],
        label: 'Pre-fill'
      },
      expect: { step: 'full_name' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Mary Smith-Johnson',
        capturedFields: [{ field: 'full_name', value: 'Mary Smith-Johnson' }],
        label: 'Hyphenated last name'
      },
      expect: {
        step: 'phone',
        collectedData: { first_name: 'Mary', last_name: 'Smith-Johnson' },
        noValidationErrors: true
      }
    }
  ]
};

const BOOK_JOB_MULTI_PART_LAST_NAME: Scenario = {
  name: 'BOOK_JOB - Multi-part last name (3 words)',
  description: 'Customer with multi-part last name like "Anna Lopez Garcia"',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'outlet installation' },
          { field: 'problem_description', value: 'need new outlets in garage' }
        ],
        label: 'Pre-fill'
      },
      expect: { step: 'full_name' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Anna Lopez Garcia',
        capturedFields: [{ field: 'full_name', value: 'Anna Lopez Garcia' }],
        label: 'Three-part name'
      },
      expect: {
        step: 'phone',
        collectedData: { first_name: 'Anna', last_name: 'Lopez Garcia' }
      }
    }
  ]
};

// ============================================
// VALIDATION SCENARIOS
// ============================================

const VALIDATION_PHONE_RETRY_SUCCESS: Scenario = {
  name: 'VALIDATION - Invalid phone then valid phone',
  description: 'Customer gives partial phone number, then complete one',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'switch replacement' },
          { field: 'problem_description', value: 'light switch is loose and sparking' },
          { field: 'full_name', value: 'Robert Chen' }
        ],
        label: 'Pre-fill to reach phone'
      },
      expect: { step: 'phone' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '555',
        capturedFields: [{ field: 'phone', value: '555' }],
        label: 'Incomplete phone (3 digits)'
      },
      expect: { step: 'phone', validationError: 'phone' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '5551234567',
        capturedFields: [{ field: 'phone', value: '5551234567' }],
        label: 'Valid phone on retry'
      },
      expect: { step: 'service_address', collectedData: { phone: '5551234567' }, noValidationErrors: true }
    }
  ]
};

const VALIDATION_NAME_PLACEHOLDER_REJECTED: Scenario = {
  name: 'VALIDATION - Placeholder name rejected',
  description: 'Placeholder names like "Doe", "Test" are rejected',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'electrical inspection' },
          { field: 'problem_description', value: 'annual electrical safety inspection' }
        ],
        label: 'Pre-fill'
      },
      expect: { step: 'full_name' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'John Doe',
        capturedFields: [{ field: 'full_name', value: 'John Doe' }],
        label: 'Placeholder name "John Doe" rejected'
      },
      expect: { step: 'full_name', validationError: 'full_name' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'John Williams',
        capturedFields: [{ field: 'full_name', value: 'John Williams' }],
        label: 'Real name accepted'
      },
      expect: {
        step: 'phone',
        collectedData: { first_name: 'John', last_name: 'Williams' },
        noValidationErrors: true
      }
    }
  ]
};

const VALIDATION_PHONE_WITH_COUNTRY_CODE: Scenario = {
  name: 'VALIDATION - Phone with country code accepted (last 10 digits)',
  description: 'Phone number with country code prefix is accepted (takes last 10 digits)',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'GFCI installation' },
          { field: 'problem_description', value: 'need GFCI outlets in bathroom' },
          { field: 'full_name', value: 'Maria Lopez' }
        ],
        label: 'Pre-fill'
      },
      expect: { step: 'phone' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '+1 408 555 1234',
        capturedFields: [{ field: 'phone', value: '14085551234' }],
        label: 'Phone with country code'
      },
      expect: {
        step: 'service_address',
        collectedData: { phone: '4085551234' }
      }
    }
  ]
};

// ============================================
// CONFIRMATION FLOW SCENARIOS
// ============================================

const CONFIRMATION_UNCLEAR_THEN_YES: Scenario = {
  name: 'CONFIRMATION - Unclear response then explicit yes',
  description: 'Customer gives unclear response, then confirms clearly',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'panel upgrade' },
          { field: 'problem_description', value: 'upgrade to 200 amp panel' },
          { field: 'full_name', value: 'Kevin Park' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '100 Birch Rd, Plano, TX' },
          { field: 'preferred_time', value: 'Monday morning' }
        ],
        label: 'Fill data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: {
        type: 'confirmation', response: 'unclear',
        label: 'Unclear response — still pending'
      },
      expect: { confirmationPending: true }
    },
    {
      turn: {
        type: 'confirmation', response: 'yes',
        label: 'Clear yes'
      },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-UNCLEAR' },
        label: 'Job creation after confirmation'
      },
      expect: { step: 'offer_additional_help' }
    }
  ]
};

// ============================================
// INTENT SCENARIOS
// ============================================

const INTENT_UNKNOWN_CLARIFY: Scenario = {
  name: 'INTENT - Unknown intent triggers clarification',
  description: 'Vague greeting leads to clarify_intent step',
  steps: [
    {
      turn: {
        type: 'user_speaks', transcript: 'Hi there',
        label: 'Vague greeting — no clear intent'
      },
      expect: { intent: 'UNKNOWN', intentLocked: false }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'I need to schedule an electrician',
        label: 'Clear intent on second turn'
      },
      expect: { intent: 'BOOK_JOB', intentLocked: true }
    }
  ]
};

// ============================================
// EDGE CASE SCENARIOS
// ============================================

const BOOKING_ACTION_FAILURE: Scenario = {
  name: 'EDGE CASE - Job creation action fails',
  description: 'Backend job creation fails, engine records failure',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'outlet repair' },
          { field: 'problem_description', value: 'outlet not working' },
          { field: 'full_name', value: 'Tom Brady' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '555 Main St, Austin, TX' },
          { field: 'preferred_time', value: 'Monday' }
        ],
        label: 'Fill all data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: false,
        result: { error: 'Slot no longer available' },
        label: 'Job creation fails'
      },
      expect: {
        custom: (engine, state) => {
          expect(state.actionResults?.success).toBe(false);
        }
      }
    }
  ]
};

const EMPTY_AVAILABILITY_SLOTS: Scenario = {
  name: 'EDGE CASE - No availability slots returned',
  description: 'Backend returns empty availability, engine goes to slot_selection for graceful handling',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'smoke detector installation' },
          { field: 'problem_description', value: 'install smoke detectors throughout house' },
          { field: 'full_name', value: 'Leo Adams' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '200 Maple Dr, Fort Worth, TX' },
          { field: 'preferred_time', value: 'tomorrow' }
        ],
        label: 'Fill data'
      },
      expect: {}
    },
    {
      turn: {
        type: 'lookup_result', lookupType: 'availability',
        results: [],
        label: 'Empty availability'
      },
      expect: { step: 'slot_selection' }
    }
  ]
};

// ============================================
// COMPLEX REAL-WORLD SCENARIOS
// ============================================

/**
 * Customer books job, realizes time is wrong at confirmation,
 * corrects it, gets new slot from existing availability, re-confirms, completes.
 */
const BOOK_JOB_CORRECTION_FLOW_CHANGE_TIME: Scenario = {
  name: 'COMPLEX - Book job, correct service time at confirmation',
  description: 'Customer says "no" at confirmation because time is wrong, corrects slot, re-confirms, books',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'panel upgrade' },
          { field: 'problem_description', value: 'need 200 amp panel upgrade' },
          { field: 'full_name', value: 'Margaret Chen' },
          { field: 'phone', value: '3125559876' },
          { field: 'service_address', value: '400 Cedar Blvd, Arlington, TX' },
          { field: 'preferred_time', value: 'Wednesday morning' }
        ],
        label: 'Fill all data to reach slot selection'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'First batch of slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'The 9 AM one',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select 9 AM slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: {
        type: 'confirmation', response: 'correction', correctedField: 'selected_slot',
        label: 'Customer says time is wrong'
      },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'request_correction', field: 'selected_slot',
        label: 'Correction clears slot and goes back to slot_selection'
      },
      expect: {
        step: 'slot_selection',
        collectedDataAbsent: ['selected_slot']
      }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Actually the 10 AM please',
        capturedFields: [{
          field: 'selected_slot',
          value: {
            slotId: TWO_SLOTS[1].slotId,
            date: TWO_SLOTS[1].date,
            time: TWO_SLOTS[1].time,
            displayDate: TWO_SLOTS[1].displayDate
          }
        }],
        label: 'Select different slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm this time' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-CORRECTED' },
        label: 'Job creation succeeds'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'No thanks',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'Done'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

/**
 * Customer corrects phone number at confirmation step.
 */
const BOOK_JOB_CORRECTION_FLOW_CHANGE_PHONE: Scenario = {
  name: 'COMPLEX - Correct phone number at confirmation',
  description: 'Customer corrects phone at confirmation, re-enters phone, re-confirms, books',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'EV charger installation' },
          { field: 'problem_description', value: 'install Level 2 EV charger in garage' },
          { field: 'full_name', value: 'Julia Barnes' },
          { field: 'phone', value: '5559991111' },
          { field: 'service_address', value: '900 Walnut St, Dallas, TX' },
          { field: 'preferred_time', value: 'anytime' }
        ],
        label: 'Fill data with wrong phone'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: {
        type: 'confirmation', response: 'correction', correctedField: 'phone',
        label: 'Customer says phone is wrong'
      },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'request_correction', field: 'phone',
        label: 'Correction clears phone, goes to phone step'
      },
      expect: {
        step: 'phone',
        collectedDataAbsent: ['phone']
      }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '5552223333',
        capturedFields: [{ field: 'phone', value: '5552223333' }],
        label: 'Provide corrected phone'
      },
      expect: {
        step: 'final_confirmation',
        collectedData: { phone: '5552223333' },
        confirmationPending: true
      }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm with corrected phone' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-PHONE-FIX' },
        label: 'Job created'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'No',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'Done'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

/**
 * Customer hits multiple validation errors across different fields
 * but eventually provides correct data for each one.
 */
const MULTIPLE_VALIDATION_RETRIES_ALL_PASS: Scenario = {
  name: 'COMPLEX - Multiple validation retries across fields, all eventually pass',
  description: 'Customer gives invalid name and phone — retries each successfully',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'generator hookup',
        capturedFields: [
          { field: 'service_type', value: 'generator hookup' },
          { field: 'problem_description', value: 'install transfer switch for backup generator' }
        ],
        label: 'Service type + problem'
      },
      expect: { step: 'full_name' }
    },
    // Attempt 1: placeholder name -> rejected
    {
      turn: {
        type: 'user_speaks', transcript: 'Jane Doe',
        capturedFields: [{ field: 'full_name', value: 'Jane Doe' }],
        label: 'Placeholder name rejected'
      },
      expect: { step: 'full_name', validationError: 'full_name' }
    },
    // Attempt 2: valid name -> accepted
    {
      turn: {
        type: 'user_speaks', transcript: 'Jane Richardson',
        capturedFields: [{ field: 'full_name', value: 'Jane Richardson' }],
        label: 'Valid name accepted'
      },
      expect: { step: 'phone', collectedData: { first_name: 'Jane', last_name: 'Richardson' }, noValidationErrors: true }
    },
    // Phone attempt 1: too short -> rejected
    {
      turn: {
        type: 'user_speaks', transcript: '555123',
        capturedFields: [{ field: 'phone', value: '555123' }],
        label: 'Phone too short'
      },
      expect: { step: 'phone', validationError: 'phone' }
    },
    // Phone attempt 2: valid -> accepted
    {
      turn: {
        type: 'user_speaks', transcript: '5551231234',
        capturedFields: [{ field: 'phone', value: '5551231234' }],
        label: 'Valid phone'
      },
      expect: { step: 'service_address', collectedData: { phone: '5551231234' }, noValidationErrors: true }
    }
  ]
};

/**
 * Customer explicitly requests to speak to a human mid-flow.
 */
const HUMAN_TRANSFER_REQUEST: Scenario = {
  name: 'COMPLEX - Customer requests human transfer mid-flow',
  description: 'Customer asks for human agent during data collection, triggers escalation',
  steps: [
    {
      turn: { type: 'user_speaks', transcript: 'I need an electrician', label: 'BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB', intentLocked: true }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'rewiring',
        capturedFields: [{ field: 'service_type', value: 'rewiring' }],
        label: 'Service type'
      },
      expect: { step: 'problem_description' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Can I just speak to a real person please?',
        label: 'Customer requests human'
      },
      expect: {}
    },
    {
      turn: {
        type: 'request_escalation', reason: 'customer_requested_human',
        label: 'Escalation triggered'
      },
      expect: {
        needsEscalation: true,
        escalationReason: 'customer_requested_human',
        step: 'escalate'
      }
    }
  ]
};

/**
 * Customer starts with vague greeting, gets clarified, then completes full booking.
 * Tests the UNKNOWN -> clarify_intent -> BOOK_JOB -> complete end-to-end journey.
 */
const FULL_JOURNEY_FROM_VAGUE_GREETING: Scenario = {
  name: 'COMPLEX - Vague greeting -> clarify -> full BOOK_JOB flow',
  description: 'Customer greets vaguely, clarifies intent, completes full job booking',
  steps: [
    {
      turn: {
        type: 'user_speaks', transcript: 'Hi, I need some help',
        label: 'Vague greeting — no clear intent'
      },
      expect: { intent: 'UNKNOWN', intentLocked: false, turnCount: 1 }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'I need to schedule an electrician to come out',
        label: 'Clarified intent'
      },
      expect: { intent: 'BOOK_JOB', intentLocked: true, step: 'service_type' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'I need some outlets installed',
        capturedFields: [{ field: 'service_type', value: 'outlet installation' }],
        label: 'Service type'
      },
      expect: { step: 'problem_description' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'I need two new outlets added in my home office',
        capturedFields: [{ field: 'problem_description', value: 'need two new outlets in home office' }],
        label: 'Problem description'
      },
      expect: { step: 'full_name' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Angela Foster',
        capturedFields: [{ field: 'full_name', value: 'Angela Foster' }],
        label: 'Name'
      },
      expect: { step: 'phone' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '6465559999',
        capturedFields: [{ field: 'phone', value: '6465559999' }],
        label: 'Phone'
      },
      expect: { step: 'service_address' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '250 Congress Ave, Austin, TX',
        capturedFields: [{ field: 'service_address', value: '250 Congress Ave, Austin, TX' }],
        label: 'Service address'
      },
      expect: { step: 'preferred_time' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'sometime next week',
        capturedFields: [{ field: 'preferred_time', value: 'sometime next week' }],
        label: 'Preferred time'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'the 9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-VAGUE' },
        label: 'Job created'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'No I am good',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'Done'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

/**
 * Customer provides only first name at full_name step, then provides last name
 * separately, then completes full BOOK_JOB flow.
 */
const SPLIT_NAME_FULL_BOOKING: Scenario = {
  name: 'COMPLEX - First name only -> last name -> full booking',
  description: 'Customer gives first name only at full_name, last_name asked separately, completes booking',
  steps: [
    {
      turn: { type: 'user_speaks', transcript: 'I need an electrician to install a ceiling fan', label: 'BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB', intentLocked: true }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'ceiling fan installation',
        capturedFields: [{ field: 'service_type', value: 'ceiling fan installation' }],
        label: 'Service type'
      },
      expect: { step: 'problem_description' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'replacing an old ceiling fan with a new one in the living room',
        capturedFields: [{ field: 'problem_description', value: 'replacing old ceiling fan with new one in living room' }],
        label: 'Problem description'
      },
      expect: { step: 'full_name' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Catherine',
        capturedFields: [{ field: 'full_name', value: 'Catherine' }],
        label: 'Only first name'
      },
      expect: {
        step: 'last_name',
        collectedData: { first_name: 'Catherine' },
        collectedDataAbsent: ['last_name']
      }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Walsh',
        capturedFields: [{ field: 'last_name', value: 'Walsh' }],
        label: 'Last name separately'
      },
      expect: { step: 'phone', collectedData: { first_name: 'Catherine', last_name: 'Walsh' } }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '8185557777',
        capturedFields: [{ field: 'phone', value: '8185557777' }],
        label: 'Phone'
      },
      expect: { step: 'service_address' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '750 River Rd, Round Rock, TX',
        capturedFields: [{ field: 'service_address', value: '750 River Rd, Round Rock, TX' }],
        label: 'Service address'
      },
      expect: { step: 'preferred_time' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'Friday',
        capturedFields: [{ field: 'preferred_time', value: 'Friday' }],
        label: 'Preferred time'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm' },
      expect: { confirmationPending: false }
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-SPLIT-NAME' },
        label: 'Job created'
      },
      expect: { step: 'offer_additional_help' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'No',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'Done'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

/**
 * Customer asks additional questions at offer_additional_help before ending.
 * Tests storeAdditionalQuestion and the overall flow.
 */
const ADDITIONAL_QUESTIONS_BEFORE_ENDING: Scenario = {
  name: 'COMPLEX - Customer asks questions at offer_additional_help',
  description: 'After booking, customer asks about warranty and service hours before ending',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'outdoor lighting' },
          { field: 'problem_description', value: 'install landscape lighting in backyard' },
          { field: 'full_name', value: 'Nathan Blake' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '888 Sunset Blvd, Austin, TX' },
          { field: 'preferred_time', value: 'Monday' }
        ],
        label: 'Fill data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation' }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm' },
      expect: {}
    },
    {
      turn: {
        type: 'action_result', success: true,
        result: { confirmationNumber: 'JOB-QA' },
        label: 'Job created'
      },
      expect: { step: 'offer_additional_help' }
    },
    // Customer asks questions (these are stored for service manager review)
    {
      turn: {
        type: 'store_question', question: 'Do you offer a warranty on the work?', topic: 'warranty',
        label: 'Question about warranty'
      },
      expect: {
        custom: (engine, state) => {
          expect(state.collectedData.additional_questions?.length).toBe(1);
          expect(state.collectedData.additional_questions?.[0].question).toBe('Do you offer a warranty on the work?');
          expect(state.collectedData.additional_questions?.[0].topic).toBe('warranty');
        }
      }
    },
    {
      turn: {
        type: 'store_question', question: 'What are your service hours?', topic: 'hours',
        label: 'Question about hours'
      },
      expect: {
        custom: (engine, state) => {
          expect(state.collectedData.additional_questions?.length).toBe(2);
        }
      }
    },
    // Now they're done
    {
      turn: {
        type: 'user_speaks', transcript: 'That is all I needed',
        capturedFields: [{ field: 'needs_more_help', value: false }],
        label: 'Done'
      },
      expect: { flowComplete: true, shouldEndCall: true }
    }
  ]
};

/**
 * Job creation action fails (slot no longer available), engine records failure.
 */
const BOOKING_FAILURE_THEN_RETRY: Scenario = {
  name: 'COMPLEX - Job creation fails, customer could retry',
  description: 'Job creation fails (slot taken), engine records the failure',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'whole house surge protection' },
          { field: 'problem_description', value: 'install whole house surge protector' },
          { field: 'full_name', value: 'Derek Palmer' },
          { field: 'phone', value: '9175556789' },
          { field: 'service_address', value: '345 Pecan St, San Marcos, TX' },
          { field: 'preferred_time', value: 'anytime' }
        ],
        label: 'Fill all data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select 9 AM'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm' },
      expect: { confirmationPending: false }
    },
    // Job creation FAILS — slot was taken
    {
      turn: {
        type: 'action_result', success: false,
        result: { error: 'Slot no longer available' },
        label: 'Job creation fails — slot taken'
      },
      expect: {
        custom: (engine, state) => {
          expect(state.actionResults?.success).toBe(false);
          expect(state.actionResults?.error).toBe('Slot no longer available');
        }
      }
    }
  ]
};

/**
 * Pending action detection: at create_job step, action should ONLY be
 * pending after confirmation (not before).
 */
const PENDING_ACTION_CREATE_JOB_REQUIRES_CONFIRMATION: Scenario = {
  name: 'COMPLEX - Create job action requires confirmation before pending',
  description: 'Verifies create_job action is NOT pending before confirmation, IS pending after',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'outlet repair' },
          { field: 'problem_description', value: 'outlet sparking' },
          { field: 'full_name', value: 'Stella Cruz' },
          { field: 'phone', value: '5551234567' },
          { field: 'service_address', value: '111 First St, Austin, TX' },
          { field: 'preferred_time', value: 'Monday' }
        ],
        label: 'Fill all data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: '9 AM',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot -> enters confirmation'
      },
      expect: {
        step: 'final_confirmation',
        confirmationPending: true,
        // Before confirmation: no pending action
        hasPendingAction: false
      }
    },
    {
      turn: { type: 'confirmation', response: 'yes', label: 'Confirm job booking' },
      expect: {
        confirmationPending: false,
        // Confirmation received — state records 'yes'
        custom: (engine, state) => {
          expect(state.confirmation.response).toBe('yes');
        }
      }
    },
    // processTurn advances step from final_confirmation to create_job
    // THEN getPendingAction() returns the create_job action
    {
      turn: { type: 'user_speaks', transcript: '', label: 'ProcessTurn advances to create_job' },
      expect: {
        hasPendingAction: true,
        pendingActionType: 'create_job',
        custom: (engine, state) => {
          const action = engine.getPendingAction();
          expect(action).not.toBeNull();
          expect(action?.params.slot_id).toBe(SLOT_SELECTION_1.slotId);
          expect(action?.params.customer_first_name).toBeDefined();
        }
      }
    }
  ]
};

/**
 * Customer says "no" at confirmation, decides not to proceed.
 * Then ends the call.
 */
const BOOK_JOB_CHANGED_MIND_AT_CONFIRMATION: Scenario = {
  name: 'COMPLEX - Customer changes mind at confirmation, ends call',
  description: 'Customer reaches final confirmation, says no, decides to end call',
  steps: [
    {
      turn: { type: 'set_intent', intent: 'BOOK_JOB', label: 'Set BOOK_JOB intent' },
      expect: { intent: 'BOOK_JOB' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'setup',
        capturedFields: [
          { field: 'service_type', value: 'hot tub wiring' },
          { field: 'problem_description', value: 'wire new hot tub in backyard' },
          { field: 'full_name', value: 'Victor Hayes' },
          { field: 'phone', value: '5559876543' },
          { field: 'service_address', value: '222 Lake Dr, Georgetown, TX' },
          { field: 'preferred_time', value: 'next week' }
        ],
        label: 'Provide all data'
      },
      expect: {}
    },
    {
      turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS, label: 'Slots' },
      expect: { step: 'slot_selection' }
    },
    {
      turn: {
        type: 'user_speaks', transcript: 'the 9 AM slot',
        capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
        label: 'Select slot'
      },
      expect: { step: 'final_confirmation', confirmationPending: true }
    },
    {
      turn: {
        type: 'confirmation', response: 'no',
        label: 'Customer says no — changed their mind'
      },
      expect: { confirmationPending: false }
    },
    // Customer decides they don't want to proceed
    {
      turn: {
        type: 'request_end_call', reason: 'user_request',
        label: 'Customer wants to end call'
      },
      expect: { shouldEndCall: true, endCallReason: 'user_request' }
    }
  ]
};

// ============================================
// ALL SCENARIOS
// ============================================

const ALL_SCENARIOS: Scenario[] = [
  // BOOK_JOB flow - core paths
  BOOK_JOB_HAPPY_PATH,
  BOOK_JOB_SLOT_REJECTION_AND_RETRY,
  BOOK_JOB_CONFIRMATION_REJECTION_CORRECTION,
  BOOK_JOB_VALIDATION_PHONE_FAILURE,
  BOOK_JOB_ESCALATION_PHONE_EXHAUSTION,
  BOOK_JOB_END_CALL_EARLY,
  BOOK_JOB_ADDITIONAL_HELP,

  // Name handling
  BOOK_JOB_ONLY_FIRST_NAME_PROVIDED,
  BOOK_JOB_HYPHENATED_NAME,
  BOOK_JOB_MULTI_PART_LAST_NAME,

  // Validation errors
  VALIDATION_PHONE_RETRY_SUCCESS,
  VALIDATION_NAME_PLACEHOLDER_REJECTED,
  VALIDATION_PHONE_WITH_COUNTRY_CODE,

  // Confirmation flow
  CONFIRMATION_UNCLEAR_THEN_YES,

  // Intent
  INTENT_UNKNOWN_CLARIFY,

  // Edge cases
  BOOKING_ACTION_FAILURE,
  EMPTY_AVAILABILITY_SLOTS,

  // Complex real-world scenarios
  BOOK_JOB_CORRECTION_FLOW_CHANGE_TIME,
  BOOK_JOB_CORRECTION_FLOW_CHANGE_PHONE,
  MULTIPLE_VALIDATION_RETRIES_ALL_PASS,
  HUMAN_TRANSFER_REQUEST,
  FULL_JOURNEY_FROM_VAGUE_GREETING,
  SPLIT_NAME_FULL_BOOKING,
  ADDITIONAL_QUESTIONS_BEFORE_ENDING,
  BOOKING_FAILURE_THEN_RETRY,
  PENDING_ACTION_CREATE_JOB_REQUIRES_CONFIRMATION,
  BOOK_JOB_CHANGED_MIND_AT_CONFIRMATION,
];

// ============================================
// TEST RUNNER
// ============================================

describe('Orchestration Engine - Scenario Replay', () => {
  describe('BOOK_JOB Flow', () => {
    it(BOOK_JOB_HAPPY_PATH.name, () => runScenario(BOOK_JOB_HAPPY_PATH));
    it(BOOK_JOB_SLOT_REJECTION_AND_RETRY.name, () => runScenario(BOOK_JOB_SLOT_REJECTION_AND_RETRY));
    it(BOOK_JOB_CONFIRMATION_REJECTION_CORRECTION.name, () => runScenario(BOOK_JOB_CONFIRMATION_REJECTION_CORRECTION));
    it(BOOK_JOB_VALIDATION_PHONE_FAILURE.name, () => runScenario(BOOK_JOB_VALIDATION_PHONE_FAILURE));
    it(BOOK_JOB_ESCALATION_PHONE_EXHAUSTION.name, () => runScenario(BOOK_JOB_ESCALATION_PHONE_EXHAUSTION));
    it(BOOK_JOB_END_CALL_EARLY.name, () => runScenario(BOOK_JOB_END_CALL_EARLY));
    it(BOOK_JOB_ADDITIONAL_HELP.name, () => runScenario(BOOK_JOB_ADDITIONAL_HELP));
  });

  describe('Name Handling', () => {
    it(BOOK_JOB_ONLY_FIRST_NAME_PROVIDED.name, () => runScenario(BOOK_JOB_ONLY_FIRST_NAME_PROVIDED));
    it(BOOK_JOB_HYPHENATED_NAME.name, () => runScenario(BOOK_JOB_HYPHENATED_NAME));
    it(BOOK_JOB_MULTI_PART_LAST_NAME.name, () => runScenario(BOOK_JOB_MULTI_PART_LAST_NAME));
  });

  describe('Validation Errors', () => {
    it(VALIDATION_PHONE_RETRY_SUCCESS.name, () => runScenario(VALIDATION_PHONE_RETRY_SUCCESS));
    it(VALIDATION_NAME_PLACEHOLDER_REJECTED.name, () => runScenario(VALIDATION_NAME_PLACEHOLDER_REJECTED));
    it(VALIDATION_PHONE_WITH_COUNTRY_CODE.name, () => runScenario(VALIDATION_PHONE_WITH_COUNTRY_CODE));
  });

  describe('Confirmation Flow', () => {
    it(CONFIRMATION_UNCLEAR_THEN_YES.name, () => runScenario(CONFIRMATION_UNCLEAR_THEN_YES));
  });

  describe('Intent Detection', () => {
    it(INTENT_UNKNOWN_CLARIFY.name, () => runScenario(INTENT_UNKNOWN_CLARIFY));
  });

  describe('Edge Cases', () => {
    it(BOOKING_ACTION_FAILURE.name, () => runScenario(BOOKING_ACTION_FAILURE));
    it(EMPTY_AVAILABILITY_SLOTS.name, () => runScenario(EMPTY_AVAILABILITY_SLOTS));
  });

  describe('Complex Real-World Scenarios', () => {
    it(BOOK_JOB_CORRECTION_FLOW_CHANGE_TIME.name, () => runScenario(BOOK_JOB_CORRECTION_FLOW_CHANGE_TIME));
    it(BOOK_JOB_CORRECTION_FLOW_CHANGE_PHONE.name, () => runScenario(BOOK_JOB_CORRECTION_FLOW_CHANGE_PHONE));
    it(MULTIPLE_VALIDATION_RETRIES_ALL_PASS.name, () => runScenario(MULTIPLE_VALIDATION_RETRIES_ALL_PASS));
    it(HUMAN_TRANSFER_REQUEST.name, () => runScenario(HUMAN_TRANSFER_REQUEST));
    it(FULL_JOURNEY_FROM_VAGUE_GREETING.name, () => runScenario(FULL_JOURNEY_FROM_VAGUE_GREETING));
    it(SPLIT_NAME_FULL_BOOKING.name, () => runScenario(SPLIT_NAME_FULL_BOOKING));
    it(ADDITIONAL_QUESTIONS_BEFORE_ENDING.name, () => runScenario(ADDITIONAL_QUESTIONS_BEFORE_ENDING));
    it(BOOKING_FAILURE_THEN_RETRY.name, () => runScenario(BOOKING_FAILURE_THEN_RETRY));
    it(PENDING_ACTION_CREATE_JOB_REQUIRES_CONFIRMATION.name, () => runScenario(PENDING_ACTION_CREATE_JOB_REQUIRES_CONFIRMATION));
    it(BOOK_JOB_CHANGED_MIND_AT_CONFIRMATION.name, () => runScenario(BOOK_JOB_CHANGED_MIND_AT_CONFIRMATION));
  });

  // ============================================
  // MULTI-FIELD CAPTURE SCENARIOS
  // ============================================

  describe('Multi-Field Capture', () => {
    const MULTI_FIELD_NAME_AND_SERVICE: Scenario = {
      name: 'Multi-field: name + service type from greeting',
      steps: [
        {
          turn: {
            type: 'user_speaks',
            transcript: 'Hi, I\'m John Smith and I need outlet repair',
            capturedFields: [
              { field: 'first_name', value: 'John' },
              { field: 'last_name', value: 'Smith' },
              { field: 'service_type', value: 'outlet repair' },
            ],
            label: 'Greeting with name + service',
          },
          expect: { intent: 'BOOK_JOB', step: 'problem_description', collectedData: { first_name: 'John', last_name: 'Smith', service_type: 'outlet repair' } },
        },
      ],
    };

    const MULTI_FIELD_SKIP_TO_PHONE: Scenario = {
      name: 'Multi-field: name + service + address → skips to phone',
      steps: [
        {
          turn: {
            type: 'user_speaks',
            transcript: 'I\'m Sarah Jones, need outlet repair at 42 Oak St',
            capturedFields: [
              { field: 'first_name', value: 'Sarah' },
              { field: 'last_name', value: 'Jones' },
              { field: 'service_type', value: 'outlet repair' },
              { field: 'service_address', value: '42 Oak St' },
            ],
            label: 'Greeting with 4 fields',
          },
          expect: {
            intent: 'BOOK_JOB',
            step: 'problem_description',
            collectedData: { first_name: 'Sarah', service_address: '42 Oak St' },
          },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'The outlet sparked',
            capturedFields: [{ field: 'problem_description', value: 'outlet sparked' }],
            label: 'Problem captured',
          },
          expect: {
            step: 'phone',
            collectedData: { problem_description: 'outlet sparked' },
          },
        },
      ],
    };

    const MULTI_FIELD_OUT_OF_ORDER_PHONE: Scenario = {
      name: 'Out-of-order: phone given during service_type step',
      steps: [
        {
          turn: {
            type: 'user_speaks',
            transcript: 'I need an outlet fixed',
            capturedFields: [{ field: 'service_type', value: 'outlet repair' }],
            label: 'Intent + service type',
          },
          expect: { intent: 'BOOK_JOB', step: 'problem_description' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'It sparks and my number is 555-123-4567',
            capturedFields: [
              { field: 'problem_description', value: 'sparks' },
              { field: 'phone', value: '5551234567' },
            ],
            label: 'Problem + phone out-of-order',
          },
          expect: {
            step: 'full_name',
            collectedData: { problem_description: 'sparks', phone: '5551234567' },
          },
        },
      ],
    };

    const MULTI_FIELD_PROMPT_STILL_NEEDED: Scenario = {
      name: 'STILL NEEDED appears when few fields remain',
      steps: [
        {
          turn: {
            type: 'user_speaks',
            transcript: 'I need outlet repair',
            capturedFields: [{ field: 'service_type', value: 'outlet repair' }],
          },
          expect: { intent: 'BOOK_JOB', step: 'problem_description' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'It\'s broken, I\'m John Smith at 123 Main St',
            capturedFields: [
              { field: 'problem_description', value: 'broken' },
              { field: 'first_name', value: 'John' },
              { field: 'last_name', value: 'Smith' },
              { field: 'service_address', value: '123 Main St' },
            ],
            label: 'Batch capture leaves phone + time',
          },
          expect: {
            step: 'phone',
            collectedData: { first_name: 'John', service_address: '123 Main St' },
            promptContains: 'STILL NEEDED',
          },
        },
      ],
    };

    const MULTI_FIELD_TWO_REMAINING_SUGGEST: Scenario = {
      name: 'Suggests asking together when 2 fields remain',
      steps: [
        {
          turn: {
            type: 'user_speaks',
            transcript: 'I need outlet repair',
            capturedFields: [{ field: 'service_type', value: 'outlet repair' }],
          },
          expect: { intent: 'BOOK_JOB' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'The outlet is broken',
            capturedFields: [{ field: 'problem_description', value: 'broken' }],
          },
          expect: { step: 'full_name' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'John Smith, 555-123-4567, 123 Main',
            capturedFields: [
              { field: 'first_name', value: 'John' },
              { field: 'last_name', value: 'Smith' },
              { field: 'phone', value: '5551234567' },
              { field: 'service_address', value: '123 Main' },
            ],
            label: 'Big batch — only preferred_time remains',
          },
          expect: {
            step: 'preferred_time',
            promptContains: 'STILL NEEDED',
          },
        },
      ],
    };

    it(MULTI_FIELD_NAME_AND_SERVICE.name, () => runScenario(MULTI_FIELD_NAME_AND_SERVICE));
    it(MULTI_FIELD_SKIP_TO_PHONE.name, () => runScenario(MULTI_FIELD_SKIP_TO_PHONE));
    it(MULTI_FIELD_OUT_OF_ORDER_PHONE.name, () => runScenario(MULTI_FIELD_OUT_OF_ORDER_PHONE));
    it(MULTI_FIELD_PROMPT_STILL_NEEDED.name, () => runScenario(MULTI_FIELD_PROMPT_STILL_NEEDED));
    it(MULTI_FIELD_TWO_REMAINING_SUGGEST.name, () => runScenario(MULTI_FIELD_TWO_REMAINING_SUGGEST));
  });

  // ============================================
  // CONFIRMATION & CORRECTION SCENARIOS
  // ============================================

  describe('Confirmation & Corrections', () => {
    // Helper: fully-booked engine state ready for confirmation
    const FULL_BOOKING_DATA = {
      service_type: 'outlet repair',
      problem_description: 'outlet sparking',
      first_name: 'John',
      last_name: 'Smith',
      phone: '5551234567',
      service_address: '123 Main St',
      preferred_time: 'Monday morning',
    };

    const CONFIRMATION_THEN_BOOK: Scenario = {
      name: 'Confirm → create_job → offer_additional_help',
      steps: [
        { turn: { type: 'set_intent', intent: 'BOOK_JOB' }, expect: { intent: 'BOOK_JOB' } },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'outlet repair, sparking, John Smith, 5551234567, 123 Main St, Monday morning',
            capturedFields: Object.entries(FULL_BOOKING_DATA).map(([k, v]) => ({ field: k as any, value: v })),
          },
          // preferred_time captured → engine auto-advances to slot_selection
          expect: { step: 'slot_selection' },
        },
        {
          turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS },
          expect: { step: 'slot_selection' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'the 9am',
            capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
          },
          expect: { step: 'final_confirmation', confirmationPending: true },
        },
        {
          turn: { type: 'confirmation', response: 'yes', label: 'Confirm booking' },
          expect: { confirmationPending: false },
        },
        {
          turn: { type: 'action_result', success: true, result: { confirmationNumber: 'JOB-999' } },
          expect: { step: 'offer_additional_help' },
        },
      ],
    };

    const CONFIRMATION_REJECTION: Scenario = {
      name: 'User rejects at confirmation → confirmation.response=no',
      steps: [
        { turn: { type: 'set_intent', intent: 'BOOK_JOB' }, expect: { intent: 'BOOK_JOB' } },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'all info',
            capturedFields: Object.entries(FULL_BOOKING_DATA).map(([k, v]) => ({ field: k as any, value: v })),
          },
          expect: { step: 'slot_selection' },
        },
        {
          turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS },
          expect: { step: 'slot_selection' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'the 9am',
            capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
          },
          expect: { step: 'final_confirmation', confirmationPending: true },
        },
        {
          turn: { type: 'confirmation', response: 'no' },
          // Engine records response=no, confirmation no longer pending
          expect: {
            confirmationPending: false,
            custom: (_engine, state) => {
              expect(state.confirmation.response).toBe('no');
            },
          },
        },
      ],
    };

    const SINGLE_FIELD_CORRECTION: Scenario = {
      name: 'Single field correction at confirmation → correctedField set',
      steps: [
        { turn: { type: 'set_intent', intent: 'BOOK_JOB' }, expect: { intent: 'BOOK_JOB' } },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'info',
            capturedFields: Object.entries(FULL_BOOKING_DATA).map(([k, v]) => ({ field: k as any, value: v })),
          },
          expect: { step: 'slot_selection' },
        },
        {
          turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS },
          expect: { step: 'slot_selection' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'the 9am',
            capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
          },
          expect: { step: 'final_confirmation' },
        },
        {
          // Correction request — engine enters correction mode
          turn: { type: 'request_correction', field: 'phone' },
          expect: {
            step: 'phone',
          },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: '555-999-8888',
            capturedFields: [{ field: 'phone', value: '5559998888' }],
          },
          expect: {
            step: 'final_confirmation',
            collectedData: { phone: '5559998888' },
            promptContains: 'Re-Confirmation',
          },
        },
      ],
    };

    const ESCALATION_MID_FLOW: Scenario = {
      name: 'User requests escalation mid-flow',
      steps: [
        { turn: { type: 'set_intent', intent: 'BOOK_JOB' }, expect: { intent: 'BOOK_JOB' } },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'outlet repair',
            capturedFields: [{ field: 'service_type', value: 'outlet repair' }],
          },
          expect: { step: 'problem_description' },
        },
        {
          turn: { type: 'request_escalation', reason: 'customer_requested_human' },
          expect: { needsEscalation: true, escalationReason: 'customer_requested_human' },
        },
      ],
    };

    const END_CALL_AFTER_HELP_DECLINED: Scenario = {
      name: 'End call after additional help declined',
      steps: [
        { turn: { type: 'set_intent', intent: 'BOOK_JOB' }, expect: { intent: 'BOOK_JOB' } },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'all data',
            capturedFields: Object.entries(FULL_BOOKING_DATA).map(([k, v]) => ({ field: k as any, value: v })),
          },
          expect: { step: 'slot_selection' },
        },
        {
          turn: { type: 'lookup_result', lookupType: 'availability', results: TWO_SLOTS },
          expect: { step: 'slot_selection' },
        },
        {
          turn: {
            type: 'user_speaks',
            transcript: 'the 9am',
            capturedFields: [{ field: 'selected_slot', value: SLOT_SELECTION_1 }],
          },
          expect: { step: 'final_confirmation' },
        },
        {
          turn: { type: 'confirmation', response: 'yes', label: 'Confirm booking' },
          expect: { confirmationPending: false },
        },
        {
          turn: { type: 'action_result', success: true, result: { confirmationNumber: 'JOB-100' } },
          expect: { step: 'offer_additional_help' },
        },
        {
          turn: { type: 'request_end_call', reason: 'completed' },
          expect: { shouldEndCall: true, endCallReason: 'completed' },
        },
      ],
    };

    it(CONFIRMATION_THEN_BOOK.name, () => runScenario(CONFIRMATION_THEN_BOOK));
    it(CONFIRMATION_REJECTION.name, () => runScenario(CONFIRMATION_REJECTION));
    it(SINGLE_FIELD_CORRECTION.name, () => runScenario(SINGLE_FIELD_CORRECTION));
    it(ESCALATION_MID_FLOW.name, () => runScenario(ESCALATION_MID_FLOW));
    it(END_CALL_AFTER_HELP_DECLINED.name, () => runScenario(END_CALL_AFTER_HELP_DECLINED));
  });
});
