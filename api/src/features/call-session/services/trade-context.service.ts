/**
 * Trade Context Service
 *
 * Loads all trade configuration for an entity at session start.
 * Becomes the single source of truth for the entire call session.
 *
 * Flow:
 *   1. loadForEntity(entityId) — loads entity, org trades, agent config
 *   2. If entity.trade_id is set or org has only one trade → auto-resolves
 *   3. resolveTrade(tradeId) — loads trade-specific data on demand
 */

import { createLogger } from '../../../utils/logger.js';
import {
  TradeRow,
  OrganizationTradeWithDetails,
  OrganizationServiceRow,
  TradeFlowStepRow,
} from '../../trades/types.js';

const FILE = 'features/call-session/services/trade-context.service.ts';
const logger = createLogger(FILE);

// ============================================================================
// TradeContext — session-scoped trade configuration
// ============================================================================

export interface TradeContext {
  organizationId: number;
  entityTradeId: number | null;         // If entity is scoped to one trade
  availableTrades: TradeRow[];          // All trades org offers
  isSingleTrade: boolean;              // Skip trade selection step

  // Resolved during conversation (set once trade determined)
  resolvedTradeId: number | null;
  resolvedTrade: TradeRow | null;
  safetyRules: string[];               // From trades.safety_rules JSON
  emergencyKeywords: string[];         // From trades.emergency_keywords JSON
  services: OrganizationServiceRow[];  // Org's services for resolved trade
  serviceKeywords: string[];           // Flattened from match_keywords
  flowSteps: TradeFlowStepRow[];       // From trade_flow_steps

  // Agent identity
  agentName: string;                   // From agents table or "Alex"
  companyName: string;                 // From organizations.name

  // Prompt templates (3-tier resolved: org override → trade → universal)
  promptTemplates: Record<string, string>;  // key → interpolated content
}

/**
 * Create an empty/default TradeContext
 */
export function createEmptyTradeContext(): TradeContext {
  return {
    organizationId: 0,
    entityTradeId: null,
    availableTrades: [],
    isSingleTrade: true,
    resolvedTradeId: null,
    resolvedTrade: null,
    safetyRules: [],
    emergencyKeywords: [],
    services: [],
    serviceKeywords: [],
    flowSteps: [],
    agentName: 'Alex',
    companyName: 'Home Services',
    promptTemplates: {},
  };
}

// ============================================================================
// TradeContextService — loads TradeContext from the database
// ============================================================================

export class TradeContextService {
  private db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  /**
   * Load full trade context for an entity.
   * If the entity or org has a single trade, auto-resolves it.
   */
  async loadForEntity(entityId: number | string): Promise<TradeContext> {
    const ctx = createEmptyTradeContext();

    try {
      // 1. Load entity + org + agent in one query
      const entityRow = await this.db.prepare(`
        SELECT e.organization_id, e.trade_id,
               o.name as org_name,
               a.name as agent_name
        FROM entities e
        JOIN organizations o ON o.id = e.organization_id
        LEFT JOIN agents a ON a.organization_id = e.organization_id AND a.status = 'active'
        WHERE e.id = ?
      `).bind(entityId).first<{
        organization_id: number;
        trade_id: number | null;
        org_name: string;
        agent_name: string | null;
      }>();

      if (!entityRow) {
        logger.warn('loadForEntity', 'Entity not found', { entityId });
        return ctx;
      }

      ctx.organizationId = entityRow.organization_id;
      ctx.entityTradeId = entityRow.trade_id;
      ctx.companyName = entityRow.org_name;
      ctx.agentName = entityRow.agent_name || 'Alex';

      // 2. Load org's active trades
      const orgTrades = await this.db.prepare(`
        SELECT ot.trade_id, t.*
        FROM organization_trades ot
        JOIN trades t ON t.id = ot.trade_id
        WHERE ot.organization_id = ? AND ot.status = 'active' AND t.status = 'active'
        ORDER BY t.display_order, t.name
      `).bind(ctx.organizationId).all<TradeRow>();

      ctx.availableTrades = orgTrades.results || [];
      ctx.isSingleTrade = ctx.availableTrades.length <= 1;

      // 3. Auto-resolve trade if entity is scoped or org has only one trade
      if (ctx.entityTradeId) {
        await this.resolveTrade(ctx, ctx.entityTradeId);
      } else if (ctx.isSingleTrade && ctx.availableTrades.length === 1) {
        await this.resolveTrade(ctx, ctx.availableTrades[0].id);
      }

      logger.info('loadForEntity', 'Trade context loaded', {
        entityId,
        organizationId: ctx.organizationId,
        companyName: ctx.companyName,
        tradeCount: ctx.availableTrades.length,
        resolvedTradeId: ctx.resolvedTradeId,
        isSingleTrade: ctx.isSingleTrade,
      });

    } catch (error) {
      logger.error('loadForEntity', error as Error, { entityId });
    }

    return ctx;
  }

  /**
   * Resolve a specific trade — load trade-specific data:
   * safety rules, emergency keywords, org services, flow steps.
   */
  async resolveTrade(ctx: TradeContext, tradeId: number): Promise<void> {
    try {
      // Load trade row
      const trade = await this.db.prepare(
        `SELECT * FROM trades WHERE id = ? AND status = 'active'`
      ).bind(tradeId).first<TradeRow>();

      if (!trade) {
        logger.warn('resolveTrade', 'Trade not found or inactive', { tradeId });
        return;
      }

      ctx.resolvedTradeId = trade.id;
      ctx.resolvedTrade = trade;

      // Parse JSON fields
      ctx.safetyRules = this.parseJsonArray(trade.safety_rules);
      ctx.emergencyKeywords = this.parseJsonArray(trade.emergency_keywords);

      // Load org's services for this trade
      const services = await this.db.prepare(`
        SELECT * FROM organization_services
        WHERE organization_id = ? AND trade_id = ? AND status = 'active'
        ORDER BY name
      `).bind(ctx.organizationId, tradeId).all<OrganizationServiceRow>();

      ctx.services = services.results || [];

      // Aggregate service keywords
      ctx.serviceKeywords = this.aggregateKeywords(ctx.services);

      // Load flow steps (trade-specific → universal fallback)
      let flowSteps = await this.db.prepare(`
        SELECT * FROM trade_flow_steps
        WHERE trade_id = ? AND intent = 'BOOK_JOB'
        ORDER BY step_order
      `).bind(tradeId).all<TradeFlowStepRow>();

      if (!flowSteps.results || flowSteps.results.length === 0) {
        // Fall back to universal steps
        flowSteps = await this.db.prepare(`
          SELECT * FROM trade_flow_steps
          WHERE trade_id IS NULL AND intent = 'BOOK_JOB'
          ORDER BY step_order
        `).bind().all<TradeFlowStepRow>();
      }

      ctx.flowSteps = flowSteps.results || [];

      // Load prompt templates with 3-tier resolution (org → trade → universal)
      await this.loadPromptTemplates(ctx, tradeId);

      logger.info('resolveTrade', 'Trade resolved', {
        tradeId,
        tradeName: trade.name,
        serviceCount: ctx.services.length,
        keywordCount: ctx.serviceKeywords.length,
        flowStepCount: ctx.flowSteps.length,
      });

    } catch (error) {
      logger.error('resolveTrade', error as Error, { tradeId });
    }
  }

  /**
   * Get all service keywords across all available trades.
   * Used for intent detection before a trade is resolved.
   */
  async getAllServiceKeywords(ctx: TradeContext): Promise<string[]> {
    if (ctx.availableTrades.length === 0) return [];

    try {
      const tradeIds = ctx.availableTrades.map(t => t.id);
      const placeholders = tradeIds.map(() => '?').join(',');

      const services = await this.db.prepare(`
        SELECT match_keywords FROM organization_services
        WHERE organization_id = ? AND trade_id IN (${placeholders}) AND status = 'active'
      `).bind(ctx.organizationId, ...tradeIds).all<{ match_keywords: string | null }>();

      const allKeywords: string[] = [];
      for (const svc of services.results || []) {
        const keywords = this.parseJsonArray(svc.match_keywords);
        allKeywords.push(...keywords);
      }

      return [...new Set(allKeywords)];
    } catch (error) {
      logger.error('getAllServiceKeywords', error as Error);
      return [];
    }
  }

  /**
   * Batch-load prompt templates with 3-tier resolution.
   * Loads universal → trade-specific → org overrides in priority order.
   * Final map has the highest-priority template for each key.
   */
  private async loadPromptTemplates(ctx: TradeContext, tradeId: number): Promise<void> {
    try {
      const templates: Record<string, string> = {};

      // Tier 3: Universal templates (lowest priority)
      const universal = await this.db.prepare(
        `SELECT template_key, content FROM prompt_templates WHERE trade_id IS NULL`
      ).bind().all<{ template_key: string; content: string }>();

      for (const row of universal.results || []) {
        templates[row.template_key] = row.content;
      }

      // Tier 2: Trade-specific templates (override universal)
      const tradeSpecific = await this.db.prepare(
        `SELECT template_key, content FROM prompt_templates WHERE trade_id = ?`
      ).bind(tradeId).all<{ template_key: string; content: string }>();

      for (const row of tradeSpecific.results || []) {
        templates[row.template_key] = row.content;
      }

      // Tier 1: Org overrides (highest priority)
      const orgOverrides = await this.db.prepare(
        `SELECT template_key, content FROM organization_prompts
         WHERE organization_id = ? AND (trade_id = ? OR trade_id IS NULL)
         ORDER BY trade_id ASC`
      ).bind(ctx.organizationId, tradeId).all<{ template_key: string; content: string }>();

      for (const row of orgOverrides.results || []) {
        templates[row.template_key] = row.content;
      }

      ctx.promptTemplates = templates;

      logger.info('loadPromptTemplates', 'Templates loaded', {
        tradeId,
        templateCount: Object.keys(templates).length,
      });
    } catch (error) {
      logger.error('loadPromptTemplates', error as Error, { tradeId });
      // Non-fatal — prompt-builder falls back to hardcoded prompts
    }
  }

  // ========================================
  // Helpers
  // ========================================

  private parseJsonArray(json: string | null): string[] {
    if (!json) return [];
    try {
      const parsed = JSON.parse(json);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private aggregateKeywords(services: OrganizationServiceRow[]): string[] {
    const all: string[] = [];
    for (const svc of services) {
      const keywords = this.parseJsonArray(svc.match_keywords);
      all.push(...keywords);
    }
    return [...new Set(all)];
  }
}
