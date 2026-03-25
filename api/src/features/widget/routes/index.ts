import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createLogger } from '../../../utils/logger.js';
import { WidgetService } from '../service/index.js';
import { getLoaderScript } from '../config/widget-loader.script.js';
import { getWidgetScript } from '../config/widget-main.script.js';
import { getAudioProcessorScript } from '../config/widget-audio-processor.script.js';
import { Env } from '../../../types/env';
import { Context } from 'hono';

const FILE = 'features/widget/routes/index.ts';
const logger = createLogger(FILE);

/**
 * Map caller's region to a Durable Object locationHint.
 * Places the DO near the caller for lowest WebSocket latency.
 * Only affects FIRST get() for a given DO ID — subsequent calls use the pinned location.
 */
function getLocationHint(request: Request): DurableObjectLocationHint {
  const cf = (request as any).cf;
  const continent = cf?.continent as string | undefined;
  const country = cf?.country as string | undefined;

  if (!continent) return 'enam'; // Default: US East

  switch (continent) {
    case 'NA':
      return 'enam';
    case 'SA':
      return 'enam'; // No SA DO spawning — routes to nearest
    case 'EU': {
      const western = ['GB', 'FR', 'ES', 'PT', 'IE', 'BE', 'NL', 'DE', 'CH', 'IT', 'AT', 'DK', 'SE', 'NO', 'FI'];
      return country && western.includes(country) ? 'weur' : 'eeur';
    }
    case 'AS':
      return 'apac';
    case 'OC':
      return 'oc';
    case 'AF':
      return 'weur'; // No AF DO spawning — route to Europe
    default:
      return 'enam';
  }
}

const widgetRoutes = new Hono<{ Bindings: Env }>();

// Enable CORS for all widget routes
widgetRoutes.use('*', cors({
  origin: '*', // Allow all origins (we validate manually per entity)
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Origin'],
  exposeHeaders: ['Content-Length'],
  maxAge: 86400 // 24 hours
}));

/**
 * GET /widget/loader.js
 * Returns the widget loader script
 */
widgetRoutes.get('/loader.js', async (c: Context<{ Bindings: Env }>) => {
  const host = new URL(c.req.url).origin;
  const loaderScript = getLoaderScript(host);

  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'public, max-age=3600'); // Cache for 1 hour
  c.header('Cross-Origin-Resource-Policy', 'cross-origin'); // Allow cross-origin loading

  return c.body(loaderScript);
});

/**
 * GET /widget/widget.js
 * Returns the main widget JavaScript bundle
 */
widgetRoutes.get('/widget.js', async (c: Context<{ Bindings: Env }>) => {
  const widgetScript = getWidgetScript();

  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'public, max-age=3600');
  c.header('Cross-Origin-Resource-Policy', 'cross-origin');

  return c.body(widgetScript);
});

/**
 * GET /widget/audio-processor.js
 * Returns the AudioWorklet processor for PCM16 conversion
 */
widgetRoutes.get('/audio-processor.js', async (c: Context<{ Bindings: Env }>) => {
  const processorScript = getAudioProcessorScript();

  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'public, max-age=86400');
  c.header('Cross-Origin-Resource-Policy', 'cross-origin');

  return c.body(processorScript);
});

/**
 * GET /widget/config/:publicKey
 * Get public widget configuration
 */
widgetRoutes.get('/config/:publicKey', async (c: Context<{ Bindings: Env }>) => {
  try {
    const publicKey = c.req.param('publicKey');

    const widgetService = new WidgetService(c.env);
    const entity = await widgetService.getByPublicKey(publicKey);

    if (!entity) {
      return c.json({ error: 'Widget not found or disabled' }, 404);
    }

    // Return public config only (no sensitive data)
    const publicConfig = widgetService.getPublicConfig(entity);

    logger.info('GET /config/:publicKey', 'Widget config retrieved', { publicKey });

    return c.json(publicConfig);

  } catch (error) {
    logger.error('GET /config/:publicKey', error as Error, { message: 'Failed to get widget config' });
    return c.json({ error: 'Failed to get widget config' }, 500);
  }
});

/**
 * POST /widget/session/:publicKey
 * Create a call session for widget
 * Validates origin and returns WebSocket connection details
 */
widgetRoutes.post('/session/:publicKey', async (c: Context<{ Bindings: Env }>) => {
  try {
    const publicKey = c.req.param('publicKey');
    const origin = c.req.header('Origin') || c.req.header('Referer') || '';

    const widgetService = new WidgetService(c.env);
    const entity = await widgetService.getByPublicKey(publicKey);

    if (!entity) {
      return c.json({ error: 'Widget not found or disabled' }, 404);
    }

    // Validate the request (origin, status, etc.)
    const validation = widgetService.validateWidgetRequest(entity, origin);
    if (!validation.valid) {
      return c.json({ error: validation.error }, 403);
    }

    // Generate session ID
    const sessionId = crypto.randomUUID();

    // Build WebSocket URL
    const host = new URL(c.req.url).origin;
    const wsProtocol = host.startsWith('https') ? 'wss' : 'ws';
    const wsHost = host.replace(/^https?/, wsProtocol);
    const wsUrl = `${wsHost}/widget/ws/${sessionId}?entityId=${entity.id}&organizationId=${entity.organization_id}`;

    logger.info('POST /session/:publicKey', 'Session created', { publicKey, sessionId, entityId: entity.id });

    return c.json({
      success: true,
      sessionId: sessionId,
      entityId: entity.id,
      entityName: entity.name,
      wsUrl: wsUrl
    });

  } catch (error) {
    logger.error('POST /session/:publicKey', error as Error, { message: 'Failed to create widget session' });
    return c.json({ error: 'Failed to create session' }, 500);
  }
});

/**
 * WebSocket /widget/ws/:sessionId
 * WebSocket endpoint for call sessions
 * Connects to CallSession Durable Object
 */
widgetRoutes.get('/ws/:sessionId', async (c: Context<{ Bindings: Env }>) => {
  const upgradeHeader = c.req.header('Upgrade');
  if (upgradeHeader !== 'websocket') {
    return c.text('Expected WebSocket', 426);
  }

  const sessionId = c.req.param('sessionId');
  const entityId = c.req.query('entityId');
  const organizationId = c.req.query('organizationId');

  if (!entityId) {
    return c.text('Missing entityId', 400);
  }

  // Get Durable Object by session ID with location hint
  // DOs are pinned to a single datacenter — place near the caller for lowest latency
  const doId = c.env.CALL_SESSION.idFromName(sessionId);
  const locationHint = getLocationHint(c.req.raw);
  const stub = c.env.CALL_SESSION.get(doId, { locationHint });

  // Build URL with query params for the DO
  const url = new URL(c.req.url);
  url.searchParams.set('entityId', entityId);
  url.searchParams.set('organizationId', organizationId || '');

  // Pass caller's timezone (from Cloudflare cf object) for time-of-day greeting
  const callerTimezone = (c.req.raw as any).cf?.timezone as string | undefined;
  if (callerTimezone) {
    url.searchParams.set('callerTimezone', callerTimezone);
  }

  // Forward WebSocket upgrade to Durable Object
  return stub.fetch(url.toString(), c.req.raw);
});

export { widgetRoutes };

