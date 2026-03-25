/**
 * FlowResolver Tests
 *
 * Phase 5A: Backward compatibility — FlowResolver produces identical flows
 * to the hardcoded constants when no DB data is provided.
 *
 * Phase 5B: Data-driven flows — FlowResolver uses DB-loaded TradeFlowStepRow
 * data when provided, and injects trade_selection when needed.
 */

import { describe, it, expect } from 'vitest';
import {
  FlowResolver,
  BOOK_JOB_FLOW,
  STEP_DEFINITIONS,
  getFlowForIntent,
  getStepDefinition,
  getNextStepInFlow,
} from './flow-definitions.js';
import type { TradeFlowStepRow } from '../../trades/types.js';
import type { TradeContext } from '../services/trade-context.service.js';
import { createEmptyTradeContext } from '../services/trade-context.service.js';

// ============================================
// Helper: build a minimal TradeContext
// ============================================

function createTestTradeContext(overrides: Partial<TradeContext> = {}): TradeContext {
  return {
    ...createEmptyTradeContext(),
    ...overrides,
  };
}

// Helper: create a properly typed TradeFlowStepRow
function makeFlowStep(
  id: number,
  tradeId: number | null,
  intent: string,
  stepKey: string,
  stepOrder: number,
  overrides: Partial<TradeFlowStepRow> = {}
): TradeFlowStepRow {
  return {
    id,
    trade_id: tradeId,
    intent,
    step_key: stepKey,
    step_order: stepOrder,
    is_required: 1,
    max_retries: 3,
    validator: null,
    collects: null,
    requires_action: 0,
    action_type: null,
    continuation_type: 'brief',
    grace_ms: null,
    ...overrides,
  };
}

// ============================================
// 5A: Backward Compatibility
// ============================================

describe('FlowResolver — Backward Compatibility', () => {
  describe('Default mode (no DB data)', () => {
    const resolver = new FlowResolver();

    it('should return the same BOOK_JOB flow as the hardcoded constant', () => {
      const flow = resolver.getFlowForIntent('BOOK_JOB');
      expect(flow).toEqual(BOOK_JOB_FLOW);
    });

    it('should return clarify_intent flow for UNKNOWN intent', () => {
      const flow = resolver.getFlowForIntent('UNKNOWN');
      expect(flow).toEqual(['clarify_intent']);
    });

    it('should return the same step definitions as the hardcoded record', () => {
      for (const step of BOOK_JOB_FLOW) {
        const fromResolver = resolver.getStepDefinition(step);
        const fromHardcoded = STEP_DEFINITIONS[step];
        expect(fromResolver.id).toBe(fromHardcoded.id);
        expect(fromResolver.questionTemplate).toBe(fromHardcoded.questionTemplate);
        expect(fromResolver.requiresAction).toBe(fromHardcoded.requiresAction);
      }
    });

    it('should produce identical next-step navigation', () => {
      for (let i = 0; i < BOOK_JOB_FLOW.length - 1; i++) {
        const current = BOOK_JOB_FLOW[i];
        const expectedNext = BOOK_JOB_FLOW[i + 1];
        expect(resolver.getNextStepInFlow('BOOK_JOB', current)).toBe(expectedNext);
      }
    });

    it('should return null for the last step\'s next', () => {
      const lastStep = BOOK_JOB_FLOW[BOOK_JOB_FLOW.length - 1];
      expect(resolver.getNextStepInFlow('BOOK_JOB', lastStep)).toBeNull();
    });

    it('should match the free function getFlowForIntent()', () => {
      expect(resolver.getFlowForIntent('BOOK_JOB')).toEqual(getFlowForIntent('BOOK_JOB'));
    });

    it('should match the free function getStepDefinition()', () => {
      const step = 'service_type';
      const fromResolver = resolver.getStepDefinition(step);
      const fromFree = getStepDefinition(step);
      expect(fromResolver.id).toBe(fromFree.id);
      expect(fromResolver.questionTemplate).toBe(fromFree.questionTemplate);
    });

    it('should match the free function getNextStepInFlow()', () => {
      const step = 'service_type';
      expect(resolver.getNextStepInFlow('BOOK_JOB', step)).toBe(
        getNextStepInFlow('BOOK_JOB', step)
      );
    });
  });

  describe('Null TradeContext (no trade loaded)', () => {
    const resolver = new FlowResolver(null, null);

    it('should fall back to hardcoded flows', () => {
      expect(resolver.getFlowForIntent('BOOK_JOB')).toEqual(BOOK_JOB_FLOW);
    });
  });

  describe('Empty flowSteps array (DB loaded but empty)', () => {
    const resolver = new FlowResolver([], null);

    it('should fall back to hardcoded flows', () => {
      expect(resolver.getFlowForIntent('BOOK_JOB')).toEqual(BOOK_JOB_FLOW);
    });
  });
});

// ============================================
// 5B: Data-Driven Flows (DB-loaded)
// ============================================

describe('FlowResolver — Data-Driven (DB-loaded)', () => {
  const dbFlowSteps: TradeFlowStepRow[] = [
    makeFlowStep(1, 2, 'BOOK_JOB', 'service_type', 1, { collects: 'service_type' }),
    makeFlowStep(2, 2, 'BOOK_JOB', 'problem_description', 2, { collects: 'problem_description' }),
    makeFlowStep(3, 2, 'BOOK_JOB', 'full_name', 3, { collects: 'first_name' }),
    makeFlowStep(4, 2, 'BOOK_JOB', 'phone', 4, { collects: 'phone', validator: 'phone' }),
    makeFlowStep(5, 2, 'BOOK_JOB', 'service_address', 5, { collects: 'service_address', validator: 'address' }),
    makeFlowStep(6, 2, 'BOOK_JOB', 'preferred_time', 6, { collects: 'preferred_time' }),
    makeFlowStep(7, 2, 'BOOK_JOB', 'slot_selection', 7, { collects: 'selected_slot', validator: 'slot' }),
    makeFlowStep(8, 2, 'BOOK_JOB', 'final_confirmation', 8, { validator: 'confirmation' }),
    makeFlowStep(9, 2, 'BOOK_JOB', 'create_job', 9, { requires_action: 1, action_type: 'create_job' }),
    makeFlowStep(10, 2, 'BOOK_JOB', 'offer_additional_help', 10, { collects: 'needs_more_help' }),
    makeFlowStep(11, 2, 'BOOK_JOB', 'end_call', 11),
  ];

  it('should build flow from DB steps in order', () => {
    const resolver = new FlowResolver(dbFlowSteps);
    const flow = resolver.getFlowForIntent('BOOK_JOB');
    expect(flow).toEqual([
      'service_type', 'problem_description', 'full_name', 'phone',
      'service_address', 'preferred_time', 'slot_selection',
      'final_confirmation', 'create_job', 'offer_additional_help', 'end_call'
    ]);
  });

  it('should navigate between DB-loaded steps correctly', () => {
    const resolver = new FlowResolver(dbFlowSteps);
    expect(resolver.getNextStepInFlow('BOOK_JOB', 'service_type')).toBe('problem_description');
    expect(resolver.getNextStepInFlow('BOOK_JOB', 'phone')).toBe('service_address');
    expect(resolver.getNextStepInFlow('BOOK_JOB', 'end_call')).toBeNull();
  });

  it('should support getPreviousStepInFlow()', () => {
    const resolver = new FlowResolver(dbFlowSteps);
    expect(resolver.getPreviousStepInFlow('BOOK_JOB', 'problem_description')).toBe('service_type');
    expect(resolver.getPreviousStepInFlow('BOOK_JOB', 'service_type')).toBeNull();
  });

  it('should identify data collection steps (no action steps)', () => {
    const resolver = new FlowResolver(dbFlowSteps);
    const dataSteps = resolver.getDataCollectionSteps('BOOK_JOB');
    expect(dataSteps).not.toContain('create_job');
    expect(dataSteps).not.toContain('end_call');
    expect(dataSteps).toContain('service_type');
    expect(dataSteps).toContain('phone');
  });

  it('should NOT identify create_job as final action step (end_call is last)', () => {
    const resolver = new FlowResolver(dbFlowSteps);
    // create_job has requiresAction=true but is NOT the last step (end_call is)
    expect(resolver.isFinalActionStep('BOOK_JOB', 'create_job')).toBe(false);
    expect(resolver.isFinalActionStep('BOOK_JOB', 'service_type')).toBe(false);
    // end_call is last but doesn't have requiresAction, so also false
    expect(resolver.isFinalActionStep('BOOK_JOB', 'end_call')).toBe(false);
  });
});

// ============================================
// 5B: Multi-Trade Flow (trade_selection injection)
// ============================================

describe('FlowResolver — Multi-Trade (trade_selection)', () => {
  it('should NOT inject trade_selection for single-trade org', () => {
    const ctx = createTestTradeContext({
      isSingleTrade: true,
      resolvedTradeId: 1,
      resolvedTrade: { id: 1, name: 'Electrical', slug: 'electrical', icon: 'zap', description: null, status: 'active', display_order: 1, safety_rules: null, emergency_keywords: null, created_at: '' },
    });
    const resolver = new FlowResolver(null, ctx);
    const flow = resolver.getFlowForIntent('BOOK_JOB');
    expect(flow[0]).not.toBe('trade_selection');
    expect(flow).toEqual(BOOK_JOB_FLOW);
  });

  it('should inject trade_selection for multi-trade org with unresolved trade', () => {
    const ctx = createTestTradeContext({
      isSingleTrade: false,
      resolvedTradeId: null,
      resolvedTrade: null,
      availableTrades: [
        { id: 1, name: 'Electrical', slug: 'electrical', icon: 'zap', description: null, status: 'active', display_order: 1, safety_rules: null, emergency_keywords: null, created_at: '' },
        { id: 2, name: 'Plumbing', slug: 'plumbing', icon: 'droplet', description: null, status: 'active', display_order: 2, safety_rules: null, emergency_keywords: null, created_at: '' },
      ],
    });
    const resolver = new FlowResolver(null, ctx);
    const flow = resolver.getFlowForIntent('BOOK_JOB');
    expect(flow[0]).toBe('trade_selection');
    // Rest should be the normal flow
    expect(flow.slice(1)).toEqual(BOOK_JOB_FLOW);
  });

  it('should NOT inject trade_selection when multi-trade org has already resolved', () => {
    const ctx = createTestTradeContext({
      isSingleTrade: false,
      resolvedTradeId: 1,
      resolvedTrade: { id: 1, name: 'Electrical', slug: 'electrical', icon: 'zap', description: null, status: 'active', display_order: 1, safety_rules: null, emergency_keywords: null, created_at: '' },
      availableTrades: [
        { id: 1, name: 'Electrical', slug: 'electrical', icon: 'zap', description: null, status: 'active', display_order: 1, safety_rules: null, emergency_keywords: null, created_at: '' },
        { id: 2, name: 'Plumbing', slug: 'plumbing', icon: 'droplet', description: null, status: 'active', display_order: 2, safety_rules: null, emergency_keywords: null, created_at: '' },
      ],
    });
    const resolver = new FlowResolver(null, ctx);
    const flow = resolver.getFlowForIntent('BOOK_JOB');
    expect(flow[0]).not.toBe('trade_selection');
  });

  it('should have a valid trade_selection step definition', () => {
    const resolver = new FlowResolver();
    const def = resolver.getStepDefinition('trade_selection');
    expect(def.id).toBe('trade_selection');
    expect(def.collects).toBe('selected_trade');
  });
});
