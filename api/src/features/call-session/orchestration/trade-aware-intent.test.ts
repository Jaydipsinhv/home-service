/**
 * Trade-Aware Intent Resolver Tests
 *
 * Phase 5A: Backward compatibility — existing intent detection unchanged.
 * Phase 5B: Trade-specific emergency keywords and dynamic intent detection.
 */

import { describe, it, expect } from 'vitest';
import {
  detectIntent,
  detectElectricalEmergency,
  getEmergencySafetyMessage,
  createDynamicIntentDetector,
  getIntentDescription,
} from './intent-resolver.js';
import { createEmptyTradeContext, TradeContext } from '../services/trade-context.service.js';
import type { TradeRow } from '../../trades/types.js';

// ============================================
// Helpers
// ============================================

function createTradeContext(overrides: Partial<TradeContext> = {}): TradeContext {
  return { ...createEmptyTradeContext(), ...overrides };
}

const PLUMBING_TRADE: TradeRow = {
  id: 2, name: 'Plumbing', slug: 'plumbing', icon: 'droplet',
  description: null, status: 'active', display_order: 2,
  safety_rules: '["If you smell gas, leave the building and call 911."]',
  emergency_keywords: '["gas leak","flooding","burst pipe","sewage backup"]',
  created_at: '',
};

// ============================================
// 5A: Backward Compatibility
// ============================================

describe('Intent Detection — Backward Compatibility', () => {
  it('should detect BOOK_JOB from "I need an electrician"', () => {
    const result = detectIntent('I need an electrician');
    expect(result.intent).toBe('BOOK_JOB');
    expect(result.confidence).toBe('high');
  });

  it('should detect BOOK_JOB from "fix my outlet"', () => {
    const result = detectIntent('Can you fix my outlet?');
    expect(result.intent).toBe('BOOK_JOB');
  });

  it('should return UNKNOWN for vague text', () => {
    const result = detectIntent('hello');
    expect(result.intent).toBe('UNKNOWN');
  });

  it('should detect emergency from "sparking" without tradeContext', () => {
    expect(detectElectricalEmergency('my outlet is sparking')).toBe(true);
  });

  it('should detect emergency from "fire" without tradeContext', () => {
    expect(detectElectricalEmergency('there is a fire in the wall')).toBe(true);
  });

  it('should NOT detect emergency from normal text without tradeContext', () => {
    expect(detectElectricalEmergency('I need a light fixture installed')).toBe(false);
  });

  it('should return default safety message without tradeContext', () => {
    const message = getEmergencySafetyMessage();
    expect(message).toContain('911');
    expect(message).toContain('fire');
  });
});

// ============================================
// 5B: Trade-Specific Emergency Detection
// ============================================

describe('Emergency Detection — Trade-Specific', () => {
  it('should detect plumbing emergency from "gas leak"', () => {
    const ctx = createTradeContext({
      emergencyKeywords: ['gas leak', 'flooding', 'burst pipe', 'sewage backup'],
    });
    expect(detectElectricalEmergency('there is a gas leak in my basement', ctx)).toBe(true);
  });

  it('should detect plumbing emergency from "burst pipe"', () => {
    const ctx = createTradeContext({
      emergencyKeywords: ['gas leak', 'flooding', 'burst pipe'],
    });
    expect(detectElectricalEmergency('a burst pipe is flooding the bathroom', ctx)).toBe(true);
  });

  it('should still detect default emergencies even with trade context', () => {
    const ctx = createTradeContext({
      emergencyKeywords: ['gas leak'],
    });
    // "fire" is in the default patterns, should always work
    expect(detectElectricalEmergency('there is a fire', ctx)).toBe(true);
  });

  it('should NOT trigger for normal plumbing text', () => {
    const ctx = createTradeContext({
      emergencyKeywords: ['gas leak', 'flooding'],
    });
    expect(detectElectricalEmergency('I have a slow drain', ctx)).toBe(false);
  });

  it('should use trade-specific safety message when available', () => {
    const ctx = createTradeContext({
      safetyRules: ['If you smell gas, leave the building and call 911.'],
    });
    const message = getEmergencySafetyMessage(ctx);
    expect(message).toContain('gas');
    expect(message).toContain('911');
  });

  it('should fall back to default safety message when no trade rules', () => {
    const ctx = createTradeContext({ safetyRules: [] });
    const message = getEmergencySafetyMessage(ctx);
    expect(message).toContain('fire');
  });
});

// ============================================
// 5B: Dynamic Intent Detector
// ============================================

describe('Dynamic Intent Detector', () => {
  it('should detect from hardcoded keywords first', () => {
    const ctx = createTradeContext({
      availableTrades: [PLUMBING_TRADE],
      serviceKeywords: ['drain cleaning', 'pipe repair'],
    });
    const detect = createDynamicIntentDetector(ctx);
    // "electrician" is hardcoded — should still work
    const result = detect('I need an electrician');
    expect(result.intent).toBe('BOOK_JOB');
  });

  it('should detect from dynamic trade keywords', () => {
    const ctx = createTradeContext({
      availableTrades: [PLUMBING_TRADE],
      serviceKeywords: ['drain cleaning', 'pipe repair'],
    });
    const detect = createDynamicIntentDetector(ctx);
    const result = detect('I need drain cleaning');
    expect(result.intent).toBe('BOOK_JOB');
    expect(result.confidence).toBe('medium');
  });

  it('should detect from trade name', () => {
    const ctx = createTradeContext({
      availableTrades: [PLUMBING_TRADE],
      serviceKeywords: [],
    });
    const detect = createDynamicIntentDetector(ctx);
    const result = detect('I need plumbing help');
    expect(result.intent).toBe('BOOK_JOB');
  });

  it('should return UNKNOWN when nothing matches', () => {
    const ctx = createTradeContext({
      availableTrades: [PLUMBING_TRADE],
      serviceKeywords: ['drain cleaning'],
    });
    const detect = createDynamicIntentDetector(ctx);
    const result = detect('hello there');
    expect(result.intent).toBe('UNKNOWN');
  });
});

// ============================================
// 5B: Intent Description with Trade Name
// ============================================

describe('Intent Description — Trade-Aware', () => {
  it('should include trade name when available', () => {
    const ctx = createTradeContext({
      resolvedTrade: PLUMBING_TRADE,
    });
    const desc = getIntentDescription('BOOK_JOB', ctx);
    expect(desc).toContain('plumbing');
  });

  it('should use "service" when no trade resolved', () => {
    const desc = getIntentDescription('BOOK_JOB');
    expect(desc).toContain('service');
  });

  it('should use "service" for null tradeContext', () => {
    const desc = getIntentDescription('BOOK_JOB', null);
    expect(desc).toContain('service');
  });
});
