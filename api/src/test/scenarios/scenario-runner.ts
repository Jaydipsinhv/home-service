/**
 * Scenario Replay Test Runner
 *
 * Replays scripted conversations through the OrchestrationEngine
 * and verifies state at every turn. No mocks needed — the engine
 * is a pure state machine.
 *
 * Usage:
 *   runScenario(MY_SCENARIO)  // throws on first assertion failure
 */

import { expect } from 'vitest';
import { OrchestrationEngine } from '../../features/call-session/orchestration/orchestration.engine.js';
import {
  Step,
  Intent,
  CollectedData,
  OrchestrationState,
  AvailableSlot,
} from '../../features/call-session/orchestration/types.js';

// ============================================
// Turn Types
// ============================================

/** User speaks and optionally LLM captures data via function calls */
interface UserSpeaksTurn {
  type: 'user_speaks';
  transcript: string;
  capturedFields?: Array<{ field: keyof CollectedData; value: any }>;
  label?: string;
}

/** Manually set intent (shortcut for test setup) */
interface SetIntentTurn {
  type: 'set_intent';
  intent: Intent;
  lock?: boolean;
  label?: string;
}

/** Backend feeds availability lookup results */
interface LookupResultTurn {
  type: 'lookup_result';
  lookupType: 'availability';
  results: AvailableSlot[];
  label?: string;
}

/** User confirms or rejects at confirmation step */
interface ConfirmationTurn {
  type: 'confirmation';
  response: 'yes' | 'no' | 'correction' | 'unclear';
  correctedField?: string;
  label?: string;
}

/** Backend records action result (book/reschedule/cancel) */
interface ActionResultTurn {
  type: 'action_result';
  success: boolean;
  result: any;
  label?: string;
}

/** Customer requests correction of a previously captured field */
interface RequestCorrectionTurn {
  type: 'request_correction';
  field: string;
  label?: string;
}

/** Customer requests human escalation */
interface RequestEscalationTurn {
  type: 'request_escalation';
  reason: string;
  label?: string;
}

/** Customer or system requests end call */
interface RequestEndCallTurn {
  type: 'request_end_call';
  reason?: 'completed' | 'user_request' | 'escalation' | 'error';
  label?: string;
}

/** Store an additional question asked by customer */
interface StoreQuestionTurn {
  type: 'store_question';
  question: string;
  topic: string;
  label?: string;
}

export type ScenarioTurn =
  | UserSpeaksTurn
  | SetIntentTurn
  | LookupResultTurn
  | ConfirmationTurn
  | ActionResultTurn
  | RequestCorrectionTurn
  | RequestEscalationTurn
  | RequestEndCallTurn
  | StoreQuestionTurn;

// ============================================
// Assertions
// ============================================

/** All fields optional — only check what matters per turn */
export interface TurnAssertions {
  step?: Step;
  intent?: Intent;
  intentLocked?: boolean;
  collectedData?: Partial<Record<keyof CollectedData, any>>;
  collectedDataAbsent?: (keyof CollectedData)[];
  confirmationPending?: boolean;
  flowComplete?: boolean;
  shouldEndCall?: boolean;
  needsEscalation?: boolean;
  escalationReason?: string;
  endCallReason?: string;
  hasPendingAction?: boolean;
  pendingActionType?: string;
  turnCount?: number;
  promptContains?: string | string[];
  promptNotContains?: string | string[];
  validationError?: string;
  noValidationErrors?: boolean;
  custom?: (engine: OrchestrationEngine, state: OrchestrationState, turnIndex: number) => void;
}

// ============================================
// Scenario Definition
// ============================================

export interface ScenarioStep {
  turn: ScenarioTurn;
  expect: TurnAssertions;
}

export interface Scenario {
  name: string;
  description?: string;
  steps: ScenarioStep[];
}

// ============================================
// Mock Data Helpers
// ============================================

export function createMockSlots(count: number = 2): AvailableSlot[] {
  const slots: AvailableSlot[] = [];
  for (let i = 0; i < count; i++) {
    const hour = 9 + i;
    const period = hour < 12 ? 'AM' : 'PM';
    const displayHour = hour > 12 ? hour - 12 : hour;
    slots.push({
      slotId: `slot-${i + 1}`,
      date: '2025-01-20',
      time: `${displayHour}:00 ${period}`,
      displayDate: 'Monday, January 20th',
      displayTime: `${displayHour}:00 ${period}`
    });
  }
  return slots;
}

// ============================================
// Turn Execution
// ============================================

function executeTurn(engine: OrchestrationEngine, turn: ScenarioTurn): void {
  switch (turn.type) {
    case 'user_speaks': {
      engine.processTurn({ transcript: turn.transcript });
      if (turn.capturedFields) {
        for (const { field, value } of turn.capturedFields) {
          engine.captureField(field, value);
        }
      }
      break;
    }

    case 'set_intent': {
      engine.setIntent(turn.intent, turn.lock ?? true);
      break;
    }

    case 'lookup_result': {
      engine.recordLookupResult(turn.lookupType, turn.results);
      break;
    }

    case 'confirmation': {
      engine.processConfirmationFromLLM(turn.response, turn.correctedField);
      break;
    }

    case 'action_result': {
      engine.recordActionResult(turn.success, turn.result);
      break;
    }

    case 'request_correction': {
      engine.requestCorrection(turn.field);
      break;
    }

    case 'request_escalation': {
      engine.requestEscalation(turn.reason);
      break;
    }

    case 'request_end_call': {
      engine.requestEndCall(turn.reason ?? 'user_request');
      break;
    }

    case 'store_question': {
      engine.storeAdditionalQuestion(turn.question, turn.topic);
      break;
    }
  }
}

// ============================================
// Assertion Engine
// ============================================

function assertState(
  engine: OrchestrationEngine,
  assertions: TurnAssertions,
  scenarioName: string,
  turnLabel: string
): void {
  const state = engine.getState();
  const prefix = `[${scenarioName}] ${turnLabel}`;

  if (assertions.step !== undefined) {
    expect(state.step, `${prefix}: expected step '${assertions.step}' but got '${state.step}'`)
      .toBe(assertions.step);
  }

  if (assertions.intent !== undefined) {
    expect(state.intent, `${prefix}: expected intent '${assertions.intent}' but got '${state.intent}'`)
      .toBe(assertions.intent);
  }

  if (assertions.intentLocked !== undefined) {
    expect(state.intentLocked, `${prefix}: expected intentLocked=${assertions.intentLocked}`)
      .toBe(assertions.intentLocked);
  }

  if (assertions.collectedData) {
    for (const [field, expectedValue] of Object.entries(assertions.collectedData)) {
      const actual = (state.collectedData as any)[field];
      if (typeof expectedValue === 'object' && expectedValue !== null && !Array.isArray(expectedValue)) {
        expect(actual, `${prefix}: collectedData.${field} mismatch`).toMatchObject(expectedValue);
      } else {
        expect(actual, `${prefix}: expected collectedData.${field}='${expectedValue}' but got '${actual}'`)
          .toBe(expectedValue);
      }
    }
  }

  if (assertions.collectedDataAbsent) {
    for (const field of assertions.collectedDataAbsent) {
      expect((state.collectedData as any)[field],
        `${prefix}: expected collectedData.${field} to be undefined`
      ).toBeUndefined();
    }
  }

  if (assertions.confirmationPending !== undefined) {
    expect(state.confirmation.pending, `${prefix}: expected confirmation.pending=${assertions.confirmationPending}`)
      .toBe(assertions.confirmationPending);
  }

  if (assertions.flowComplete !== undefined) {
    expect(state.flowComplete, `${prefix}: expected flowComplete=${assertions.flowComplete}`)
      .toBe(assertions.flowComplete);
  }

  if (assertions.shouldEndCall !== undefined) {
    expect(state.shouldEndCall, `${prefix}: expected shouldEndCall=${assertions.shouldEndCall}`)
      .toBe(assertions.shouldEndCall);
  }

  if (assertions.needsEscalation !== undefined) {
    expect(state.needsEscalation, `${prefix}: expected needsEscalation=${assertions.needsEscalation}`)
      .toBe(assertions.needsEscalation);
  }

  if (assertions.escalationReason) {
    expect(state.escalationReason, `${prefix}: expected escalationReason to contain '${assertions.escalationReason}'`)
      .toContain(assertions.escalationReason);
  }

  if (assertions.endCallReason) {
    expect(state.endCallReason, `${prefix}: expected endCallReason='${assertions.endCallReason}' but got '${state.endCallReason}'`)
      .toBe(assertions.endCallReason);
  }

  if (assertions.turnCount !== undefined) {
    expect(state.turnCount, `${prefix}: expected turnCount=${assertions.turnCount}`)
      .toBe(assertions.turnCount);
  }

  if (assertions.validationError) {
    expect(state.validationErrors[assertions.validationError],
      `${prefix}: expected validation error on '${assertions.validationError}'`
    ).toBeDefined();
  }

  if (assertions.noValidationErrors) {
    const errorKeys = Object.keys(state.validationErrors);
    expect(errorKeys.length,
      `${prefix}: expected no validation errors but found: ${errorKeys.join(', ')}`
    ).toBe(0);
  }

  // Prompt assertions
  if (assertions.promptContains || assertions.promptNotContains) {
    const prompt = engine.buildCurrentPrompt().instructions;

    if (assertions.promptContains) {
      const needles = Array.isArray(assertions.promptContains)
        ? assertions.promptContains : [assertions.promptContains];
      for (const needle of needles) {
        expect(prompt, `${prefix}: prompt should contain '${needle}'`).toContain(needle);
      }
    }

    if (assertions.promptNotContains) {
      const needles = Array.isArray(assertions.promptNotContains)
        ? assertions.promptNotContains : [assertions.promptNotContains];
      for (const needle of needles) {
        expect(prompt, `${prefix}: prompt should NOT contain '${needle}'`).not.toContain(needle);
      }
    }
  }

  // Pending action assertions
  if (assertions.hasPendingAction !== undefined) {
    const pendingAction = engine.getPendingAction();
    if (assertions.hasPendingAction) {
      expect(pendingAction, `${prefix}: expected a pending action`).not.toBeNull();
    } else {
      expect(pendingAction, `${prefix}: expected no pending action`).toBeNull();
    }
  }

  if (assertions.pendingActionType) {
    const pendingAction = engine.getPendingAction();
    expect(pendingAction?.type, `${prefix}: expected pending action type '${assertions.pendingActionType}'`)
      .toBe(assertions.pendingActionType);
  }

  // Custom assertion
  if (assertions.custom) {
    assertions.custom(engine, state, 0);
  }
}

// ============================================
// Scenario Runner
// ============================================

/**
 * Run a complete scenario against a fresh OrchestrationEngine.
 * Throws on first assertion failure with descriptive error.
 */
export function runScenario(scenario: Scenario): void {
  const engine = new OrchestrationEngine(`scenario-${scenario.name.replace(/\s+/g, '-').toLowerCase()}`);

  for (let i = 0; i < scenario.steps.length; i++) {
    const { turn, expect: assertions } = scenario.steps[i];
    const turnLabel = turn.label || `Step ${i + 1} (${turn.type})`;

    executeTurn(engine, turn);
    assertState(engine, assertions, scenario.name, turnLabel);
  }
}
