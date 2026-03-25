/**
 * Organization Services Repository
 *
 * CRUD for organization_services — org's active services with
 * match_keywords and pricing.
 */

import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { OrganizationServiceRow } from '../types.js';

const FILE = 'features/trades/repository/organization-services.repository.ts';
const logger = createLogger(FILE);

export class OrganizationServicesRepository extends BaseRepository {
  /**
   * Get all active services for an organization
   */
  async getByOrganization(organizationId: number): Promise<OrganizationServiceRow[]> {
    try {
      return await this.executeQuery<OrganizationServiceRow[]>(
        `SELECT * FROM organization_services
         WHERE organization_id = ? AND status = 'active'
         ORDER BY trade_id, name`,
        [organizationId],
        'all'
      );
    } catch (error) {
      logger.error('getByOrganization', error as Error, { organizationId });
      throw error;
    }
  }

  /**
   * Get services for an organization filtered by trade
   */
  async getByOrganizationAndTrade(organizationId: number, tradeId: number): Promise<OrganizationServiceRow[]> {
    try {
      return await this.executeQuery<OrganizationServiceRow[]>(
        `SELECT * FROM organization_services
         WHERE organization_id = ? AND trade_id = ? AND status = 'active'
         ORDER BY name`,
        [organizationId, tradeId],
        'all'
      );
    } catch (error) {
      logger.error('getByOrganizationAndTrade', error as Error, { organizationId, tradeId });
      throw error;
    }
  }

  /**
   * Get a single service by ID
   */
  async getById(id: number, organizationId: number): Promise<OrganizationServiceRow | null> {
    try {
      return await this.executeQuery<OrganizationServiceRow>(
        `SELECT * FROM organization_services
         WHERE id = ? AND organization_id = ?`,
        [id, organizationId],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id, organizationId });
      throw error;
    }
  }

  /**
   * Create a new organization service
   */
  async create(data: {
    organizationId: number;
    tradeId: number;
    serviceCatalogId?: number;
    name: string;
    description?: string;
    priceType?: string;
    basePriceCents?: number;
    durationMinutes?: number;
    matchKeywords?: string[];
  }): Promise<OrganizationServiceRow | null> {
    try {
      const result = await this.executeQuery<any>(
        `INSERT INTO organization_services
         (organization_id, trade_id, service_catalog_id, name, description,
          price_type, base_price_cents, duration_minutes, match_keywords)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.organizationId,
          data.tradeId,
          data.serviceCatalogId ?? null,
          data.name,
          data.description ?? null,
          data.priceType ?? 'fixed',
          data.basePriceCents ?? null,
          data.durationMinutes ?? 60,
          data.matchKeywords ? JSON.stringify(data.matchKeywords) : null,
        ],
        'run'
      );

      if (result.success) {
        return await this.executeQuery<OrganizationServiceRow>(
          `SELECT * FROM organization_services WHERE id = ?`,
          [result.meta.last_row_id],
          'first'
        );
      }
      return null;
    } catch (error) {
      logger.error('create', error as Error, { name: data.name });
      throw error;
    }
  }

  /**
   * Update an organization service
   */
  async update(
    id: number,
    organizationId: number,
    data: {
      name?: string;
      description?: string;
      priceType?: string;
      basePriceCents?: number;
      durationMinutes?: number;
      matchKeywords?: string[];
      status?: string;
    }
  ): Promise<OrganizationServiceRow | null> {
    try {
      const updates: string[] = [];
      const params: any[] = [];

      if (data.name !== undefined) {
        updates.push('name = ?');
        params.push(data.name);
      }
      if (data.description !== undefined) {
        updates.push('description = ?');
        params.push(data.description);
      }
      if (data.priceType !== undefined) {
        updates.push('price_type = ?');
        params.push(data.priceType);
      }
      if (data.basePriceCents !== undefined) {
        updates.push('base_price_cents = ?');
        params.push(data.basePriceCents);
      }
      if (data.durationMinutes !== undefined) {
        updates.push('duration_minutes = ?');
        params.push(data.durationMinutes);
      }
      if (data.matchKeywords !== undefined) {
        updates.push('match_keywords = ?');
        params.push(JSON.stringify(data.matchKeywords));
      }
      if (data.status !== undefined) {
        updates.push('status = ?');
        params.push(data.status);
      }

      if (updates.length === 0) {
        return await this.getById(id, organizationId);
      }

      updates.push("updated_at = datetime('now')");
      params.push(id, organizationId);

      await this.executeQuery(
        `UPDATE organization_services SET ${updates.join(', ')} WHERE id = ? AND organization_id = ?`,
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
   * Delete an organization service
   */
  async delete(id: number, organizationId: number): Promise<boolean> {
    try {
      const result = await this.executeQuery<any>(
        `DELETE FROM organization_services WHERE id = ? AND organization_id = ?`,
        [id, organizationId],
        'run'
      );
      return result.success;
    } catch (error) {
      logger.error('delete', error as Error, { id });
      throw error;
    }
  }
}
