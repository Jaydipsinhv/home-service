/**
 * Trades Catalog Service
 *
 * Read-only access to the system-level trades catalog.
 * Lists trades, categories, and service catalog entries.
 */

import { BaseService } from '../../../shared/base/base.service.js';
import { TradesRepository } from '../repository/trades.repository.js';
import { ServiceCatalogRepository } from '../repository/service-catalog.repository.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';

const FILE = 'features/trades/service/trades-catalog.service.ts';
const logger = createLogger(FILE);

export class TradesCatalogService extends BaseService {
  private tradesRepository: TradesRepository;
  private serviceCatalogRepository: ServiceCatalogRepository;

  constructor(context: AppContext) {
    super(context);
    this.tradesRepository = new TradesRepository(context);
    this.serviceCatalogRepository = new ServiceCatalogRepository(context);
  }

  /**
   * List all active trades
   */
  async listTrades(): Promise<Response> {
    try {
      const trades = await this.tradesRepository.listActive();
      return this.successResponse({ trades });
    } catch (error) {
      logger.error('listTrades', error as Error);
      return this.errorResponse('Failed to fetch trades');
    }
  }

  /**
   * Get trade by ID with categories and services
   */
  async getTradeById(id: number): Promise<Response> {
    try {
      const trade = await this.tradesRepository.getById(id);
      if (!trade) {
        return this.errorResponse('Trade not found', 404);
      }

      const categories = await this.serviceCatalogRepository.getCategoriesByTrade(id);
      const services = await this.serviceCatalogRepository.getServicesByTrade(id);

      return this.successResponse({ trade, categories, services });
    } catch (error) {
      logger.error('getTradeById', error as Error, { id });
      return this.errorResponse('Failed to fetch trade');
    }
  }

  /**
   * Get services for a trade
   */
  async getTradeServices(tradeId: number): Promise<Response> {
    try {
      const trade = await this.tradesRepository.getById(tradeId);
      if (!trade) {
        return this.errorResponse('Trade not found', 404);
      }

      const services = await this.serviceCatalogRepository.getServicesWithCategories(tradeId);
      return this.successResponse({ services });
    } catch (error) {
      logger.error('getTradeServices', error as Error, { tradeId });
      return this.errorResponse('Failed to fetch trade services');
    }
  }
}
