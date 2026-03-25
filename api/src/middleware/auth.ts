/**
 * JWT Authentication middleware with header-based tokens
 * Token comes from Authorization header, new token returned in X-Auth-Token
 */

import { validateToken, generateToken, setTokenHeader } from '../utils/jwt.js';
import { AppContext } from '../types/context';
import { UserPayload } from '../types/auth';

export const authMiddleware = async (c: AppContext, next: () => Promise<void>) => {
  try {
    // Validate token from Authorization header
    const tokenValidation = await validateToken(c.req.raw, c.env.JWT_SECRET, c.env);

    if (!tokenValidation.isValid) {
      return c.json({
        success: false,
        error: 'Authentication required - please login'
      }, 401);
    }

    const user = tokenValidation.user as UserPayload;

    // Set user in context for downstream handlers
    c.set('user', user);

    // Continue to the route handler
    await next();

    // After route handler, generate new token with fresh expiry (auto-refresh)
    // This ensures token stays valid as long as user is active
    const newTokenPayload: UserPayload = {
      userId: user.userId,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      organization_id: user.organization_id,
      organization_name: user.organization_name,
      role_id: user.role_id,
      role_name: user.role_name,
      is_super_admin: user.is_super_admin,
      permissions: user.permissions
    };

    const newToken = await generateToken(newTokenPayload, c.env.JWT_SECRET, c.env);
    setTokenHeader(c.res, newToken);

  } catch (_error) {
    return c.json({
      success: false,
      error: 'Invalid or expired token'
    }, 401);
  }
};

/**
 * Get current user from context
 */
export const getCurrentUser = (c: AppContext): UserPayload => {
  return c.get('user');
};

