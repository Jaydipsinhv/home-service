/**
 * Organization Config Service
 *
 * Manages which trades and services an organization offers.
 * - Organization Trades: enable/disable trades for an org
 * - Organization Services: CRUD for org-specific service offerings
 */

import { BaseService } from '../../../shared/base/base.service.js';
import { OrganizationTradesRepository } from '../repository/organization-trades.repository.js';
import { OrganizationServicesRepository } from '../repository/organization-services.repository.js';
import { TradesRepository } from '../repository/trades.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';
import { AddOrganizationTradeSchema, CreateOrganizationServiceSchema, UpdateOrganizationServiceSchema } from '../schema/index.js';

const FILE = 'features/trades/service/organization-config.service.ts';
const logger = createLogger(FILE);

export class OrganizationConfigService extends BaseService {
  private orgTradesRepo: OrganizationTradesRepository;
  private orgServicesRepo: OrganizationServicesRepository;
  private tradesRepo: TradesRepository;

  constructor(context: AppContext) {
    super(context);
    this.orgTradesRepo = new OrganizationTradesRepository(context);
    this.orgServicesRepo = new OrganizationServicesRepository(context);
    this.tradesRepo = new TradesRepository(context);
  }

  // ============================================
  // Organization Trades
  // ============================================

  /**
   * Get all trades enabled for the organization
   */
  async getOrganizationTrades(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const trades = await this.orgTradesRepo.getAllByOrganization(organizationId);
      return this.successResponse({ trades });
    } catch (error) {
      logger.error('getOrganizationTrades', error as Error);
      return this.errorResponse('Failed to fetch organization trades');
    }
  }

  /**
   * Enable a trade for the organization
   */
  async addOrganizationTrade(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const data = this.body as AddOrganizationTradeSchema;

      // Verify trade exists
      const trade = await this.tradesRepo.getById(data.trade_id);
      if (!trade) {
        return this.errorResponse('Trade not found', 404);
      }

      // Check if already enabled
      const existing = await this.orgTradesRepo.hasTrade(organizationId, data.trade_id);
      if (existing) {
        return this.errorResponse('Trade is already enabled for this organization', 409);
      }

      const orgTrade = await this.orgTradesRepo.addTrade(organizationId, data.trade_id);
      if (!orgTrade) {
        return this.errorResponse('Failed to enable trade', 500);
      }

      logger.success('addOrganizationTrade', 'Trade enabled', {
        organizationId,
        tradeId: data.trade_id,
      });

      return this.successResponse({ trade: orgTrade }, 201);
    } catch (error) {
      logger.error('addOrganizationTrade', error as Error);
      return this.errorResponse('Failed to enable trade');
    }
  }

  /**
   * Disable a trade for the organization
   */
  async removeOrganizationTrade(tradeId: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const existing = await this.orgTradesRepo.hasTrade(organizationId, tradeId);
      if (!existing) {
        return this.errorResponse('Trade not found for this organization', 404);
      }

      await this.orgTradesRepo.removeTrade(organizationId, tradeId);

      logger.success('removeOrganizationTrade', 'Trade disabled', {
        organizationId,
        tradeId,
      });

      return this.successResponse({ message: 'Trade removed' });
    } catch (error) {
      logger.error('removeOrganizationTrade', error as Error, { tradeId });
      return this.errorResponse('Failed to remove trade');
    }
  }

  // ============================================
  // Organization Services
  // ============================================

  /**
   * Get all services for the organization (optionally filtered by trade)
   */
  async getOrganizationServices(tradeId?: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const services = tradeId
        ? await this.orgServicesRepo.getByOrganizationAndTrade(organizationId, tradeId)
        : await this.orgServicesRepo.getByOrganization(organizationId);

      return this.successResponse({ services });
    } catch (error) {
      logger.error('getOrganizationServices', error as Error);
      return this.errorResponse('Failed to fetch organization services');
    }
  }

  /**
   * Add a service offering for the organization
   */
  async createOrganizationService(): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const data = this.body as CreateOrganizationServiceSchema;

      // Verify trade is enabled for org
      const hasTrade = await this.orgTradesRepo.hasTrade(organizationId, data.trade_id);
      if (!hasTrade) {
        return this.errorResponse('Trade is not enabled for this organization. Enable the trade first.', 400);
      }

      const service = await this.orgServicesRepo.create({
        organizationId,
        tradeId: data.trade_id,
        serviceCatalogId: data.service_catalog_id ?? undefined,
        name: data.name,
        description: data.description ?? undefined,
        priceType: data.price_type,
        basePriceCents: data.base_price_cents ?? undefined,
        durationMinutes: data.duration_minutes ?? undefined,
        matchKeywords: data.match_keywords ?? undefined,
      });

      if (!service) {
        return this.errorResponse('Failed to create service', 500);
      }

      logger.success('createOrganizationService', 'Service created', {
        organizationId,
        serviceId: service.id,
        name: data.name,
      });

      return this.successResponse({ service }, 201);
    } catch (error) {
      logger.error('createOrganizationService', error as Error);
      return this.errorResponse('Failed to create service');
    }
  }

  /**
   * Update a service offering
   */
  async updateOrganizationService(serviceId: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const existing = await this.orgServicesRepo.getById(serviceId, organizationId);
      if (!existing) {
        return this.errorResponse('Service not found', 404);
      }

      const data = this.body as UpdateOrganizationServiceSchema;

      const service = await this.orgServicesRepo.update(serviceId, organizationId, {
        name: data.name,
        description: data.description ?? undefined,
        priceType: data.price_type,
        basePriceCents: data.base_price_cents ?? undefined,
        durationMinutes: data.duration_minutes ?? undefined,
        matchKeywords: data.match_keywords ?? undefined,
        status: data.status,
      });

      logger.success('updateOrganizationService', 'Service updated', {
        organizationId,
        serviceId,
      });

      return this.successResponse({ service });
    } catch (error) {
      logger.error('updateOrganizationService', error as Error, { serviceId });
      return this.errorResponse('Failed to update service');
    }
  }

  /**
   * Delete a service offering
   */
  async deleteOrganizationService(serviceId: number): Promise<Response> {
    try {
      const organizationId = this.user.organization_id;
      if (!organizationId) {
        return this.errorResponse('Organization context required', 400);
      }

      const existing = await this.orgServicesRepo.getById(serviceId, organizationId);
      if (!existing) {
        return this.errorResponse('Service not found', 404);
      }

      await this.orgServicesRepo.delete(serviceId, organizationId);

      logger.success('deleteOrganizationService', 'Service deleted', {
        organizationId,
        serviceId,
      });

      return this.successResponse({ message: 'Service deleted' });
    } catch (error) {
      logger.error('deleteOrganizationService', error as Error, { serviceId });
      return this.errorResponse('Failed to delete service');
    }
  }
}
