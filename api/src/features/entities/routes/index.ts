import { Hono } from 'hono';
import { authMiddleware } from '../../../middleware/auth.js';
import { validateSchema } from '../../../middleware/validation.js';
import { createEntitySchema, updateEntitySchema } from '../schema/index.js';
import { EntitiesService } from '../service/index.js';
import { Env } from '../../../types/env';
import { Variables, AppContext } from '../../../types/context';
import { validateId } from '../../../utils/validation.js';

const entitiesRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// All routes require authentication
entitiesRoutes.use('*', authMiddleware);

/**
 * GET /entities
 * Get all entities for current organization
 */
entitiesRoutes.get('/', async (c: AppContext) => {
  const service = new EntitiesService(c);
  return await service.getAll();
});

/**
 * GET /entities/:id
 * Get entity by ID
 */
entitiesRoutes.get('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new EntitiesService(c);
  return await service.getById(id);
});

/**
 * POST /entities
 * Create a new entity
 */
entitiesRoutes.post('/', validateSchema(createEntitySchema), async (c: AppContext) => {
  const service = new EntitiesService(c);
  return await service.create();
});

/**
 * PUT /entities/:id
 * Update entity
 */
entitiesRoutes.put('/:id', validateSchema(updateEntitySchema), async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new EntitiesService(c);
  return await service.update(id);
});

/**
 * POST /entities/:id/regenerate-keys
 * Regenerate public/secret keys for web entity
 */
entitiesRoutes.post('/:id/regenerate-keys', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new EntitiesService(c);
  return await service.regenerateKeys(id);
});

/**
 * DELETE /entities/:id
 * Delete entity
 */
entitiesRoutes.delete('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new EntitiesService(c);
  return await service.delete(id);
});

export { entitiesRoutes };

