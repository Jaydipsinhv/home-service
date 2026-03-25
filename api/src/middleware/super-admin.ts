/**
 * Super admin check middleware
 * Use after authMiddleware to ensure user is a super admin
 */

import { AppContext } from '../types/context';

export const requireSuperAdmin = async (c: AppContext, next: () => Promise<void>) => {
  const user = c.get('user');

  if (!user) {
    return c.json({
      success: false,
      error: 'Authentication required'
    }, 401);
  }

  if (!user.is_super_admin) {
    return c.json({
      success: false,
      error: 'Super admin access required'
    }, 403);
  }

  await next();
};

/**
 * Org admin check middleware
 * Ensures user is an admin within their organization
 */
export const requireOrgAdmin = async (c: AppContext, next: () => Promise<void>) => {
  const user = c.get('user');

  if (!user) {
    return c.json({
      success: false,
      error: 'Authentication required'
    }, 401);
  }

  // Super admin can access everything
  if (user.is_super_admin) {
    await next();
    return;
  }

  // Check if user has admin role
  if (user.role_name !== 'Admin') {
    return c.json({
      success: false,
      error: 'Admin access required'
    }, 403);
  }

  await next();
};

