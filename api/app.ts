/**
 * API Final - Simplified Auth & Organization Management API
 *
 * Stack: Cloudflare Workers + Hono + D1
 *
 * Features:
 * - Super admin can create/manage organizations
 * - Users signup with organization selection and role choice
 * - Stateless JWT auth with header-based tokens
 * - Auto-refresh token on every request
 */

import { Hono } from 'hono';
import { corsMiddleware, securityHeaders } from './src/middleware/cors.js';
import { createSentry } from './src/utils/sentry.js';
import { authRoutes } from './src/features/auth/routes/index.js';
import { organizationsRoutes } from './src/features/organizations/routes/index.js';
import { usersRoutes } from './src/features/users/routes/index.js';
import { agentsRoutes } from './src/features/agents/routes/index.js';
import { entitiesRoutes } from './src/features/entities/routes/index.js';
import { widgetRoutes } from './src/features/widget/routes/index.js';
import { dashboardRoutes } from './src/features/dashboard/routes/index.js';
import { tradesRoutes } from './src/features/trades/routes/index.js';
import { Env } from './src/types/env';
import { Variables } from './src/types/context';
import { getTestPageHtml } from './src/features/widget/config/test-console.js';

// Import Durable Object for call sessions
import { CallSession } from './src/features/call-session/index.js';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

// ============================================================================
// MIDDLEWARE
// ============================================================================

// CORS - configured per environment (skip for widget routes - they handle their own CORS)
app.use('*', async (c, next) => {
  // Widget routes handle their own CORS (allow all origins)
  if (c.req.path.startsWith('/widget')) {
    return next();
  }
  const corsHandler = corsMiddleware(c.env);
  return corsHandler(c, next);
});

// Security headers
app.use('*', securityHeaders);

// Sentry error tracking — initializes per-request when SENTRY_DSN is set
app.use('*', async (c, next) => {
  const sentry = createSentry(c.env, c.req.raw);
  if (sentry) {
    c.set('sentry', sentry);
  }
  await next();
});

// ============================================================================
// ROUTES
// ============================================================================

// Health check
app.get('/', (c) => {
  return c.json({
    success: true,
    message: 'API Final is running',
    version: '1.0.0'
  });
});

// Test console - serves the voice agent test page (dev only)
app.get('/test', async (c) => {
  const host = new URL(c.req.url).origin;
  const html = getTestPageHtml(host);
  c.header('Content-Type', 'text/html');
  return c.body(html);
});

// Health check endpoint
app.get('/health', async (c) => {
  const checks: Record<string, string> = {};

  // D1 connectivity check
  try {
    await c.env.DB.prepare('SELECT 1').first();
    checks.database = 'ok';
  } catch {
    checks.database = 'error';
  }

  const allOk = Object.values(checks).every(v => v === 'ok');

  return c.json({
    success: allOk,
    status: allOk ? 'healthy' : 'degraded',
    checks,
    timestamp: new Date().toISOString(),
    environment: c.env.ENVIRONMENT || 'unknown'
  }, allOk ? 200 : 503);
});

// Auth routes (login, signup, organizations list, me)
app.route('/auth', authRoutes);

// Organization management (super admin only)
app.route('/organizations', organizationsRoutes);

// User management (org admin)
app.route('/users', usersRoutes);

// Agents management (authenticated users)
app.route('/agents', agentsRoutes);

// Entities management (authenticated users)
app.route('/entities', entitiesRoutes);

// Widget routes (public - no auth required)
app.route('/widget', widgetRoutes);

// Dashboard analytics (authenticated users)
app.route('/dashboard', dashboardRoutes);

// Trades management (catalog, org config, workers, prompts)
app.route('/trades', tradesRoutes);

// ============================================================================
// ERROR HANDLING
// ============================================================================

// 404 handler
app.notFound((c) => {
  return c.json({
    success: false,
    error: 'Not Found'
  }, 404);
});

// Global error handler
app.onError((err, c) => {
  console.error('Global error:', err);

  const sentry = c.get('sentry');
  if (sentry) {
    sentry.captureException(err);
  }

  return c.json({
    success: false,
    error: 'Internal Server Error'
  }, 500);
});

// ============================================================================
// EXPORT
// ============================================================================

export default app;

// Export Durable Object class for Cloudflare
export { CallSession };

