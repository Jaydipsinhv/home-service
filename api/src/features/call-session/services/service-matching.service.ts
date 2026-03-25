/**
 * Service Matching Service
 *
 * Anti-hallucination pattern: LLM captures customer's exact words →
 * backend matches against match_keywords → resolves to trade + service.
 *
 * Matching strategy (in order):
 *   1. Exact keyword match — customer text contains a match_keywords entry
 *   2. Partial match — customer text contains a trade-level keyword
 *   3. Single-trade inference — if org has only one trade, auto-resolve
 *   4. No match — return null, orchestration asks for clarification
 */

import { createLogger } from '../../../utils/logger.js';
import type { TradeContext } from './trade-context.service.js';

const FILE = 'features/call-session/services/service-matching.service.ts';
const logger = createLogger(FILE);

export interface ServiceMatchResult {
  tradeId: number;
  tradeName: string;
  organizationServiceId?: number;
  serviceName?: string;
  confidence: 'exact' | 'partial' | 'inferred';
}

export class ServiceMatchingService {
  /**
   * Match customer text to a trade and/or service.
   * Returns null if no match found.
   */
  matchFromText(text: string, tradeContext: TradeContext): ServiceMatchResult | null {
    if (!text || tradeContext.availableTrades.length === 0) {
      return null;
    }

    const normalizedText = text.toLowerCase().trim();

    // Strategy 1: Exact keyword match from org services
    const exactMatch = this.findExactServiceMatch(normalizedText, tradeContext);
    if (exactMatch) {
      logger.info('matchFromText', 'Exact service match', {
        text: normalizedText,
        tradeId: exactMatch.tradeId,
        serviceName: exactMatch.serviceName,
      });
      return exactMatch;
    }

    // Strategy 2: Trade-level keyword match
    const tradeMatch = this.findTradeMatch(normalizedText, tradeContext);
    if (tradeMatch) {
      logger.info('matchFromText', 'Trade-level match', {
        text: normalizedText,
        tradeId: tradeMatch.tradeId,
        tradeName: tradeMatch.tradeName,
      });
      return tradeMatch;
    }

    // Strategy 3: Single-trade inference
    if (tradeContext.isSingleTrade && tradeContext.availableTrades.length === 1) {
      const trade = tradeContext.availableTrades[0];
      logger.info('matchFromText', 'Single-trade inference', {
        text: normalizedText,
        tradeId: trade.id,
        tradeName: trade.name,
      });
      return {
        tradeId: trade.id,
        tradeName: trade.name,
        confidence: 'inferred',
      };
    }

    // Strategy 4: No match
    logger.info('matchFromText', 'No match found', { text: normalizedText });
    return null;
  }

  /**
   * Strategy 1: Check org services' match_keywords for exact matches
   */
  private findExactServiceMatch(
    text: string,
    tradeContext: TradeContext
  ): ServiceMatchResult | null {
    // Check resolved trade services first (if trade already resolved)
    const servicesToCheck = tradeContext.services;

    for (const svc of servicesToCheck) {
      if (!svc.match_keywords) continue;

      let keywords: string[];
      try {
        keywords = JSON.parse(svc.match_keywords);
      } catch {
        continue;
      }

      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) {
          const trade = tradeContext.availableTrades.find(t => t.id === svc.trade_id);
          return {
            tradeId: svc.trade_id,
            tradeName: trade?.name || 'Unknown',
            organizationServiceId: svc.id,
            serviceName: svc.name,
            confidence: 'exact',
          };
        }
      }
    }

    return null;
  }

  /**
   * Strategy 2: Check trade names and emergency keywords
   */
  private findTradeMatch(
    text: string,
    tradeContext: TradeContext
  ): ServiceMatchResult | null {
    for (const trade of tradeContext.availableTrades) {
      // Match against trade name
      if (text.includes(trade.name.toLowerCase())) {
        return {
          tradeId: trade.id,
          tradeName: trade.name,
          confidence: 'partial',
        };
      }

      // Match against trade slug
      if (text.includes(trade.slug.toLowerCase())) {
        return {
          tradeId: trade.id,
          tradeName: trade.name,
          confidence: 'partial',
        };
      }

      // Match against trade emergency keywords
      if (trade.emergency_keywords) {
        try {
          const emergencyKws: string[] = JSON.parse(trade.emergency_keywords);
          for (const kw of emergencyKws) {
            if (text.includes(kw.toLowerCase())) {
              return {
                tradeId: trade.id,
                tradeName: trade.name,
                confidence: 'partial',
              };
            }
          }
        } catch {
          // ignore parse errors
        }
      }
    }

    return null;
  }
}
