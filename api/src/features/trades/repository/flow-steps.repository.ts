/**
 * Flow Steps Repository
 *
 * Loads ordered step sequences from trade_flow_steps.
 * Fallback: trade-specific → universal (trade_id=NULL).
 */

import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { TradeFlowStepRow } from '../types.js';

const FILE = 'features/trades/repository/flow-steps.repository.ts';
const logger = createLogger(FILE);

export class FlowStepsRepository extends BaseRepository {
  /**
   * Get flow steps for a trade and intent.
   * Falls back to universal steps (trade_id=NULL) if no trade-specific ones exist.
   */
  async getFlowSteps(tradeId: number | null, intent: string = 'BOOK_JOB'): Promise<TradeFlowStepRow[]> {
    try {
      // Try trade-specific first
      if (tradeId !== null) {
        const tradeSteps = await this.executeQuery<TradeFlowStepRow[]>(
          `SELECT * FROM trade_flow_steps
           WHERE trade_id = ? AND intent = ?
           ORDER BY step_order`,
          [tradeId, intent],
          'all'
        );

        if (tradeSteps.length > 0) {
          return tradeSteps;
        }
      }

      // Fall back to universal (trade_id=NULL)
      return await this.executeQuery<TradeFlowStepRow[]>(
        `SELECT * FROM trade_flow_steps
         WHERE trade_id IS NULL AND intent = ?
         ORDER BY step_order`,
        [intent],
        'all'
      );
    } catch (error) {
      logger.error('getFlowSteps', error as Error, { tradeId, intent });
      throw error;
    }
  }

  /**
   * Get all flow steps for a specific trade (all intents)
   */
  async getAllForTrade(tradeId: number): Promise<TradeFlowStepRow[]> {
    try {
      return await this.executeQuery<TradeFlowStepRow[]>(
        `SELECT * FROM trade_flow_steps
         WHERE trade_id = ?
         ORDER BY intent, step_order`,
        [tradeId],
        'all'
      );
    } catch (error) {
      logger.error('getAllForTrade', error as Error, { tradeId });
      throw error;
    }
  }

  /**
   * Get universal (default) flow steps
   */
  async getUniversalSteps(intent: string = 'BOOK_JOB'): Promise<TradeFlowStepRow[]> {
    try {
      return await this.executeQuery<TradeFlowStepRow[]>(
        `SELECT * FROM trade_flow_steps
         WHERE trade_id IS NULL AND intent = ?
         ORDER BY step_order`,
        [intent],
        'all'
      );
    } catch (error) {
      logger.error('getUniversalSteps', error as Error, { intent });
      throw error;
    }
  }
}
