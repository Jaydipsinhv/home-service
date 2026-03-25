import { Hono } from 'hono';
import { authMiddleware } from '../../../middleware/auth.js';
import { DashboardService } from '../service/index.js';
import { Env } from '../../../types/env';
import { Variables, AppContext } from '../../../types/context';

const dashboardRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// All dashboard routes require authentication
dashboardRoutes.use('*', authMiddleware);

/**
 * GET /dashboard/overview
 * Summary cards: today live counters + period aggregates
 * Query: ?period=30d|7d|90d|today  &startDate=YYYY-MM-DD  &endDate=YYYY-MM-DD  &entityId=1
 */
dashboardRoutes.get('/overview', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getOverview();
});

/**
 * GET /dashboard/roi
 * ROI & savings calculator: AI cost vs human receptionist cost
 * Query: ?period=30d  &entityId=1  &humanCostPerCall=8.50  &humanCostPerHour=22
 */
dashboardRoutes.get('/roi', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getROI();
});

/**
 * GET /dashboard/summary
 * Investor pitch KPI summary: volume, performance, cost, quality with period-over-period deltas
 * Query: ?period=30d  &entityId=1  &humanCostPerCall=8.50
 */
dashboardRoutes.get('/summary', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getSummary();
});

/**
 * GET /dashboard/calls
 * Call analytics: by status, by type, by entity, volume trend, peak hours, duration distribution
 * Query: ?period=30d  &entityId=1  &startDate=...  &endDate=...
 */
dashboardRoutes.get('/calls', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getCalls();
});

/**
 * GET /dashboard/calls/recent
 * Paginated list of recent calls
 * Query: ?page=1  &limit=20  &status=completed  &entityId=1  &period=30d
 * IMPORTANT: Must be registered BEFORE /calls/:id to avoid route conflict
 */
dashboardRoutes.get('/calls/recent', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getRecentCalls();
});

/**
 * GET /dashboard/calls/:id/audio
 * Stream call audio from R2 storage
 * Query: ?type=combined|user|ai (default: combined)
 * IMPORTANT: Must be registered BEFORE /calls/:id to avoid route conflict
 */
dashboardRoutes.get('/calls/:id/audio', async (c: AppContext) => {
  const id = parseInt(c.req.param('id'), 10);
  if (isNaN(id)) {
    return c.json({ success: false, error: 'Invalid call ID' }, 400);
  }
  const service = new DashboardService(c);
  return await service.getCallAudio(id);
});

/**
 * GET /dashboard/calls/:id/transcript
 * Retrieve call transcript from R2 storage
 * IMPORTANT: Must be registered BEFORE /calls/:id to avoid route conflict
 */
dashboardRoutes.get('/calls/:id/transcript', async (c: AppContext) => {
  const id = parseInt(c.req.param('id'), 10);
  if (isNaN(id)) {
    return c.json({ success: false, error: 'Invalid call ID' }, 400);
  }
  const service = new DashboardService(c);
  return await service.getCallTranscript(id);
});

/**
 * GET /dashboard/calls/:id
 * Single call detail with events, captured data, cost breakdown
 */
dashboardRoutes.get('/calls/:id', async (c: AppContext) => {
  const id = parseInt(c.req.param('id'), 10);
  if (isNaN(id)) {
    return c.json({ success: false, error: 'Invalid call ID' }, 400);
  }
  const service = new DashboardService(c);
  return await service.getCallDetail(id);
});

/**
 * GET /dashboard/entities/compare
 * Side-by-side entity performance comparison
 * Query: ?period=30d  &startDate=...  &endDate=...
 */
dashboardRoutes.get('/entities/compare', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getEntityComparison();
});

/**
 * GET /dashboard/jobs
 * Job analytics: by status, conversion rate, service types, booking trend
 * Query: ?period=30d  &startDate=...  &endDate=...
 */
dashboardRoutes.get('/jobs', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getJobs();
});

/**
 * GET /dashboard/jobs/recent
 * Paginated list of recent jobs
 * Query: ?page=1  &limit=20  &status=scheduled  &period=30d
 */
dashboardRoutes.get('/jobs/recent', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getRecentJobs();
});

/**
 * GET /dashboard/funnel
 * Conversion funnel: booking funnel stages, step abandonment, cost-per-booking,
 * escalation stats, end-call reasons, field friction analysis
 * Query: ?period=30d  &entityId=1  &startDate=...  &endDate=...
 */
dashboardRoutes.get('/funnel', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getFunnel();
});

/**
 * GET /dashboard/failures
 * Failure analytics: success/failure trend, failure breakdown, failed calls list
 * Chart-friendly: daily success vs failure, failure reasons pie, success rate by call type
 * Query: ?period=30d  &entityId=1  &callType=web  &page=1  &limit=20
 */
dashboardRoutes.get('/failures', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getFailures();
});

/**
 * GET /dashboard/costs
 * Cost analytics: totals, breakdown (openai/transcript/outcome), per-call avg, daily trend
 * Query: ?period=30d  &entityId=1  &startDate=...  &endDate=...
 */
dashboardRoutes.get('/costs', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getCosts();
});

/**
 * GET /dashboard/quality
 * Quality metrics: intent distribution, service types, avg turns, error rate
 * Query: ?period=30d  &entityId=1  &startDate=...  &endDate=...
 */
dashboardRoutes.get('/quality', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getQuality();
});

/**
 * GET /dashboard/performance
 * Agent performance: response latency, barge-in rates, reliability metrics
 * Query: ?period=30d  &entityId=1  &startDate=...  &endDate=...
 */
dashboardRoutes.get('/performance', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getPerformance();
});

/**
 * GET /dashboard/errors
 * Error analytics: summary, trend by provider, breakdown, affected conversations
 * Query: ?period=30d  &entityId=1  &page=1  &limit=20
 */
dashboardRoutes.get('/errors', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.getErrors();
});

/**
 * GET /dashboard/export/calls
 * Download calls as CSV
 * Query: ?period=30d  &entityId=1  &callType=web  &limit=1000
 */
dashboardRoutes.get('/export/calls', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.exportCalls();
});

/**
 * GET /dashboard/export/jobs
 * Download jobs as CSV
 * Query: ?period=30d  &status=scheduled  &limit=1000
 */
dashboardRoutes.get('/export/jobs', async (c: AppContext) => {
  const service = new DashboardService(c);
  return await service.exportJobs();
});

export { dashboardRoutes };
