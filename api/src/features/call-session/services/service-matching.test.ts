/**
 * Service Matching Tests
 *
 * Phase 5B: Multi-trade validation — matches customer text to trades/services.
 * Phase 5C: Multi-trade org scenarios — end-to-end matching flows.
 */

import { describe, it, expect } from 'vitest';
import { ServiceMatchingService } from './service-matching.service.js';
import { createEmptyTradeContext, TradeContext } from './trade-context.service.js';
import type { TradeRow, OrganizationServiceRow } from '../../trades/types.js';

// ============================================
// Helpers
// ============================================

const ELECTRICAL_TRADE: TradeRow = {
  id: 1, name: 'Electrical', slug: 'electrical', icon: 'zap',
  description: 'Electrical services', status: 'active', display_order: 1,
  safety_rules: '["If there is fire or sparking, call 911"]',
  emergency_keywords: '["fire","sparking","smoke","shock"]',
  created_at: '',
};

const PLUMBING_TRADE: TradeRow = {
  id: 2, name: 'Plumbing', slug: 'plumbing', icon: 'droplet',
  description: 'Plumbing services', status: 'active', display_order: 2,
  safety_rules: '["If there is a gas leak, evacuate and call 911"]',
  emergency_keywords: '["gas leak","flooding","burst pipe","sewage"]',
  created_at: '',
};

const HVAC_TRADE: TradeRow = {
  id: 3, name: 'HVAC', slug: 'hvac', icon: 'thermometer',
  description: 'Heating and cooling', status: 'active', display_order: 3,
  safety_rules: null, emergency_keywords: '["carbon monoxide","gas smell"]',
  created_at: '',
};

function createElectricalServices(): OrganizationServiceRow[] {
  return [
    { id: 101, organization_id: 1, trade_id: 1, service_catalog_id: null, name: 'Outlet Repair', description: null, price_type: 'fixed', base_price_cents: 15000, duration_minutes: 60, match_keywords: '["outlet repair","broken outlet","outlet not working","dead outlet"]', status: 'active', created_at: '', updated_at: '' },
    { id: 102, organization_id: 1, trade_id: 1, service_catalog_id: null, name: 'Panel Upgrade', description: null, price_type: 'estimate', base_price_cents: null, duration_minutes: 240, match_keywords: '["panel upgrade","breaker panel","electrical panel","fuse box"]', status: 'active', created_at: '', updated_at: '' },
  ];
}

function createPlumbingServices(): OrganizationServiceRow[] {
  return [
    { id: 201, organization_id: 1, trade_id: 2, service_catalog_id: null, name: 'Drain Cleaning', description: null, price_type: 'fixed', base_price_cents: 12000, duration_minutes: 60, match_keywords: '["clogged drain","drain cleaning","slow drain","blocked drain"]', status: 'active', created_at: '', updated_at: '' },
    { id: 202, organization_id: 1, trade_id: 2, service_catalog_id: null, name: 'Pipe Repair', description: null, price_type: 'fixed', base_price_cents: 20000, duration_minutes: 120, match_keywords: '["leaking pipe","pipe repair","broken pipe","pipe leak"]', status: 'active', created_at: '', updated_at: '' },
  ];
}

function createHvacServices(): OrganizationServiceRow[] {
  return [
    { id: 301, organization_id: 1, trade_id: 3, service_catalog_id: null, name: 'AC Repair', description: null, price_type: 'fixed', base_price_cents: 18000, duration_minutes: 90, match_keywords: '["ac not cooling","ac repair","air conditioner","ac broken"]', status: 'active', created_at: '', updated_at: '' },
  ];
}

function createMultiTradeContext(): TradeContext {
  return {
    ...createEmptyTradeContext(),
    organizationId: 1,
    availableTrades: [ELECTRICAL_TRADE, PLUMBING_TRADE, HVAC_TRADE],
    isSingleTrade: false,
    services: [...createElectricalServices(), ...createPlumbingServices(), ...createHvacServices()],
    serviceKeywords: [],
  };
}

function createSingleTradeContext(): TradeContext {
  return {
    ...createEmptyTradeContext(),
    organizationId: 1,
    availableTrades: [ELECTRICAL_TRADE],
    isSingleTrade: true,
    resolvedTradeId: 1,
    resolvedTrade: ELECTRICAL_TRADE,
    services: createElectricalServices(),
    serviceKeywords: [],
  };
}

// ============================================
// Tests
// ============================================

const matcher = new ServiceMatchingService();

describe('ServiceMatchingService', () => {

  // ============================================
  // Strategy 1: Exact keyword match
  // ============================================

  describe('Exact keyword match (Strategy 1)', () => {
    it('should match "clogged drain" to Plumbing Drain Cleaning', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('I have a clogged drain in my kitchen', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(2);
      expect(result!.tradeName).toBe('Plumbing');
      expect(result!.organizationServiceId).toBe(201);
      expect(result!.serviceName).toBe('Drain Cleaning');
      expect(result!.confidence).toBe('exact');
    });

    it('should match "outlet repair" to Electrical', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('I need an outlet repair', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(1);
      expect(result!.tradeName).toBe('Electrical');
      expect(result!.organizationServiceId).toBe(101);
      expect(result!.confidence).toBe('exact');
    });

    it('should match "ac not cooling" to HVAC', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('my ac not cooling the house', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(3);
      expect(result!.tradeName).toBe('HVAC');
      expect(result!.organizationServiceId).toBe(301);
      expect(result!.confidence).toBe('exact');
    });

    it('should match "leaking pipe" to Plumbing Pipe Repair', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('there is a leaking pipe under the sink', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(2);
      expect(result!.serviceName).toBe('Pipe Repair');
      expect(result!.confidence).toBe('exact');
    });

    it('should match "panel upgrade" to Electrical Panel Upgrade', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('I want a panel upgrade', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(1);
      expect(result!.serviceName).toBe('Panel Upgrade');
      expect(result!.confidence).toBe('exact');
    });
  });

  // ============================================
  // Strategy 2: Trade-level match
  // ============================================

  describe('Trade-level match (Strategy 2)', () => {
    it('should match "plumbing" to Plumbing trade', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('I need plumbing help', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(2);
      expect(result!.tradeName).toBe('Plumbing');
      expect(result!.confidence).toBe('partial');
      expect(result!.organizationServiceId).toBeUndefined();
    });

    it('should match "electrical" to Electrical trade', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('I have an electrical problem', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(1);
      expect(result!.tradeName).toBe('Electrical');
      expect(result!.confidence).toBe('partial');
    });

    it('should match "hvac" to HVAC trade', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('need hvac service', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(3);
      expect(result!.confidence).toBe('partial');
    });
  });

  // ============================================
  // Strategy 3: Single-trade inference
  // ============================================

  describe('Single-trade inference (Strategy 3)', () => {
    it('should infer single trade when org has only one', () => {
      const ctx = createSingleTradeContext();
      const result = matcher.matchFromText('I need some help with my house', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(1);
      expect(result!.tradeName).toBe('Electrical');
      expect(result!.confidence).toBe('inferred');
    });
  });

  // ============================================
  // Strategy 4: No match
  // ============================================

  describe('No match (Strategy 4)', () => {
    it('should return null for unrecognized text in multi-trade context', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('I need help', ctx);
      expect(result).toBeNull();
    });

    it('should return null for empty text', () => {
      const ctx = createMultiTradeContext();
      expect(matcher.matchFromText('', ctx)).toBeNull();
    });

    it('should return null for empty trade context', () => {
      const ctx = createEmptyTradeContext();
      const result = matcher.matchFromText('I need an electrician', ctx);
      expect(result).toBeNull();
    });
  });

  // ============================================
  // 5C: Multi-Trade Org Scenarios
  // ============================================

  describe('Multi-trade org scenarios', () => {
    it('Scenario: "leaking pipe" → auto-resolves to Plumbing', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('leaking pipe under my kitchen sink', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(2);
      expect(result!.tradeName).toBe('Plumbing');
      expect(result!.serviceName).toBe('Pipe Repair');
    });

    it('Scenario: "AC not cooling" → auto-resolves to HVAC', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('my ac not cooling at all', ctx);
      expect(result).not.toBeNull();
      expect(result!.tradeId).toBe(3);
      expect(result!.tradeName).toBe('HVAC');
    });

    it('Scenario: generic "I need help" → no match (triggers trade_selection)', () => {
      const ctx = createMultiTradeContext();
      const result = matcher.matchFromText('I need help with my house', ctx);
      expect(result).toBeNull();
    });

    it('Scenario: single-trade entity → always infers trade', () => {
      const ctx = createSingleTradeContext();
      const result = matcher.matchFromText('something is broken', ctx);
      expect(result).not.toBeNull();
      expect(result!.confidence).toBe('inferred');
      expect(result!.tradeId).toBe(1);
    });
  });

  // ============================================
  // Case insensitivity
  // ============================================

  describe('Case insensitivity', () => {
    it('should match regardless of casing', () => {
      const ctx = createMultiTradeContext();
      expect(matcher.matchFromText('OUTLET REPAIR', ctx)?.tradeId).toBe(1);
      expect(matcher.matchFromText('Clogged Drain', ctx)?.tradeId).toBe(2);
      expect(matcher.matchFromText('AC Not Cooling', ctx)?.tradeId).toBe(3);
    });
  });
});
