import { Hono } from 'hono';
import { authMiddleware } from '../../../middleware/auth.js';
import { validateSchema } from '../../../middleware/validation.js';
import { createAgentSchema, updateAgentSchema } from '../schema/index.js';
import { AgentsService } from '../service/index.js';
import { Env } from '../../../types/env';
import { Variables, AppContext } from '../../../types/context';
import { validateId } from '../../../utils/validation.js';

const agentsRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// All routes require authentication
agentsRoutes.use('*', authMiddleware);

/**
 * GET /agents
 * Get all agents for current organization
 */
agentsRoutes.get('/', async (c: AppContext) => {
  const service = new AgentsService(c);
  return await service.getAll();
});

/**
 * GET /agents/:id
 * Get agent by ID
 */
agentsRoutes.get('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new AgentsService(c);
  return await service.getById(id);
});

/**
 * POST /agents
 * Create a new agent
 */
agentsRoutes.post('/', validateSchema(createAgentSchema), async (c: AppContext) => {
  const service = new AgentsService(c);
  return await service.create();
});

/**
 * PUT /agents/:id
 * Update agent
 */
agentsRoutes.put('/:id', validateSchema(updateAgentSchema), async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new AgentsService(c);
  return await service.update(id);
});

/**
 * DELETE /agents/:id
 * Delete agent
 */
agentsRoutes.delete('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new AgentsService(c);
  return await service.delete(id);
});

export { agentsRoutes };

