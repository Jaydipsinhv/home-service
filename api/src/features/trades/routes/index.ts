/**
 * Trades Feature — Routes
 *
 * Endpoints:
 *   GET    /trades                              — List active trades (catalog)
 *   GET    /trades/:id                          — Trade detail with categories + services
 *   GET    /trades/:id/services                 — Service catalog for a trade
 *
 *   GET    /trades/organization                 — Org's enabled trades
 *   POST   /trades/organization                 — Enable a trade for org
 *   DELETE /trades/organization/:tradeId        — Disable a trade
 *
 *   GET    /trades/services                     — Org's service offerings
 *   GET    /trades/services?trade_id=X          — Filtered by trade
 *   POST   /trades/services                     — Add a service
 *   PUT    /trades/services/:serviceId          — Update a service
 *   DELETE /trades/services/:serviceId          — Remove a service
 *
 *   GET    /trades/workers                      — Org's workers
 *   GET    /trades/workers/:id                  — Worker detail
 *   POST   /trades/workers                      — Create a worker
 *   PUT    /trades/workers/:id                  — Update a worker
 *   DELETE /trades/workers/:id                  — Delete a worker
 *
 *   GET    /trades/prompts                      — Org's prompt overrides
 *   POST   /trades/prompts                      — Create/update a prompt override
 *   DELETE /trades/prompts/:id                  — Delete a prompt override
 */

import { Hono } from 'hono';
import { authMiddleware } from '../../../middleware/auth.js';
import { validateSchema } from '../../../middleware/validation.js';
import { Env } from '../../../types/env';
import { Variables, AppContext } from '../../../types/context';
import { validateId } from '../../../utils/validation.js';

// Services
import { TradesCatalogService } from '../service/trades-catalog.service.js';
import { OrganizationConfigService } from '../service/organization-config.service.js';
import { WorkersService } from '../service/workers.service.js';
import { PromptsService } from '../service/prompts.service.js';

// Schemas
import {
  addOrganizationTradeSchema,
  createOrganizationServiceSchema,
  updateOrganizationServiceSchema,
  createWorkerSchema,
  updateWorkerSchema,
  upsertPromptOverrideSchema,
} from '../schema/index.js';

const tradesRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// All routes require authentication
tradesRoutes.use('*', authMiddleware);

// ============================================
// 4A: System Trade Catalog (read-only)
// ============================================

/**
 * GET /trades
 * List all active trades
 */
tradesRoutes.get('/', async (c: AppContext) => {
  const service = new TradesCatalogService(c);
  return await service.listTrades();
});

/**
 * GET /trades/:id
 * Trade detail with categories and services
 */
tradesRoutes.get('/:id{[0-9]+}', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new TradesCatalogService(c);
  return await service.getTradeById(id);
});

/**
 * GET /trades/:id/services
 * Service catalog for a trade
 */
tradesRoutes.get('/:id{[0-9]+}/services', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new TradesCatalogService(c);
  return await service.getTradeServices(id);
});

// ============================================
// 4B: Organization Trades
// ============================================

/**
 * GET /trades/organization
 * Get org's enabled trades
 */
tradesRoutes.get('/organization', async (c: AppContext) => {
  const service = new OrganizationConfigService(c);
  return await service.getOrganizationTrades();
});

/**
 * POST /trades/organization
 * Enable a trade for the org
 */
tradesRoutes.post('/organization', validateSchema(addOrganizationTradeSchema), async (c: AppContext) => {
  const service = new OrganizationConfigService(c);
  return await service.addOrganizationTrade();
});

/**
 * DELETE /trades/organization/:tradeId
 * Disable a trade for the org
 */
tradesRoutes.delete('/organization/:tradeId', async (c: AppContext) => {
  const tradeId = validateId(c, 'tradeId');
  const service = new OrganizationConfigService(c);
  return await service.removeOrganizationTrade(tradeId);
});

// ============================================
// 4B: Organization Services
// ============================================

/**
 * GET /trades/services
 * Get org's service offerings (optionally filtered by trade_id query param)
 */
tradesRoutes.get('/services', async (c: AppContext) => {
  const tradeIdParam = c.req.query('trade_id');
  const tradeId = tradeIdParam ? parseInt(tradeIdParam) : undefined;
  const service = new OrganizationConfigService(c);
  return await service.getOrganizationServices(tradeId);
});

/**
 * POST /trades/services
 * Add a service offering
 */
tradesRoutes.post('/services', validateSchema(createOrganizationServiceSchema), async (c: AppContext) => {
  const service = new OrganizationConfigService(c);
  return await service.createOrganizationService();
});

/**
 * PUT /trades/services/:serviceId
 * Update a service offering
 */
tradesRoutes.put('/services/:serviceId', validateSchema(updateOrganizationServiceSchema), async (c: AppContext) => {
  const serviceId = validateId(c, 'serviceId');
  const service = new OrganizationConfigService(c);
  return await service.updateOrganizationService(serviceId);
});

/**
 * DELETE /trades/services/:serviceId
 * Delete a service offering
 */
tradesRoutes.delete('/services/:serviceId', async (c: AppContext) => {
  const serviceId = validateId(c, 'serviceId');
  const service = new OrganizationConfigService(c);
  return await service.deleteOrganizationService(serviceId);
});

// ============================================
// 4C: Workers
// ============================================

/**
 * GET /trades/workers
 * List org's workers
 */
tradesRoutes.get('/workers', async (c: AppContext) => {
  const service = new WorkersService(c);
  return await service.getAll();
});

/**
 * GET /trades/workers/:id
 * Worker detail with trade assignments
 */
tradesRoutes.get('/workers/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new WorkersService(c);
  return await service.getById(id);
});

/**
 * POST /trades/workers
 * Create a worker
 */
tradesRoutes.post('/workers', validateSchema(createWorkerSchema), async (c: AppContext) => {
  const service = new WorkersService(c);
  return await service.create();
});

/**
 * PUT /trades/workers/:id
 * Update a worker
 */
tradesRoutes.put('/workers/:id', validateSchema(updateWorkerSchema), async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new WorkersService(c);
  return await service.update(id);
});

/**
 * DELETE /trades/workers/:id
 * Delete a worker
 */
tradesRoutes.delete('/workers/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new WorkersService(c);
  return await service.delete(id);
});

// ============================================
// 4D: Prompt Overrides
// ============================================

/**
 * GET /trades/prompts
 * List org's prompt overrides
 */
tradesRoutes.get('/prompts', async (c: AppContext) => {
  const service = new PromptsService(c);
  return await service.getOverrides();
});

/**
 * POST /trades/prompts
 * Create/update a prompt override
 */
tradesRoutes.post('/prompts', validateSchema(upsertPromptOverrideSchema), async (c: AppContext) => {
  const service = new PromptsService(c);
  return await service.upsertOverride();
});

/**
 * DELETE /trades/prompts/:id
 * Delete a prompt override
 */
tradesRoutes.delete('/prompts/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new PromptsService(c);
  return await service.deleteOverride(id);
});

export { tradesRoutes };
