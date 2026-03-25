import { Hono } from 'hono';
import { authMiddleware } from '../../../middleware/auth.js';
import { requireSuperAdmin } from '../../../middleware/super-admin.js';
import { validateSchema } from '../../../middleware/validation.js';
import { createOrganizationSchema, updateOrganizationSchema } from '../schema/index.js';
import { OrganizationsService } from '../service/index.js';
import { Env } from '../../../types/env';
import { Variables, AppContext } from '../../../types/context';
import { validateId } from '../../../utils/validation.js';

const organizationsRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// All routes require super admin
organizationsRoutes.use('*', authMiddleware);
organizationsRoutes.use('*', requireSuperAdmin);

/**
 * GET /organizations
 * Get all organizations (super admin only)
 */
organizationsRoutes.get('/', async (c: AppContext) => {
  const service = new OrganizationsService(c);
  return await service.getAll();
});

/**
 * GET /organizations/:id
 * Get organization by ID (super admin only)
 */
organizationsRoutes.get('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new OrganizationsService(c);
  return await service.getById(id);
});

/**
 * POST /organizations
 * Create a new organization (super admin only)
 */
organizationsRoutes.post('/', validateSchema(createOrganizationSchema), async (c: AppContext) => {
  const service = new OrganizationsService(c);
  return await service.create();
});

/**
 * PUT /organizations/:id
 * Update organization (super admin only)
 */
organizationsRoutes.put('/:id', validateSchema(updateOrganizationSchema), async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new OrganizationsService(c);
  return await service.update(id);
});

/**
 * DELETE /organizations/:id
 * Delete organization (super admin only)
 */
organizationsRoutes.delete('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new OrganizationsService(c);
  return await service.delete(id);
});

export { organizationsRoutes };

