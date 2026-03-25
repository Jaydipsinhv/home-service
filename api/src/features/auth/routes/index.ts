import { Hono } from 'hono';
import { validateSchema } from '../../../middleware/validation.js';
import { authMiddleware } from '../../../middleware/auth.js';
import { loginSchema, signupSchema } from '../schema/index.js';
import { LoginService } from '../service/login.js';
import { SignupService } from '../service/signup.js';
import { AuthRepository } from '../repository/index.js';
import { Env } from '../../../types/env';
import { Variables, AppContext } from '../../../types/context';

const authRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

/**
 * POST /auth/login
 * Login with email and password
 * Returns JWT token in X-Auth-Token header
 */
authRoutes.post('/login', validateSchema(loginSchema), async (c: AppContext) => {
  const loginService = new LoginService(c);
  return await loginService.execute();
});

/**
 * POST /auth/signup
 * Register a new user
 * Requires: organization_id, role, first_name, last_name, email, password
 * Returns JWT token in X-Auth-Token header
 */
authRoutes.post('/signup', validateSchema(signupSchema), async (c: AppContext) => {
  const signupService = new SignupService(c);
  return await signupService.execute();
});

/**
 * GET /auth/organizations
 * Get list of organizations for signup dropdown
 * Public endpoint - no auth required
 */
authRoutes.get('/organizations', async (c: AppContext) => {
  try {
    const authRepository = new AuthRepository(c);
    const organizations = await authRepository.getAllOrganizations();
    return c.json({
      success: true,
      organizations
    });
  } catch (error) {
    return c.json({
      success: false,
      error: 'Failed to fetch organizations'
    }, 500);
  }
});

/**
 * GET /auth/me
 * Get current user profile
 * Requires authentication
 */
authRoutes.get('/me', authMiddleware, async (c: AppContext) => {
  const user = c.get('user');
  return c.json({
    success: true,
    user: {
      id: user.userId,
      first_name: user.first_name,
      last_name: user.last_name,
      email: user.email,
      organization_id: user.organization_id,
      organization_name: user.organization_name,
      role_id: user.role_id,
      role_name: user.role_name,
      is_super_admin: user.is_super_admin,
      permissions: user.permissions
    }
  });
});

export { authRoutes };

