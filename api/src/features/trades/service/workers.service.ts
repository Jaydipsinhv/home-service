/**
 * Workers Service
 *
 * CRUD for workers and their trade assignments.
 * Workers are scoped to an organization and can be assigned to multiple trades.
 */

import { BaseService } from '../../../shared/base/base.service.js';
import { WorkersRepository } from '../repository/workers.repository.js';
import { OrganizationTradesRepository } from '../repository/organization-trades.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';
import { CreateWorkerSchema, UpdateWorkerSchema } from '../schema/index.js';

const FILE = 'features/trades/service/workers.service.ts';
const logger = createLogger(FILE);

export class WorkersService extends BaseService {
  private workersRepo: WorkersRepository;
  private orgTradesRepo: OrganizationTradesRepository;

  constructor(context: AppContext) {
    super(context);
    this.workersRepo = new WorkersRepository(context);
    this.orgTradesRepo = new OrganizationTradesRepository(context);
  }

  /**
   * Get all workers for the organization
   */
  async getAll(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const workers = await this.workersRepo.getAllByOrganization(organizationId);
      return this.successResponse({ workers });
    } catch (error) {
      logger.error('getAll', error as Error);
      return this.errorResponse('Failed to fetch workers');
    }
  }

  /**
   * Get worker by ID
   */
  async getById(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const worker = await this.workersRepo.getById(id, organizationId);
      if (!worker) {
        return this.errorResponse('Worker not found', 404);
      }

      // Get trade assignments
      const trades = await this.workersRepo.getWorkerTrades(id);

      return this.successResponse({ worker, trades });
    } catch (error) {
      logger.error('getById', error as Error, { id });
      return this.errorResponse('Failed to fetch worker');
    }
  }

  /**
   * Create a new worker
   */
  async create(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const data = this.body as CreateWorkerSchema;

      // Validate trade_ids if provided
      if (data.trade_ids && data.trade_ids.length > 0) {
        for (const tradeId of data.trade_ids) {
          const hasTrade = await this.orgTradesRepo.hasTrade(organizationId, tradeId);
          if (!hasTrade) {
            return this.errorResponse(`Trade ${tradeId} is not enabled for this organization`, 400);
          }
        }
      }

      const worker = await this.workersRepo.create({
        organizationId,
        firstName: data.first_name,
        lastName: data.last_name,
        email: data.email || undefined,
        phone: data.phone || undefined,
        notes: data.notes || undefined,
      });

      if (!worker) {
        return this.errorResponse('Failed to create worker', 500);
      }

      // Assign trades if provided
      if (data.trade_ids && data.trade_ids.length > 0) {
        await this.workersRepo.setWorkerTrades(
          worker.id,
          data.trade_ids.map(id => ({ tradeId: id, isPrimary: false }))
        );
      }

      // Re-fetch with trades
      const trades = await this.workersRepo.getWorkerTrades(worker.id);

      logger.success('create', 'Worker created', {
        organizationId,
        workerId: worker.id,
        name: `${data.first_name} ${data.last_name}`,
      });

      return this.successResponse({ worker, trades }, 201);
    } catch (error) {
      logger.error('create', error as Error);
      return this.errorResponse('Failed to create worker');
    }
  }

  /**
   * Update a worker
   */
  async update(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const existing = await this.workersRepo.getById(id, organizationId);
      if (!existing) {
        return this.errorResponse('Worker not found', 404);
      }

      const data = this.body as UpdateWorkerSchema;

      // Validate trade_ids if provided
      if (data.trade_ids) {
        for (const tradeId of data.trade_ids) {
          const hasTrade = await this.orgTradesRepo.hasTrade(organizationId, tradeId);
          if (!hasTrade) {
            return this.errorResponse(`Trade ${tradeId} is not enabled for this organization`, 400);
          }
        }
      }

      const worker = await this.workersRepo.update(id, organizationId, {
        firstName: data.first_name,
        lastName: data.last_name,
        email: data.email ?? undefined,
        phone: data.phone ?? undefined,
        status: data.status,
        notes: data.notes ?? undefined,
      });

      // Update trade assignments if provided
      if (data.trade_ids) {
        await this.workersRepo.setWorkerTrades(
          id,
          data.trade_ids.map(tid => ({ tradeId: tid, isPrimary: false }))
        );
      }

      const trades = await this.workersRepo.getWorkerTrades(id);

      logger.success('update', 'Worker updated', { organizationId, workerId: id });

      return this.successResponse({ worker, trades });
    } catch (error) {
      logger.error('update', error as Error, { id });
      return this.errorResponse('Failed to update worker');
    }
  }

  /**
   * Delete a worker
   */
  async delete(id: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const existing = await this.workersRepo.getById(id, organizationId);
      if (!existing) {
        return this.errorResponse('Worker not found', 404);
      }

      await this.workersRepo.delete(id, organizationId);

      logger.success('delete', 'Worker deleted', { organizationId, workerId: id });

      return this.successResponse({ message: 'Worker deleted' });
    } catch (error) {
      logger.error('delete', error as Error, { id });
      return this.errorResponse('Failed to delete worker');
    }
  }
}
