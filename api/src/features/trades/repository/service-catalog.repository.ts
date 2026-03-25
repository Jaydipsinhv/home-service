/**
 * Service Catalog Repository
 *
 * Read access to service categories and catalog entries.
 * Includes match_keywords for fuzzy service matching.
 */

import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { ServiceCategoryRow, ServiceCatalogRow } from '../types.js';

const FILE = 'features/trades/repository/service-catalog.repository.ts';
const logger = createLogger(FILE);

export class ServiceCatalogRepository extends BaseRepository {
  /**
   * Get all categories for a trade
   */
  async getCategoriesByTrade(tradeId: number): Promise<ServiceCategoryRow[]> {
    try {
      return await this.executeQuery<ServiceCategoryRow[]>(
        `SELECT * FROM service_categories
         WHERE trade_id = ?
         ORDER BY display_order, name`,
        [tradeId],
        'all'
      );
    } catch (error) {
      logger.error('getCategoriesByTrade', error as Error, { tradeId });
      throw error;
    }
  }

  /**
   * Get all active services for a trade
   */
  async getServicesByTrade(tradeId: number): Promise<ServiceCatalogRow[]> {
    try {
      return await this.executeQuery<ServiceCatalogRow[]>(
        `SELECT * FROM service_catalog
         WHERE trade_id = ? AND status = 'active'
         ORDER BY display_order, name`,
        [tradeId],
        'all'
      );
    } catch (error) {
      logger.error('getServicesByTrade', error as Error, { tradeId });
      throw error;
    }
  }

  /**
   * Get services for a specific category
   */
  async getServicesByCategory(categoryId: number): Promise<ServiceCatalogRow[]> {
    try {
      return await this.executeQuery<ServiceCatalogRow[]>(
        `SELECT * FROM service_catalog
         WHERE category_id = ? AND status = 'active'
         ORDER BY display_order, name`,
        [categoryId],
        'all'
      );
    } catch (error) {
      logger.error('getServicesByCategory', error as Error, { categoryId });
      throw error;
    }
  }

  /**
   * Get a single service catalog entry by ID
   */
  async getById(id: number): Promise<ServiceCatalogRow | null> {
    try {
      return await this.executeQuery<ServiceCatalogRow>(
        `SELECT * FROM service_catalog WHERE id = ?`,
        [id],
        'first'
      );
    } catch (error) {
      logger.error('getById', error as Error, { id });
      throw error;
    }
  }

  /**
   * Get all active services with their categories for a trade (joined)
   */
  async getServicesWithCategories(tradeId: number): Promise<(ServiceCatalogRow & { category_name: string })[]> {
    try {
      return await this.executeQuery<(ServiceCatalogRow & { category_name: string })[]>(
        `SELECT sc.*, cat.name as category_name
         FROM service_catalog sc
         JOIN service_categories cat ON sc.category_id = cat.id
         WHERE sc.trade_id = ? AND sc.status = 'active'
         ORDER BY cat.display_order, sc.display_order, sc.name`,
        [tradeId],
        'all'
      );
    } catch (error) {
      logger.error('getServicesWithCategories', error as Error, { tradeId });
      throw error;
    }
  }

  /**
   * Get all active services across all trades (for keyword aggregation)
   */
  async getAllActiveServices(): Promise<ServiceCatalogRow[]> {
    try {
      return await this.executeQuery<ServiceCatalogRow[]>(
        `SELECT * FROM service_catalog WHERE status = 'active' ORDER BY trade_id, name`,
        [],
        'all'
      );
    } catch (error) {
      logger.error('getAllActiveServices', error as Error);
      throw error;
    }
  }
}
