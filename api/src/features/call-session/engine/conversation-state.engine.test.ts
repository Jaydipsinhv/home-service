/**
 * Conversation State Engine Tests
 *
 * Verifies the rule-based state tracking works correctly for:
 * - Emotion detection (neutral, anxious, distressed)
 * - Confusion level tracking (0-2) via events
 * - Urgency detection
 * - Repetition counting
 * - Signal extraction
 * - Event-driven state updates (emitEvent)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  ConversationStateEngine,
  ConversationState,
  TranscriptSignals,
  ConversationEvent
} from './conversation-state.engine.js';
import {
  ResponsePolicyEngine,
  PolicyContext,
  PolicyDecision
} from './response-policy.engine.js';

describe('ConversationStateEngine', () => {
  let engine: ConversationStateEngine;

  beforeEach(() => {
    engine = new ConversationStateEngine('test-session');
  });

  describe('Signal Extraction', () => {
    it('should detect emotional phrases - anxious', () => {
      const signals = engine.extractSignals("I'm really worried about this electrical issue, I'm so nervous");

      expect(signals.emotionalPhrases).toContain('worried');
      expect(signals.emotionalPhrases).toContain('nervous');
    });

    it('should detect emotional phrases - distressed', () => {
      const signals = engine.extractSignals("This is terrible, I can't take it anymore, please help");

      expect(signals.emotionalPhrases).toContain('terrible');
      expect(signals.emotionalPhrases).toContain("can't take");
      expect(signals.emotionalPhrases).toContain('please help');
    });

    it('should detect frustration phrases', () => {
      const signals = engine.extractSignals("I already told you my name, why do I have to repeat it again?");

      expect(signals.frustrationPhrases).toContain('already told you');
      expect(signals.frustrationPhrases).toContain('again');
      expect(signals.frustrationPhrases).toContain('repeat');
    });

    it('should detect high urgency indicators', () => {
      const signals = engine.extractSignals("This is an emergency, call 911, there's a fire and I can't breathe");

      expect(signals.urgencyIndicators).toContain('emergency');
      expect(signals.urgencyIndicators).toContain('call 911');
      expect(signals.urgencyIndicators).toContain("can't breathe");
    });

    it('should detect medium urgency indicators', () => {
      const signals = engine.extractSignals("I need someone out today, as soon as possible, it's getting worse");

      expect(signals.urgencyIndicators).toContain('today');
      expect(signals.urgencyIndicators).toContain('as soon as possible');
      expect(signals.urgencyIndicators).toContain('getting worse');
    });

    it('should count questions', () => {
      const signals = engine.extractSignals("When is the electrician available? Can someone come tomorrow? What time?");

      expect(signals.questionCount).toBe(3);
    });

    it('should count words', () => {
      const signals = engine.extractSignals("I would like to schedule a service visit please");

      expect(signals.wordCount).toBe(9);
    });

    it('should detect affirmative phrases', () => {
      const signals = engine.extractSignals("Yes, that sounds good");

      expect(signals.affirmativePhrases).toContain('yes');
      expect(signals.affirmativePhrases).toContain('sounds good');
      expect(signals.isAffirmativeResponse).toBe(true);
    });
  });

  describe('Emotion State Updates', () => {
    it('should start neutral', () => {
      const state = engine.getState();

      expect(state.emotion).toBe('neutral');
    });

    it('should detect anxious state', () => {
      engine.processUserTurn("I'm really worried about this electrical issue, I'm nervous about the repair");
      const state = engine.getState();

      expect(state.emotion).toBe('anxious');
    });

    it('should detect distressed state with gradual escalation', () => {
      // Emotions escalate gradually (neutral → anxious → distressed)
      // First distressed signal escalates to anxious
      engine.processUserTurn("The pain is unbearable, please help me, I'm desperate");
      expect(engine.getState().emotion).toBe('anxious');

      // Second distressed signal escalates to distressed
      engine.processUserTurn("I can't take it anymore, please help");
      expect(engine.getState().emotion).toBe('distressed');
    });

    it('should escalate from anxious to distressed', () => {
      engine.processUserTurn("I'm worried about this issue");
      expect(engine.getState().emotion).toBe('anxious');

      engine.processUserTurn("The pain is getting terrible, I can't take it");
      expect(engine.getState().emotion).toBe('distressed');
    });

    it('should persist emotion without clear_turn events', () => {
      // Escalate to anxious
      engine.processUserTurn("I'm really worried about this");
      expect(engine.getState().emotion).toBe('anxious');

      // Calm turns WITHOUT clear_turn events — emotion persists
      engine.processUserTurn("Yes, that works");
      expect(engine.getState().emotion).toBe('anxious');

      engine.processUserTurn("Okay, sounds good");
      expect(engine.getState().emotion).toBe('anxious');

      engine.processUserTurn("Yes, next Tuesday is fine");
      expect(engine.getState().emotion).toBe('anxious');
    });

    it('should decay emotion via clear_turn events', () => {
      // Escalate to anxious
      engine.processUserTurn("I'm really worried about this");
      expect(engine.getState().emotion).toBe('anxious');

      // Explicit clear_turn event decays emotion
      engine.emitEvent({ type: 'clear_turn' });
      expect(engine.getState().emotion).toBe('neutral');
    });

    it('should decay distressed to anxious then neutral via clear_turn', () => {
      // Escalate to distressed (two turns required)
      engine.processUserTurn("The pain is unbearable, please help");
      expect(engine.getState().emotion).toBe('anxious');

      engine.processUserTurn("I can't take it anymore");
      expect(engine.getState().emotion).toBe('distressed');

      // First clear_turn: distressed → anxious
      engine.emitEvent({ type: 'clear_turn' });
      expect(engine.getState().emotion).toBe('anxious');

      // Second clear_turn: anxious → neutral
      engine.emitEvent({ type: 'clear_turn' });
      expect(engine.getState().emotion).toBe('neutral');
    });
  });

  describe('Confusion Level Updates', () => {
    it('should start at confusion level 0', () => {
      const state = engine.getState();

      expect(state.confusionLevel).toBe(0);
    });

    it('should factor in multiple questions as confusion', () => {
      engine.processUserTurn("What? When? How do I do that? I'm not sure what you mean?");
      const state = engine.getState();

      expect(state.confusionLevel).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Event-Driven State Updates', () => {
    it('should bump confusion on validation_failure', () => {
      expect(engine.getState().confusionLevel).toBe(0);

      engine.emitEvent({ type: 'validation_failure' });
      expect(engine.getState().confusionLevel).toBe(1);
    });

    it('should bump confusion on repeated_clarification', () => {
      expect(engine.getState().confusionLevel).toBe(0);

      engine.emitEvent({ type: 'repeated_clarification' });
      expect(engine.getState().confusionLevel).toBe(1);
    });

    it('should set emotion to anxious on repeated_clarification when neutral', () => {
      expect(engine.getState().emotion).toBe('neutral');

      engine.emitEvent({ type: 'repeated_clarification' });
      expect(engine.getState().emotion).toBe('anxious');
    });

    it('should not downgrade emotion on repeated_clarification when already elevated', () => {
      // Escalate to distressed
      engine.processUserTurn("The pain is terrible, please help");
      engine.processUserTurn("I can't take it anymore");
      expect(engine.getState().emotion).toBe('distressed');

      // repeated_clarification should not change distressed → anxious
      engine.emitEvent({ type: 'repeated_clarification' });
      expect(engine.getState().emotion).toBe('distressed');
    });

    it('should bump confusion on user_correction', () => {
      expect(engine.getState().confusionLevel).toBe(0);

      engine.emitEvent({ type: 'user_correction' });
      expect(engine.getState().confusionLevel).toBe(1);
    });

    it('should cap confusion at level 2', () => {
      engine.emitEvent({ type: 'validation_failure' });
      engine.emitEvent({ type: 'validation_failure' });
      expect(engine.getState().confusionLevel).toBe(2);

      // Third event should not exceed 2
      engine.emitEvent({ type: 'validation_failure' });
      expect(engine.getState().confusionLevel).toBe(2);
    });

    it('should decay confusion on clear_turn', () => {
      engine.emitEvent({ type: 'validation_failure' });
      engine.emitEvent({ type: 'validation_failure' });
      expect(engine.getState().confusionLevel).toBe(2);

      engine.emitEvent({ type: 'clear_turn' });
      expect(engine.getState().confusionLevel).toBe(1);

      engine.emitEvent({ type: 'clear_turn' });
      expect(engine.getState().confusionLevel).toBe(0);

      // Should not go below 0
      engine.emitEvent({ type: 'clear_turn' });
      expect(engine.getState().confusionLevel).toBe(0);
    });

    it('should decay both confusion and emotion on clear_turn', () => {
      // Set up anxious + confused
      engine.processUserTurn("I'm worried about this");
      engine.emitEvent({ type: 'validation_failure' });
      expect(engine.getState().emotion).toBe('anxious');
      expect(engine.getState().confusionLevel).toBe(1);

      // clear_turn decays both
      engine.emitEvent({ type: 'clear_turn' });
      expect(engine.getState().emotion).toBe('neutral');
      expect(engine.getState().confusionLevel).toBe(0);
    });
  });

  describe('Urgency Detection', () => {
    it('should start with low urgency', () => {
      const state = engine.getState();

      expect(state.urgency).toBe('low');
    });

    it('should detect medium urgency', () => {
      engine.processUserTurn("I need someone out today, as soon as possible");
      const state = engine.getState();

      expect(state.urgency).toBe('medium');
    });

    it('should detect high urgency for emergencies', () => {
      engine.processUserTurn("This is an emergency, call 911, there's a fire and I can't breathe");
      const state = engine.getState();

      expect(state.urgency).toBe('high');
    });

    it('should escalate urgency when distressed', () => {
      // First turn: escalates to anxious (gradual escalation)
      engine.processUserTurn("The pain is unbearable, I'm desperate for help");
      expect(engine.getState().emotion).toBe('anxious');

      // Second turn: escalates to distressed, which triggers medium urgency
      engine.processUserTurn("I can't take it anymore, please help me");
      const state = engine.getState();

      expect(state.urgency).toBe('medium');
      expect(state.emotion).toBe('distressed');
    });
  });

  describe('Repetition Counting', () => {
    it('should detect repeated content', () => {
      engine.processUserTurn("I need an electrician for next Tuesday");
      engine.processUserTurn("I said I need an electrician for Tuesday");
      engine.processUserTurn("An electrician for Tuesday please");

      const state = engine.getState();

      expect(state.repetitionCount).toBeGreaterThanOrEqual(1);
    });

    it('should set frustration on frustration phrases', () => {
      engine.processUserTurn("My name is John Smith");
      engine.processUserTurn("I already told you my name is John Smith, why can't you understand?");

      const state = engine.getState();

      // Should detect frustration from "already told you" and "why can't"
      expect(state.frustrationDetected).toBe(true);
    });
  });

  describe('Human Escalation Detection', () => {
    it('should recommend escalation for high urgency', () => {
      engine.processUserTurn("There's a fire, please call 911");

      expect(engine.needsHumanEscalation()).toBe(true);
    });

    it('should recommend escalation for repeated frustration', () => {
      // Need repetitionCount >= 2 AND frustrationDetected
      // Use nearly identical phrases to ensure repetition detection triggers
      engine.processUserTurn("Schedule electrician Tuesday morning please");
      engine.processUserTurn("Schedule electrician Tuesday morning please");  // Exact repeat
      engine.processUserTurn("Schedule electrician Tuesday morning please, why can't you understand?");
      engine.processUserTurn("Schedule electrician Tuesday morning, I already told you this");

      const state = engine.getState();
      // With frustration phrases and repeated content, should trigger escalation
      expect(state.frustrationDetected).toBe(true);
      expect(state.repetitionCount).toBeGreaterThanOrEqual(2);
      expect(engine.needsHumanEscalation()).toBe(true);
    });

    it('should recommend escalation for distressed + confused', () => {
      // Escalate emotion to distressed
      engine.processUserTurn("The pain is terrible, please help");
      engine.processUserTurn("I can't take it anymore");
      expect(engine.getState().emotion).toBe('distressed');

      // Bump confusion to level 2 via events
      engine.emitEvent({ type: 'validation_failure' });
      engine.emitEvent({ type: 'validation_failure' });
      expect(engine.getState().confusionLevel).toBe(2);

      expect(engine.needsHumanEscalation()).toBe(true);
    });
  });

  describe('Helper Methods', () => {
    it('should recommend simplified language for confused customers', () => {
      // Use event to bump confusion level
      engine.emitEvent({ type: 'validation_failure' });

      expect(engine.shouldSimplifyLanguage()).toBe(true);
    });

    it('should recommend slow pacing for anxious customers', () => {
      engine.processUserTurn("I'm really worried about this issue");

      expect(engine.shouldSlowPacing()).toBe(true);
    });

    it('should track turn count', () => {
      engine.processUserTurn("Hello");
      engine.processUserTurn("I need an electrician");
      engine.processUserTurn("Next Tuesday please");

      expect(engine.getState().turnCount).toBe(3);
    });
  });
});

describe('ResponsePolicyEngine', () => {
  let policyEngine: ResponsePolicyEngine;

  beforeEach(() => {
    policyEngine = new ResponsePolicyEngine('test-session');
  });

  describe('Policy Selection', () => {
    it('should select CALM_ACKNOWLEDGE for neutral state', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: 'book_job',
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.policy).toBe('CALM_ACKNOWLEDGE');
      expect(decision.simplifyLanguage).toBe(false);
    });

    it('should select REASSURE_THEN_ASK for anxious state', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'anxious',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: 'book_job',
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.policy).toBe('REASSURE_THEN_ASK');
      expect(decision.addPauses).toBe(true);
    });

    it('should select REASSURE_THEN_ASK for distressed state', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'distressed',
          confusionLevel: 0,
          urgency: 'medium',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'unknown',
        phase: 'greeting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.policy).toBe('REASSURE_THEN_ASK');
      expect(decision.simplifyLanguage).toBe(true);
    });

    it('should select SIMPLE_CLARIFY for high confusion', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 2,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 1,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 3
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.policy).toBe('SIMPLE_CLARIFY');
      expect(decision.simplifyLanguage).toBe(true);
    });

    it('should select CONFIRM_SLOWLY for repetition', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 1,
          lastIntent: 'provide_info',
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 2
        },
        intent: 'provide_info',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.policy).toBe('CONFIRM_SLOWLY');
    });

    it('should select ESCALATE_TO_HUMAN for high urgency', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'distressed',
          confusionLevel: 0,
          urgency: 'high',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'emergency',
        phase: 'greeting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.policy).toBe('ESCALATE_TO_HUMAN');
      expect(decision.safety.offerHumanEscalation).toBe(true);
    });

    it('should NOT escalate when not allowed', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'distressed',
          confusionLevel: 0,
          urgency: 'high',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'emergency',
        phase: 'greeting',
        isErrorRecovery: false,
        humanEscalationAllowed: false // Disabled
      };

      const decision = policyEngine.selectPolicy(context);

      // Should fall back to REASSURE since distressed
      expect(decision.policy).toBe('REASSURE_THEN_ASK');
    });
  });

  describe('Response Timing', () => {
    it('should have normal delay for neutral state', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      // Normal timing is 400-600ms
      expect(decision.responseDelayMs).toBeGreaterThanOrEqual(400);
      expect(decision.responseDelayMs).toBeLessThanOrEqual(600);
    });

    it('should have longer delay for anxious state', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'anxious',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.responseDelayMs).toBeGreaterThanOrEqual(600);
      expect(decision.responseDelayMs).toBeLessThanOrEqual(800);
    });

    it('should have longest delay for distressed state', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'distressed',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'unknown',
        phase: 'greeting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.responseDelayMs).toBeGreaterThanOrEqual(800);
      expect(decision.responseDelayMs).toBeLessThanOrEqual(1000);
    });
  });

  describe('Template Selection', () => {
    it('should provide template prefix', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.templatePrefix).not.toBeNull();
      expect(decision.templatePrefix?.category).toBe('acknowledge');
    });

    it('should rotate templates to avoid repetition', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      // Get multiple decisions
      const templates = new Set<string>();
      for (let i = 0; i < 5; i++) {
        const decision = policyEngine.selectPolicy(context);
        if (decision.templatePrefix) {
          templates.add(decision.templatePrefix.id);
        }
      }

      // Should have used multiple different templates
      expect(templates.size).toBeGreaterThan(1);
    });
  });

  describe('Safety Flags', () => {
    it('should always block electrical advice', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'book_job',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.safety.blockElectricalAdvice).toBe(true);
    });

    it('should require confirmation when confused', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'neutral',
          confusionLevel: 1,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'provide_info',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.safety.requireConfirmation).toBe(true);
    });

    it('should include LLM instructions for safety', () => {
      const context: PolicyContext = {
        state: {
          emotion: 'anxious',
          confusionLevel: 0,
          urgency: 'low',
          repetitionCount: 0,
          lastIntent: null,
          unclearTurnCount: 0,
          frustrationDetected: false,
          isAffirmativeResponse: false,
          turnCount: 1
        },
        intent: 'question',
        phase: 'collecting',
        isErrorRecovery: false,
        humanEscalationAllowed: true
      };

      const decision = policyEngine.selectPolicy(context);

      expect(decision.llmInstructions).toContain('NEVER diagnose electrical issues or estimate pricing.');
      expect(decision.llmInstructions).toContain('NEVER say "it should be fine" or similar reassurance about electrical safety.');
      expect(decision.llmInstructions.some(i => i.includes('anxious'))).toBe(true);
    });
  });

  describe('SSML Pauses', () => {
    it('should provide SSML pause markup', () => {
      const state = {
        emotion: 'neutral' as const,
        confusionLevel: 0 as const,
        urgency: 'low' as const,
        repetitionCount: 0,
        lastIntent: null,
        unclearTurnCount: 0,
        frustrationDetected: false,
        isAffirmativeResponse: false,
        turnCount: 1
      };

      const pauses = policyEngine.getSSMLPauses('CALM_ACKNOWLEDGE', state);

      expect(pauses.beforeResponse).toContain('break');
      expect(pauses.betweenSentences).toContain('break');
      expect(pauses.afterQuestion).toContain('break');
    });

    it('should have longer pauses for distressed customers', () => {
      const neutralState = {
        emotion: 'neutral' as const,
        confusionLevel: 0 as const,
        urgency: 'low' as const,
        repetitionCount: 0,
        lastIntent: null,
        unclearTurnCount: 0,
        frustrationDetected: false,
        isAffirmativeResponse: false,
        turnCount: 1
      };

      const distressedState = {
        ...neutralState,
        emotion: 'distressed' as const
      };

      const neutralPauses = policyEngine.getSSMLPauses('CALM_ACKNOWLEDGE', neutralState);
      const distressedPauses = policyEngine.getSSMLPauses('REASSURE_THEN_ASK', distressedState);

      // Extract milliseconds from SSML
      const neutralMs = parseInt(neutralPauses.beforeResponse.match(/(\d+)ms/)?.[1] || '0');
      const distressedMs = parseInt(distressedPauses.beforeResponse.match(/(\d+)ms/)?.[1] || '0');

      expect(distressedMs).toBeGreaterThan(neutralMs);
    });
  });
});
