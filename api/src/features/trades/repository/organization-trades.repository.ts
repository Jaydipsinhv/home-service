/**
 * Organization Trades Repository
 *
 * CRUD for organization_trades — which trades an org offers.
 */

import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { OrganizationTradeRow, OrganizationTradeWithDetails } from '../types.js';

const FILE = 'features/trades/repository/organization-trades.repository.ts';
const logger = createLogger(FILE);

export class OrganizationTradesRepository extends BaseRepository {
  /**
   * Get all trades for an organization (with trade details)
   */
  async getByOrganization(organizationId: number): Promise<OrganizationTradeWithDetails[]> {
    try {
      return await this.executeQuery<OrganizationTradeWithDetails[]>(
        `SELECT ot.*,
                t.name as trade_name,
                t.slug as trade_slug,
                t.icon as trade_icon,
                t.description as trade_description
         FROM organization_trades ot
         JOIN trades t ON ot.trade_id = t.id
         WHERE ot.organization_id = ? AND ot.status = 'active'
         ORDER BY t.display_order, t.name`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getByOrganization', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Get all trades for an org (including inactive)
   */
  async getAllByOrganization(organizationId: number): Promise<OrganizationTradeWithDetails[]> {
    try {
      return await this.executeQuery<OrganizationTradeWithDetails[]>(
        `SELECT ot.*,
                t.name as trade_name,
                t.slug as trade_slug,
                t.icon as trade_icon,
                t.description as trade_description
         FROM organization_trades ot
         JOIN trades t ON ot.trade_id = t.id
         WHERE ot.organization_id = ?
         ORDER BY t.display_order, t.name`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getAllByOrganization', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Enable a trade for an organization
   */
  async addTrade(organizationId: number, tradeId: number): Promise<OrganizationTradeRow | null> {
    try {
      await this.executeQuery(
        `INSERT INTO organization_trades (organization_id, trade_id, status)
         VALUES (?, ?, 'active')
         ON CONFLICT(organization_id, trade_id)
         DO UPDATE SET status = 'active'`,
        [organizationId, tradeId],
        'run'
      );

      return await this.executeQuery<OrganizationTradeRow>(
        `SELECT * FROM organization_trades
         WHERE organization_id = ? AND trade_id = ?`,
        [organizationId, tradeId],
        'first'
      );
    } catch (error) {
      logger.error('addTrade', error as Error, { organizationId, tradeId });
      throw error;
    }
  }

  /**
   * Disable a trade for an organization
   */
  async removeTrade(organizationId: number, tradeId: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<any>(
        `UPDATE organization_trades
         SET status = 'inactive'
         WHERE organization_id = ? AND trade_id = ?`,
        [organizationId, tradeId],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('removeTrade', error as Error, { organizationId, tradeId });
      throw error;
    }
  }

  /**
   * Check if an organization offers a specific trade
   */
  async hasTrade(organizationId: number, tradeId: number): Promise<boolean> {
    try {
      const row = await this.executeQuery<OrganizationTradeRow>(
        `SELECT * FROM organization_trades
         WHERE organization_id = ? AND trade_id = ? AND status = 'active'`,
        [organizationId, tradeId],
        'first'
      );
      return row !== null;
    } catch (error) {
      logger.error('hasTrade', error as Error, { organizationId, tradeId });
      throw error;
    }
  }
}
