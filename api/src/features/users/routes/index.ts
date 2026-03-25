import { Hono } from 'hono';
import { authMiddleware } from '../../../middleware/auth.js';
import { requireOrgAdmin } from '../../../middleware/super-admin.js';
import { validateSchema } from '../../../middleware/validation.js';
import { updateUserRoleSchema, updateUserStatusSchema } from '../schema/index.js';
import { UsersService } from '../service/index.js';
import { Env } from '../../../types/env';
import { Variables, AppContext } from '../../../types/context';
import { validateId } from '../../../utils/validation.js';

const usersRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// All routes require authentication and org admin access
usersRoutes.use('*', authMiddleware);
usersRoutes.use('*', requireOrgAdmin);

/**
 * GET /users
 * Get all users in current organization
 */
usersRoutes.get('/', async (c: AppContext) => {
  const service = new UsersService(c);
  return await service.getAll();
});

/**
 * GET /users/:id
 * Get user by ID
 */
usersRoutes.get('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new UsersService(c);
  return await service.getById(id);
});

/**
 * PUT /users/:id/role
 * Update user role
 */
usersRoutes.put('/:id/role', validateSchema(updateUserRoleSchema), async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new UsersService(c);
  return await service.updateRole(id);
});

/**
 * PUT /users/:id/status
 * Update user status (active/inactive)
 */
usersRoutes.put('/:id/status', validateSchema(updateUserStatusSchema), async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new UsersService(c);
  return await service.updateStatus(id);
});

/**
 * DELETE /users/:id
 * Delete user
 */
usersRoutes.delete('/:id', async (c: AppContext) => {
  const id = validateId(c, 'id');
  const service = new UsersService(c);
  return await service.delete(id);
});

export { usersRoutes };

