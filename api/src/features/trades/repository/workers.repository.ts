/**
 * Workers Repository
 *
 * CRUD for workers + worker_trades.
 * Workers are technicians who perform services for an organization.
 */

import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { WorkerRow, WorkerTradeRow } from '../types.js';

const FILE = 'features/trades/repository/workers.repository.ts';
const logger = createLogger(FILE);

export class WorkersRepository extends BaseRepository {
  /**
   * Get all active workers for an organization
   */
  async getByOrganization(organizationId: number): Promise<WorkerRow[]> {
    try {
      return await this.executeQuery<WorkerRow[]>(
        `SELECT * FROM workers
         WHERE organization_id = ? AND status = 'active'
         ORDER BY first_name, last_name`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getByOrganization', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Get all workers (including inactive) for admin views
   */
  async getAllByOrganization(organizationId: number): Promise<WorkerRow[]> {
    try {
      return await this.executeQuery<WorkerRow[]>(
        `SELECT * FROM workers
         WHERE organization_id = ?
         ORDER BY first_name, last_name`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getAllByOrganization', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Get worker by ID
   */
  async getById(id: number, organizationId: number): Promise<WorkerRow | null> {
    try {
      return await this.executeQuery<WorkerRow>(
        `SELECT * FROM workers WHERE id = ? AND organization_id = ?`,
        [id, organizationId],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id, organizationId });
      throw error;
    }
  }

  /**
   * Get workers that can perform a specific trade
   */
  async getByTrade(organizationId: number, tradeId: number): Promise<WorkerRow[]> {
    try {
      return await this.executeQuery<WorkerRow[]>(
        `SELECT w.* FROM workers w
         JOIN worker_trades wt ON w.id = wt.worker_id
         WHERE w.organization_id = ? AND wt.trade_id = ? AND w.status = 'active'
         ORDER BY w.first_name, w.last_name`,
        [organizationId, tradeId],
        'all'
      );
    } catch (error) {
      logger.error('getByTrade', error as Error, { organizationId, tradeId });
      throw error;
    }
  }

  /**
   * Create a new worker
   */
  async create(data: {
    organizationId: number;
    firstName: string;
    lastName: string;
    phone?: string;
    email?: string;
    notes?: string;
  }): Promise<WorkerRow | null> {
    try {
      const result = await this.executeQuery<any>(
        `INSERT INTO workers (organization_id, first_name, last_name, phone, email, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          data.organizationId,
          data.firstName,
          data.lastName,
          data.phone ?? null,
          data.email ?? null,
          data.notes ?? null,
        ],
        'run'
      );

      if (result.success) {
        return await this.executeQuery<WorkerRow>(
          `SELECT * FROM workers WHERE id = ?`,
          [result.meta.last_row_id],
          'first'
        );
      }
      return null;
    } catch (error) {
      logger.error('create', error as Error, { name: `${data.firstName} ${data.lastName}` });
      throw error;
    }
  }

  /**
   * Update a worker
   */
  async update(
    id: number,
    organizationId: number,
    data: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      email?: string;
      status?: string;
      notes?: string;
    }
  ): Promise<WorkerRow | null> {
    try {
      const updates: string[] = [];
      const params: any[] = [];

      if (data.firstName !== undefined) {
        updates.push('first_name = ?');
        params.push(data.firstName);
      }
      if (data.lastName !== undefined) {
        updates.push('last_name = ?');
        params.push(data.lastName);
      }
      if (data.phone !== undefined) {
        updates.push('phone = ?');
        params.push(data.phone);
      }
      if (data.email !== undefined) {
        updates.push('email = ?');
        params.push(data.email);
      }
      if (data.status !== undefined) {
        updates.push('status = ?');
        params.push(data.status);
      }
      if (data.notes !== undefined) {
        updates.push('notes = ?');
        params.push(data.notes);
      }

      if (updates.length === 0) {
        return await this.getById(id, organizationId);
      }

      updates.push("updated_at = datetime('now')");
      params.push(id, organizationId);

      await this.executeQuery(
        `UPDATE workers SET ${updates.join(', ')} WHERE id = ? AND organization_id = ?`,
        params,
        'run'
      );

      return await this.getById(id, organizationId);
    } catch (error) {
      logger.error('update', error as Error, { id });
      throw error;
    }
  }

  /**
   * Delete a worker
   */
  async delete(id: number, organizationId: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<any>(
        `DELETE FROM workers WHERE id = ? AND organization_id = ?`,
        [id, organizationId],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('delete', error as Error, { id });
      throw error;
    }
  }

  // ========================================
  // Worker Trades (trade assignments)
  // ========================================

  /**
   * Get all trade assignments for a worker
   */
  async getWorkerTrades(workerId: number): Promise<WorkerTradeRow[]> {
    try {
      return await this.executeQuery<WorkerTradeRow[]>(
        `SELECT * FROM worker_trades WHERE worker_id = ?`,
        [workerId],
        'all'
      );
    } catch (error) {
      logger.error('getWorkerTrades', error as Error, { workerId });
      throw error;
    }
  }

  /**
   * Assign a trade to a worker
   */
  async addWorkerTrade(workerId: number, tradeId: number, isPrimary: boolean = false): Promise<void> {
    try {
      await this.executeQuery(
        `INSERT INTO worker_trades (worker_id, trade_id, is_primary)
         VALUES (?, ?, ?)
         ON CONFLICT(worker_id, trade_id)
         DO UPDATE SET is_primary = excluded.is_primary`,
        [workerId, tradeId, isPrimary ? 1 : 0],
        'run'
      );
    } catch (error) {
      logger.error('addWorkerTrade', error as Error, { workerId, tradeId });
      throw error;
    }
  }

  /**
   * Remove a trade assignment from a worker
   */
  async removeWorkerTrade(workerId: number, tradeId: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<any>(
        `DELETE FROM worker_trades WHERE worker_id = ? AND trade_id = ?`,
        [workerId, tradeId],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('removeWorkerTrade', error as Error, { workerId, tradeId });
      throw error;
    }
  }

  /**
   * Replace all trade assignments for a worker
   */
  async setWorkerTrades(workerId: number, trades: Array<{ tradeId: number; isPrimary: boolean }>): Promise<void> {
    try {
      // Remove all existing
      await this.executeQuery(
        `DELETE FROM worker_trades WHERE worker_id = ?`,
        [workerId],
        'run'
      );

      // Insert new assignments
      for (const trade of trades) {
        await this.executeQuery(
          `INSERT INTO worker_trades (worker_id, trade_id, is_primary)
           VALUES (?, ?, ?)`,
          [workerId, trade.tradeId, trade.isPrimary ? 1 : 0],
          'run'
        );
      }
    } catch (error) {
      logger.error('setWorkerTrades', error as Error, { workerId });
      throw error;
    }
  }
}
