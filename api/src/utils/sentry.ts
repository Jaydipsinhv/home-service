/**
 * Sentry Integration for Cloudflare Workers
 *
 * Uses toucan-js — a lightweight Sentry client built for Workers.
 * Disabled when SENTRY_DSN is not set (development default).
 */

import { Toucan } from 'toucan-js';
import type { Env } from '../types/env.js';

// Phone pattern: 3-3-4 digits with optional separators
const PHONE_PATTERN = /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g;

// Fields that contain PII and should be fully redacted
const PII_FIELD_NAMES = new Set([
  'service_address', 'address', 'phone', 'phone_number',
  'customer_phone', 'phone_from', 'phone_to',
  'first_name', 'last_name', 'customer_first_name', 'customer_last_name',
  'full_name', 'customer_name'
]);

/**
 * Recursively scrub PII from an object before sending to Sentry.
 */
function scrubPII(obj: any): any {
  if (typeof obj === 'string') {
    return obj.replace(PHONE_PATTERN, '[PHONE_REDACTED]');
  }
  if (Array.isArray(obj)) {
    return obj.map(scrubPII);
  }
  if (obj && typeof obj === 'object') {
    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (PII_FIELD_NAMES.has(key)) {
        result[key] = '[PII_REDACTED]';
      } else {
        result[key] = scrubPII(value);
      }
    }
    return result;
  }
  return obj;
}

/**
 * Create a Sentry (Toucan) instance for the current request.
 * Returns null when SENTRY_DSN is not configured.
 */
export function createSentry(env: Env, request: Request): Toucan | null {
  if (!env.SENTRY_DSN) return null;

  return new Toucan({
    dsn: env.SENTRY_DSN,
    request,
    environment: env.ENVIRONMENT || 'development',
    beforeSend(event) {
      if (event.extra) event.extra = scrubPII(event.extra);
      if (event.contexts) event.contexts = scrubPII(event.contexts);
      if (event.breadcrumbs) {
        event.breadcrumbs = event.breadcrumbs.map((b: any) => ({
          ...b,
          data: b.data ? scrubPII(b.data) : b.data,
          message: b.message ? scrubPII(b.message) : b.message
        }));
      }
      return event;
    }
  });
}
