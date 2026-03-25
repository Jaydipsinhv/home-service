/**
 * Trades Repository
 *
 * Read access to the system-level trades catalog.
 */

import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { TradeRow } from '../types.js';

const FILE = 'features/trades/repository/trades.repository.ts';
const logger = createLogger(FILE);

export class TradesRepository extends BaseRepository {
  /**
   * Get all active trades ordered by display_order
   */
  async listActive(): Promise<TradeRow[]> {
    try {
      return await this.executeQuery<TradeRow[]>(
        `SELECT * FROM trades WHERE status = 'active' ORDER BY display_order, name`,
        [],
        'all'
      );
    } catch (error) {
      logger.error('listActive', error as Error);
      throw error;
    }
  }

  /**
   * Get trade by ID
   */
  async getById(id: number): Promise<TradeRow | null> {
    try {
      return await this.executeQuery<TradeRow>(
        `SELECT * FROM trades WHERE id = ?`,
        [id],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id });
      throw error;
    }
  }

  /**
   * Get trade by slug
   */
  async getBySlug(slug: string): Promise<TradeRow | null> {
    try {
      return await this.executeQuery<TradeRow>(
        `SELECT * FROM trades WHERE slug = ?`,
        [slug],
        'first'
      );
    } catch (error) {
      logger.error('getBySlug', error as Error, { slug });
      throw error;
    }
  }

  /**
   * Get all trades (including inactive) for admin views
   */
  async listAll(): Promise<TradeRow[]> {
    try {
      return await this.executeQuery<TradeRow[]>(
        `SELECT * FROM trades ORDER BY display_order, name`,
        [],
        'all'
      );
    } catch (error) {
      logger.error('listAll', error as Error);
      throw error;
    }
  }
}
