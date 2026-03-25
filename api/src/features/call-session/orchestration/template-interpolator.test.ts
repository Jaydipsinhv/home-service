/**
 * Template Interpolator Tests
 *
 * Phase 5A: Template variable replacement for data-driven prompts.
 */

import { describe, it, expect } from 'vitest';
import { interpolateTemplate, buildTemplateVariables } from './template-interpolator.js';
import { createEmptyTradeContext } from '../services/trade-context.service.js';
import type { TradeRow } from '../../trades/types.js';

// ============================================
// interpolateTemplate()
// ============================================

describe('interpolateTemplate', () => {
  it('should replace single variable', () => {
    const result = interpolateTemplate('Hello, {{agent_name}}!', { agent_name: 'Alex' });
    expect(result).toBe('Hello, Alex!');
  });

  it('should replace multiple variables', () => {
    const result = interpolateTemplate(
      '{{agent_name}} from {{company_name}} here.',
      { agent_name: 'Alex', company_name: 'Acme Electric' }
    );
    expect(result).toBe('Alex from Acme Electric here.');
  });

  it('should leave unknown variables as-is', () => {
    const result = interpolateTemplate('Hello {{unknown_var}}!', {});
    expect(result).toBe('Hello {{unknown_var}}!');
  });

  it('should handle empty template', () => {
    expect(interpolateTemplate('', { foo: 'bar' })).toBe('');
  });

  it('should handle template with no variables', () => {
    expect(interpolateTemplate('No variables here.', { foo: 'bar' })).toBe('No variables here.');
  });

  it('should handle multiple occurrences of same variable', () => {
    const result = interpolateTemplate('{{name}} is {{name}}.', { name: 'Alex' });
    expect(result).toBe('Alex is Alex.');
  });
});

// ============================================
// buildTemplateVariables()
// ============================================

describe('buildTemplateVariables', () => {
  it('should include agent_name from TradeContext', () => {
    const ctx = { ...createEmptyTradeContext(), agentName: 'Sam' };
    const vars = buildTemplateVariables(ctx);
    expect(vars.agent_name).toBe('Sam');
  });

  it('should include company_name from TradeContext', () => {
    const ctx = { ...createEmptyTradeContext(), companyName: 'Quick Fix Plumbing' };
    const vars = buildTemplateVariables(ctx);
    expect(vars.company_name).toBe('Quick Fix Plumbing');
  });

  it('should include trade_name when resolved', () => {
    const trade: TradeRow = {
      id: 2, name: 'Plumbing', slug: 'plumbing', icon: 'droplet',
      description: null, status: 'active', display_order: 2,
      safety_rules: null, emergency_keywords: null, created_at: '',
    };
    const ctx = { ...createEmptyTradeContext(), resolvedTrade: trade };
    const vars = buildTemplateVariables(ctx);
    expect(vars.trade_name).toBe('Plumbing');
  });

  it('should default trade_name to "home services" when not resolved', () => {
    const ctx = createEmptyTradeContext();
    const vars = buildTemplateVariables(ctx);
    expect(vars.trade_name).toBe('home services');
  });

  it('should include time_greeting from runtimeData', () => {
    const ctx = createEmptyTradeContext();
    const vars = buildTemplateVariables(ctx, { timeGreeting: 'Good morning' });
    expect(vars.time_greeting).toBe('Good morning');
  });

  it('should not include time_greeting when not provided in runtimeData', () => {
    const ctx = createEmptyTradeContext();
    const vars = buildTemplateVariables(ctx);
    expect(vars.time_greeting).toBeUndefined();
  });

  it('should build available_trades_list from multiple trades', () => {
    const ctx = {
      ...createEmptyTradeContext(),
      availableTrades: [
        { id: 1, name: 'Electrical', slug: 'electrical', icon: 'zap', description: null, status: 'active', display_order: 1, safety_rules: null, emergency_keywords: null, created_at: '' },
        { id: 2, name: 'Plumbing', slug: 'plumbing', icon: 'droplet', description: null, status: 'active', display_order: 2, safety_rules: null, emergency_keywords: null, created_at: '' },
      ],
    };
    const vars = buildTemplateVariables(ctx);
    expect(vars.available_trades_list).toContain('Electrical');
    expect(vars.available_trades_list).toContain('Plumbing');
  });

  it('should work with null tradeContext', () => {
    const vars = buildTemplateVariables(null);
    expect(vars.agent_name).toBe('Alex');
    expect(vars.company_name).toBe('Home Services');
    expect(vars.trade_name).toBe('home services');
  });
});
