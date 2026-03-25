import { cors } from 'hono/cors';
import { Env } from '../types/env';
import { AppContext } from '../types/context';

/**
 * Get allowed origins from environment
 */
function getAllowedOrigins(env: Env): string[] {
  const originsString = env.ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:5173';
  return originsString.split(',').map(origin => origin.trim());
}

/**
 * CORS middleware configuration
 */
export const corsMiddleware = (env: Env) => {
  const allowedOrigins = getAllowedOrigins(env);

  return cors({
    origin: (origin) => {
      if (!origin) return allowedOrigins[0];
      if (allowedOrigins.includes(origin)) return origin;
      return null;
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Auth-Token'],
    exposeHeaders: ['X-Auth-Token'],
    credentials: true,
    maxAge: 3600
  });
};

/**
 * Security headers middleware
 */
export const securityHeaders = async (c: AppContext, next: () => Promise<void>) => {
  await next();

  // Security headers
  c.res.headers.set('X-Content-Type-Options', 'nosniff');
  c.res.headers.set('X-Frame-Options', 'DENY');
  c.res.headers.set('X-XSS-Protection', '1; mode=block');
  c.res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Cache control for API responses
  c.res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
};

