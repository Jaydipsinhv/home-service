import { BaseService } from '../../../shared/base/base.service.js';
import { DashboardRepository } from '../repository/index.js';
import { createLogger } from '../../../utils/logger.js';
import { AppContext } from '../../../types/context';

const FILE = 'features/dashboard/service/index.ts';
const logger = createLogger(FILE);

// ============================================
// Helpers
// ============================================

/**
 * Convert a period string to a date range.
 */
function periodToDateRange(period: string): { startDate: string; endDate: string } {
  const now = new Date();
  const endDate = now.toISOString().split('T')[0];

  let daysBack = 30;
  switch (period) {
    case 'today':
      return { startDate: endDate, endDate };
    case '7d':
      daysBack = 7;
      break;
    case '30d':
      daysBack = 30;
      break;
    case '90d':
      daysBack = 90;
      break;
  }

  const start = new Date(now);
  start.setDate(start.getDate() - daysBack);
  const startDate = start.toISOString().split('T')[0];
  return { startDate, endDate };
}

/**
 * Mask customer name: "John Smith" → "John S."
 */
function maskCustomerName(firstName: string, lastName: string): string {
  if (!firstName) return 'Unknown';
  const initial = lastName ? `${lastName.charAt(0)}.` : '';
  return `${firstName} ${initial}`.trim();
}

/**
 * Mask phone: "1234567890" → "***-***-90"
 */
function maskPhone(phone: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `***-***-${digits.slice(-2)}`;
}

/**
 * Mask DOB: "1990-05-26" → "****-**-26"
 */
function maskDOB(dob: string): string {
  if (!dob) return '';
  const parts = dob.split('-');
  if (parts.length === 3) return `****-**-${parts[2]}`;
  return '****-**-**';
}

/**
 * Safely parse JSON from a TEXT column.
 */
function safeJsonParse(text: string | null): any {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Add percentage to distribution items.
 */
function withPercentages<T extends { count: number }>(items: T[]): (T & { percentage: number })[] {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  if (total === 0) return items.map(item => ({ ...item, percentage: 0 }));
  return items.map(item => ({
    ...item,
    percentage: Math.round((item.count / total) * 1000) / 10
  }));
}

/**
 * Round a number to 2 decimal places.
 */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Compute the previous equivalent period for comparison.
 * e.g. if current is 7d (Jan 8 → Jan 14), previous is Jan 1 → Jan 7.
 */
function computePreviousPeriod(startDate: string, endDate: string): { startDate: string; endDate: string } {
  const start = new Date(startDate + 'T00:00:00Z');
  const end = new Date(endDate + 'T00:00:00Z');
  const durationMs = end.getTime() - start.getTime();
  const prevEnd = new Date(start.getTime() - 86400000); // day before current start
  const prevStart = new Date(prevEnd.getTime() - durationMs);
  return {
    startDate: prevStart.toISOString().split('T')[0],
    endDate: prevEnd.toISOString().split('T')[0]
  };
}

/**
 * Compute a delta metric between current and previous values.
 */
function computeDelta(current: number, previous: number): { value: number; percentage: number; direction: 'up' | 'down' | 'flat' } {
  const value = round2(current - previous);
  const percentage = previous > 0 ? round2(((current - previous) / previous) * 100) : (current > 0 ? 100 : 0);
  const direction = value > 0 ? 'up' as const : value < 0 ? 'down' as const : 'flat' as const;
  return { value, percentage, direction };
}

/**
 * Compute a weighted quality score (0-100) from call stats.
 * Weights: completion 30%, no-escalation 20%, low-error 20%, booking conversion 20%, efficiency 10%
 */
function computeQualityScore(stats: {
  totalCalls: number;
  completedCalls: number;
  bookedCalls: number;
  bookIntentCalls?: number;
  escalationRate: number;
  errorRate: number;
  avgTurnsPerCall: number;
}): { overall: number; completionRate: number; noEscalationRate: number; lowErrorRate: number; bookingConversion: number; efficiency: number } {
  if (stats.totalCalls === 0) {
    return { overall: 0, completionRate: 0, noEscalationRate: 0, lowErrorRate: 0, bookingConversion: 0, efficiency: 0 };
  }

  // Completion rate: completed / total → 0-100
  const completionRate = Math.min(100, (stats.completedCalls / stats.totalCalls) * 100);

  // No-escalation rate: (1 - escalation_rate) → 0-100
  const noEscalationRate = Math.max(0, Math.min(100, (1 - stats.escalationRate / 100) * 100));

  // Low-error rate: (1 - error_rate) → 0-100
  const lowErrorRate = Math.max(0, Math.min(100, (1 - stats.errorRate / 100) * 100));

  // Booking conversion: normalized so 30%+ conversion = 100
  // Use book_intent_calls as denominator when available (intent-aware conversion)
  const conversionDenominator = stats.bookIntentCalls ?? stats.totalCalls;
  const rawConversion = conversionDenominator > 0 ? (stats.bookedCalls / conversionDenominator) * 100 : 0;
  const bookingConversion = Math.min(100, (rawConversion / 30) * 100);

  // Efficiency: avg turns (5 = 100, 15+ = 0, linear between)
  const turns = stats.avgTurnsPerCall;
  const efficiency = turns <= 5 ? 100 : turns >= 15 ? 0 : Math.round(((15 - turns) / 10) * 100);

  // Weighted composite
  const overall = Math.round(
    completionRate * 0.30 +
    noEscalationRate * 0.20 +
    lowErrorRate * 0.20 +
    bookingConversion * 0.20 +
    efficiency * 0.10
  );

  return {
    overall: Math.min(100, overall),
    completionRate: Math.round(completionRate),
    noEscalationRate: Math.round(noEscalationRate),
    lowErrorRate: Math.round(lowErrorRate),
    bookingConversion: Math.round(bookingConversion),
    efficiency: Math.round(efficiency)
  };
}

/**
 * Build a CSV string from headers and rows with proper escaping.
 */
function buildCSV(headers: string[], rows: Record<string, any>[], keys: string[]): string {
  const escapeCell = (val: any): string => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines: string[] = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(keys.map(key => escapeCell(row[key])).join(','));
  }
  return lines.join('\r\n');
}

// ============================================
// Dashboard Service
// ============================================

export class DashboardService extends BaseService {
  private repository: DashboardRepository;

  constructor(context: AppContext) {
    super(context);
    this.repository = new DashboardRepository(context);
  }

  /**
   * Extract common query params from the request context.
   */
  private getQueryParams(): { startDate: string; endDate: string; entityId?: number; callType?: string; period: string } {
    const url = new URL(this.context.req.url);
    const period = url.searchParams.get('period') || '30d';
    const customStart = url.searchParams.get('startDate');
    const customEnd = url.searchParams.get('endDate');
    const entityIdStr = url.searchParams.get('entityId');
    const callType = url.searchParams.get('callType') || undefined; // web, inbound, outbound

    let dateRange: { startDate: string; endDate: string };
    if (customStart && customEnd) {
      dateRange = { startDate: customStart, endDate: customEnd };
    } else {
      dateRange = periodToDateRange(period);
    }

    return {
      ...dateRange,
      entityId: entityIdStr ? parseInt(entityIdStr, 10) : undefined,
      callType,
      period
    };
  }

  /**
   * Extract pagination params from the request context.
   */
  private getPaginationParams(): { page: number; limit: number; status?: string } {
    const url = new URL(this.context.req.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10)));
    const status = url.searchParams.get('status') || undefined;
    return { page, limit, status };
  }

  // ============================================
  // GET /dashboard/overview
  // ============================================

  async getOverview(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId, period } = this.getQueryParams();
      const prev = computePreviousPeriod(startDate, endDate);

      // Parallel queries for today + period + previous period
      const [
        todayCallStats, todayJobCount,
        periodCallStats, periodJobCount, activeEntities, outcomeDistribution, costPerBookingData,
        prevCallStats, prevJobCount, prevCostPerBookingData
      ] = await Promise.all([
        this.repository.getTodayCallStats(orgId),
        this.repository.getTodayJobCount(orgId),
        this.repository.getCallStats(orgId, startDate, endDate, entityId),
        this.repository.getJobCount(orgId, startDate, endDate),
        this.repository.getActiveEntityCount(orgId, startDate, endDate),
        this.repository.getCallOutcomeDistribution(orgId, startDate, endDate, entityId),
        this.repository.getCostPerSuccessfulBooking(orgId, startDate, endDate, entityId),
        // Previous period queries for comparison
        this.repository.getCallStats(orgId, prev.startDate, prev.endDate, entityId),
        this.repository.getJobCount(orgId, prev.startDate, prev.endDate),
        this.repository.getCostPerSuccessfulBooking(orgId, prev.startDate, prev.endDate, entityId)
      ]);

      const periodTotal = periodCallStats?.total_calls || 0;
      const periodCompleted = periodCallStats?.completed_calls || 0;
      const periodBooked = periodCallStats?.booked_calls || 0;
      const bookIntentCalls = periodCallStats?.book_intent_calls || 0;
      const cancelIntentCalls = periodCallStats?.cancel_intent_calls || 0;
      const rescheduleIntentCalls = periodCallStats?.reschedule_intent_calls || 0;
      const checkIntentCalls = periodCallStats?.check_intent_calls || 0;
      const successfulCancels = periodCallStats?.successful_cancels || 0;
      const successfulReschedules = periodCallStats?.successful_reschedules || 0;
      const successfulChecks = periodCallStats?.successful_checks || 0;
      const periodSuccessRate = periodTotal > 0 ? round2((periodCompleted / periodTotal) * 100) : 0;
      const periodConversionRate = bookIntentCalls > 0 ? round2((periodBooked / bookIntentCalls) * 100) : 0;
      const periodAvgDuration = Math.round(periodCallStats?.avg_duration || 0);
      const periodTotalCost = round2(periodCallStats?.total_cost || 0);
      const periodCostPerCall = periodTotal > 0 ? round2(periodTotalCost / periodTotal) : 0;
      const periodCostPerBooking = round2(costPerBookingData?.cost_per_booking || 0);

      // Previous period values for delta computation
      const prevTotal = prevCallStats?.total_calls || 0;
      const prevCompleted = prevCallStats?.completed_calls || 0;
      const prevBooked = prevCallStats?.booked_calls || 0;
      const prevBookIntentCalls = prevCallStats?.book_intent_calls || 0;
      const prevSuccessRate = prevTotal > 0 ? round2((prevCompleted / prevTotal) * 100) : 0;
      const prevConversionRate = prevBookIntentCalls > 0 ? round2((prevBooked / prevBookIntentCalls) * 100) : 0;
      const prevAvgDuration = Math.round(prevCallStats?.avg_duration || 0);
      const prevTotalCost = round2(prevCallStats?.total_cost || 0);
      const prevCostPerCall = prevTotal > 0 ? round2(prevTotalCost / prevTotal) : 0;
      const prevCostPerBooking = round2(prevCostPerBookingData?.cost_per_booking || 0);

      return this.successResponse({
        overview: {
          today: {
            totalCalls: todayCallStats?.total_calls || 0,
            completedCalls: todayCallStats?.completed_calls || 0,
            bookedCalls: todayCallStats?.booked_calls || 0,
            avgDurationSeconds: Math.round(todayCallStats?.avg_duration || 0),
            totalCost: round2(todayCallStats?.total_cost || 0),
            jobsBooked: todayJobCount,
            bookIntentCalls: todayCallStats?.book_intent_calls || 0,
            cancelIntentCalls: todayCallStats?.cancel_intent_calls || 0,
            rescheduleIntentCalls: todayCallStats?.reschedule_intent_calls || 0,
            successfulCancels: todayCallStats?.successful_cancels || 0,
            successfulReschedules: todayCallStats?.successful_reschedules || 0,
          },
          period: {
            label: period,
            totalCalls: periodTotal,
            completedCalls: periodCompleted,
            bookedCalls: periodBooked,
            abandonedCalls: periodCallStats?.abandoned_calls || 0,
            escalatedCalls: periodCallStats?.escalated_calls || 0,
            successRate: periodSuccessRate,
            avgDurationSeconds: periodAvgDuration,
            totalCost: periodTotalCost,
            costPerCall: periodCostPerCall,
            costPerBooking: periodCostPerBooking,
            jobsBooked: periodJobCount,
            conversionRate: periodConversionRate,
            activeEntities,
            outcomeBreakdown: withPercentages(
              (outcomeDistribution || []).map((row: any) => ({
                outcome: row.outcome,
                count: row.count
              }))
            ),
            intentBreakdown: {
              book: { total: bookIntentCalls, succeeded: periodBooked },
              cancel: { total: cancelIntentCalls, succeeded: successfulCancels },
              reschedule: { total: rescheduleIntentCalls, succeeded: successfulReschedules },
              check: { total: checkIntentCalls, succeeded: successfulChecks },
            },
          },
          change: {
            totalCalls: computeDelta(periodTotal, prevTotal),
            completedCalls: computeDelta(periodCompleted, prevCompleted),
            bookedCalls: computeDelta(periodBooked, prevBooked),
            successRate: computeDelta(periodSuccessRate, prevSuccessRate),
            conversionRate: computeDelta(periodConversionRate, prevConversionRate),
            avgDurationSeconds: computeDelta(periodAvgDuration, prevAvgDuration),
            totalCost: computeDelta(periodTotalCost, prevTotalCost),
            costPerCall: computeDelta(periodCostPerCall, prevCostPerCall),
            costPerBooking: computeDelta(periodCostPerBooking, prevCostPerBooking)
          },
          previousPeriod: {
            startDate: prev.startDate,
            endDate: prev.endDate
          }
        }
      });
    } catch (error) {
      logger.error('getOverview', error as Error);
      return this.errorResponse('Failed to fetch overview');
    }
  }

  // ============================================
  // GET /dashboard/calls
  // ============================================

  async getCalls(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId, callType } = this.getQueryParams();

      const [
        byStatus, byType, byEntity, volumeOverTime, peakHours,
        durationDistribution, successFailureTrend, avgDurationByType,
        durationByIntent, durationByOutcome, successByHour, successByDayOfWeek
      ] = await Promise.all([
        this.repository.getCallsByStatus(orgId, startDate, endDate, entityId),
        this.repository.getCallsByType(orgId, startDate, endDate, entityId),
        this.repository.getCallsByEntity(orgId, startDate, endDate),
        this.repository.getCallVolumeTrend(orgId, startDate, endDate, entityId),
        this.repository.getPeakHours(orgId, startDate, endDate, entityId),
        this.repository.getDurationDistribution(orgId, startDate, endDate, entityId),
        this.repository.getSuccessFailureTrend(orgId, startDate, endDate, entityId, callType),
        this.repository.getAvgDurationByCallType(orgId, startDate, endDate),
        this.repository.getDurationByIntent(orgId, startDate, endDate, entityId),
        this.repository.getDurationByOutcome(orgId, startDate, endDate, entityId),
        this.repository.getSuccessRateByHour(orgId, startDate, endDate, entityId),
        this.repository.getSuccessRateByDayOfWeek(orgId, startDate, endDate, entityId)
      ]);

      return this.successResponse({
        calls: {
          byStatus: withPercentages(byStatus || []),
          byType: withPercentages(byType || []),
          byEntity: (byEntity || []).map((row: any) => ({
            entityId: row.entity_id,
            entityName: row.entity_name || 'Unknown',
            count: row.count
          })),
          volumeOverTime: volumeOverTime || [],
          // Chart: success vs failure daily trend (stacked bar / area chart)
          successFailureTrend: (successFailureTrend || []).map((row: any) => ({
            date: row.date,
            total: row.total,
            successful: row.successful,
            failed: row.failed,
            successRate: row.total > 0 ? round2((row.successful / row.total) * 100) : 0
          })),
          peakHours: peakHours || [],
          durationDistribution: durationDistribution || [],
          // Chart: average duration comparison by call type
          avgDurationByType: (avgDurationByType || []).map((row: any) => ({
            type: row.type,
            avgDuration: Math.round(row.avg_duration),
            count: row.count
          })),
          // Cross-dimensional: duration by intent
          durationByIntent: (durationByIntent || []).map((row: any) => ({
            intent: row.intent,
            callCount: row.call_count,
            avgDuration: Math.round(row.avg_duration),
            minDuration: Math.round(row.min_duration),
            maxDuration: Math.round(row.max_duration)
          })),
          // Cross-dimensional: duration by outcome
          durationByOutcome: (durationByOutcome || []).map((row: any) => ({
            outcome: row.outcome,
            callCount: row.call_count,
            avgDuration: Math.round(row.avg_duration)
          })),
          // Cross-dimensional: success rate by hour of day
          successByHour: (successByHour || []).map((row: any) => ({
            hour: row.hour,
            total: row.total,
            booked: row.booked,
            completed: row.completed,
            bookingRate: row.total > 0 ? round2((row.booked / row.total) * 100) : 0
          })),
          // Cross-dimensional: success rate by day of week
          successByDayOfWeek: (successByDayOfWeek || []).map((row: any) => ({
            dayOfWeek: row.day_of_week,
            total: row.total,
            booked: row.booked,
            completed: row.completed,
            bookingRate: row.total > 0 ? round2((row.booked / row.total) * 100) : 0
          }))
        }
      });
    } catch (error) {
      logger.error('getCalls', error as Error);
      return this.errorResponse('Failed to fetch call analytics');
    }
  }

  // ============================================
  // GET /dashboard/jobs
  // ============================================

  async getJobs(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate } = this.getQueryParams();

      const [byStatus, topServiceTypes, bookingTrend, totalCalls, bookingLeadDays, callStats] = await Promise.all([
        this.repository.getJobsByStatus(orgId, startDate, endDate),
        this.repository.getTopServiceTypes(orgId, startDate, endDate),
        this.repository.getJobBookingTrend(orgId, startDate, endDate),
        this.repository.getCallCount(orgId, startDate, endDate),
        this.repository.getBookingLeadDays(orgId, startDate, endDate),
        this.repository.getCallStats(orgId, startDate, endDate)  // for intent-aware conversion
      ]);

      const totalJobs = (byStatus || []).reduce((sum: number, row: any) => sum + row.count, 0);

      return this.successResponse({
        jobs: {
          byStatus: byStatus || [],
          conversionRate: (callStats?.book_intent_calls || 0) > 0
            ? round2((totalJobs / callStats.book_intent_calls) * 100) : 0,
          topServiceTypes: (topServiceTypes || []).map((row: any) => ({
            serviceType: row.reason,
            count: row.count
          })),
          bookingTrend: bookingTrend || [],
          // Booking lead time distribution
          bookingLeadDays: (bookingLeadDays || []).map((row: any) => ({
            bucket: row.lead_bucket,
            count: row.count
          }))
        }
      });
    } catch (error) {
      logger.error('getJobs', error as Error);
      return this.errorResponse('Failed to fetch job analytics');
    }
  }

  // ============================================
  // GET /dashboard/costs
  // ============================================

  async getCosts(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId } = this.getQueryParams();

      const [totals, trend, costByIntent] = await Promise.all([
        this.repository.getCostTotals(orgId, startDate, endDate, entityId),
        this.repository.getCostTrend(orgId, startDate, endDate, entityId),
        this.repository.getCostByIntent(orgId, startDate, endDate)
      ]);

      return this.successResponse({
        costs: {
          total: round2(totals?.total || 0),
          breakdown: {
            openai: round2(totals?.openai || 0),
            transcript: round2(totals?.transcript || 0),
            outcome: round2(totals?.outcome || 0),
            deepgram: round2(totals?.deepgram || 0),
            elevenlabs: round2(totals?.elevenlabs || 0)
          },
          avgPerCall: round2(totals?.avg_per_call || 0),
          trend: (trend || []).map((row: any) => ({
            date: row.date,
            total: round2(row.total),
            openai: round2(row.openai),
            transcript: round2(row.transcript),
            outcome: round2(row.outcome),
            deepgram: round2(row.deepgram),
            elevenlabs: round2(row.elevenlabs)
          })),
          // Cross-dimensional: cost by intent
          byIntent: (costByIntent || []).map((row: any) => ({
            intent: row.intent,
            callCount: row.call_count,
            totalCost: round2(row.total_cost),
            avgCost: round2(row.avg_cost),
            bookings: row.bookings
          }))
        }
      });
    } catch (error) {
      logger.error('getCosts', error as Error);
      return this.errorResponse('Failed to fetch cost analytics');
    }
  }

  // ============================================
  // GET /dashboard/quality
  // ============================================

  async getQuality(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId } = this.getQueryParams();

      const [intentDist, qualityStats, escalationStats, retryOutcomeCorrelation] = await Promise.all([
        this.repository.getIntentDistribution(orgId, startDate, endDate, entityId),
        this.repository.getQualityStats(orgId, startDate, endDate, entityId),
        this.repository.getEscalationStats(orgId, startDate, endDate, entityId),
        this.repository.getRetryOutcomeCorrelation(orgId, startDate, endDate)
      ]);

      const totalCalls = qualityStats?.total_calls || 0;
      const callsWithErrors = qualityStats?.calls_with_errors || 0;
      const totalEscalations = qualityStats?.total_escalations || 0;
      const errorRate = totalCalls > 0 ? round2((callsWithErrors / totalCalls) * 100) : 0;
      const escalationRate = totalCalls > 0 ? round2((totalEscalations / totalCalls) * 100) : 0;

      // Compute composite quality score — needs call stats for completion + booking
      const callStats = await this.repository.getCallStats(orgId, startDate, endDate, entityId);
      const qualityScore = computeQualityScore({
        totalCalls,
        completedCalls: callStats?.completed_calls || 0,
        bookedCalls: callStats?.booked_calls || 0,
        bookIntentCalls: callStats?.book_intent_calls || 0,
        escalationRate,
        errorRate,
        avgTurnsPerCall: qualityStats?.avg_turns_per_call || 0
      });

      return this.successResponse({
        quality: {
          qualityScore,
          intentDistribution: withPercentages(
            (intentDist || []).map((row: any) => ({
              intent: row.intent || 'UNKNOWN',
              count: row.count
            }))
          ),
          avgTurnsPerCall: round2(qualityStats?.avg_turns_per_call || 0),
          callsWithErrors,
          errorRate,
          totalEscalations,
          escalationRate,
          escalationReasons: (escalationStats || []).map((row: any) => ({
            reason: row.reason,
            count: row.count
          })),
          // Cross-dimensional: retry count vs outcome
          retryOutcomeCorrelation: (retryOutcomeCorrelation || []).map((row: any) => ({
            retryBucket: row.retry_bucket,
            totalCalls: row.total_calls,
            booked: row.booked,
            abandoned: row.abandoned,
            bookingRate: row.total_calls > 0 ? round2((row.booked / row.total_calls) * 100) : 0,
            avgDuration: Math.round(row.avg_duration)
          }))
        }
      });
    } catch (error) {
      logger.error('getQuality', error as Error);
      return this.errorResponse('Failed to fetch quality metrics');
    }
  }

  // ============================================
  // GET /dashboard/failures
  // ============================================

  async getFailures(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId, callType } = this.getQueryParams();
      const { page, limit } = this.getPaginationParams();

      const [
        successFailureTrend,
        failureBreakdown,
        successRateByType,
        failedCalls,
        failedCount,
        totalCallCount,
        failureByStep,
        failureByOutcome,
        errorSummary,
        errorsByProvider,
        errorsByCode,
        endCallReasons
      ] = await Promise.all([
        this.repository.getSuccessFailureTrend(orgId, startDate, endDate, entityId, callType),
        this.repository.getFailureBreakdown(orgId, startDate, endDate, entityId, callType),
        this.repository.getSuccessRateByCallType(orgId, startDate, endDate),
        this.repository.getFailedCalls(orgId, startDate, endDate, page, limit, entityId, callType),
        this.repository.getFailedCallCount(orgId, startDate, endDate, entityId, callType),
        this.repository.getCallCount(orgId, startDate, endDate),
        this.repository.getFailureByStep(orgId, startDate, endDate, entityId, callType),
        this.repository.getFailureByOutcome(orgId, startDate, endDate, entityId, callType),
        this.repository.getErrorSummary(orgId, startDate, endDate, entityId),
        this.repository.getErrorBreakdownByProvider(orgId, startDate, endDate, entityId),
        this.repository.getErrorBreakdownByCode(orgId, startDate, endDate, entityId),
        this.repository.getEndCallReasonDistribution(orgId, startDate, endDate, entityId)
      ]);

      // Calculate overall failure rate
      const totalFailed = failureBreakdown.reduce((sum: number, row: any) => sum + row.count, 0);
      const failureRate = totalCallCount > 0 ? round2((totalFailed / totalCallCount) * 100) : 0;

      // Format success/failure trend for chart (date, successful, failed, successRate)
      const trend = (successFailureTrend || []).map((row: any) => ({
        date: row.date,
        total: row.total,
        successful: row.successful,
        failed: row.failed,
        successRate: row.total > 0 ? round2((row.successful / row.total) * 100) : 0,
        failureRate: row.total > 0 ? round2((row.failed / row.total) * 100) : 0
      }));

      // Format success rate by call type for comparison chart
      const byCallType = (successRateByType || []).map((row: any) => ({
        type: row.type,
        total: row.total,
        successful: row.successful,
        failed: row.failed,
        successRate: row.total > 0 ? round2((row.successful / row.total) * 100) : 0,
        failureRate: row.total > 0 ? round2((row.failed / row.total) * 100) : 0
      }));

      // Format failed calls list — use denormalized columns, parse events only for error details
      const formattedFailedCalls = (failedCalls || []).map((row: any) => {
        const events = safeJsonParse(row.call_events);

        // Extract error messages from events (still needed — not denormalized)
        const errors = Array.isArray(events)
          ? events.filter((e: any) => e.type === 'error').map((e: any) => ({
              category: e.category,
              severity: e.severity,
              message: e.message
            }))
          : [];

        return {
          id: row.id,
          callSid: row.call_sid,
          entityName: row.entity_name || 'Unknown',
          callType: row.call_type,
          callStatus: row.call_status,
          callOutcome: row.call_outcome || null,
          callDuration: row.call_duration || 0,
          callStart: row.call_start,
          intent: row.call_intent || null,
          lastStepReached: row.last_step_reached || null,
          errorCount: row.error_count || errors.length,
          errors: errors.slice(0, 5) // Cap at 5 errors per call
        };
      });

      // Format error summary
      const formattedErrorSummary = errorSummary ? {
        totalErrors: errorSummary.total_errors || 0,
        affectedConversations: errorSummary.affected_conversations || 0,
        criticalCount: errorSummary.critical_count || 0,
        highCount: errorSummary.high_count || 0,
        mediumCount: errorSummary.medium_count || 0,
        lowCount: errorSummary.low_count || 0,
        recoveryRate: errorSummary.total_errors > 0
          ? round2((errorSummary.recovered_count / errorSummary.total_errors) * 100)
          : 0
      } : { totalErrors: 0, affectedConversations: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, recoveryRate: 0 };

      return this.successResponse({
        failures: {
          summary: {
            totalCalls: totalCallCount,
            totalFailed: totalFailed,
            failureRate,
            successRate: round2(100 - failureRate)
          },
          // Chart data: daily success vs failure trend
          trend,
          // Chart data: failure reasons pie/donut (by call_status)
          failureBreakdown: withPercentages(
            (failureBreakdown || []).map((row: any) => ({
              status: row.status,
              count: row.count
            }))
          ),
          // Chart data: failure by outcome (abandoned/escalated/failed/no_action)
          failureByOutcome: withPercentages(
            (failureByOutcome || []).map((row: any) => ({
              outcome: row.outcome,
              count: row.count
            }))
          ),
          // Chart data: which orchestration step has most failures
          failureByStep: (failureByStep || []).map((row: any) => ({
            step: row.step,
            count: row.count
          })),
          // Chart data: how calls ended
          endCallReasons: withPercentages(
            (endCallReasons || []).map((row: any) => ({
              reason: row.reason,
              count: row.count
            }))
          ),
          // Error analytics from conversation_errors table
          errorSummary: formattedErrorSummary,
          // Errors grouped by provider
          errorsByProvider: (errorsByProvider || []).map((row: any) => ({
            provider: row.provider,
            count: row.count,
            affectedSessions: row.affected_sessions
          })),
          // Top error codes (top 20)
          topErrors: (errorsByCode || []).map((row: any) => ({
            provider: row.provider,
            errorCode: row.error_code,
            severity: row.severity,
            count: row.count
          })),
          // Chart data: success rate comparison by call type (web vs inbound vs outbound)
          byCallType,
          // Failed calls list (paginated)
          failedCalls: formattedFailedCalls,
          pagination: {
            page,
            limit,
            total: failedCount,
            totalPages: Math.ceil(failedCount / limit)
          }
        }
      });
    } catch (error) {
      logger.error('getFailures', error as Error);
      return this.errorResponse('Failed to fetch failure analytics');
    }
  }

  // ============================================
  // GET /dashboard/calls/recent
  // ============================================

  async getRecentCalls(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId } = this.getQueryParams();
      const { page, limit, status } = this.getPaginationParams();

      // Parse escalation filter
      const url = new URL(this.context.req.url);
      const escalationParam = url.searchParams.get('escalation');
      const escalation = escalationParam === 'true' ? true : escalationParam === 'false' ? false : undefined;

      const [calls, total] = await Promise.all([
        this.repository.getRecentCalls(orgId, startDate, endDate, page, limit, status, entityId, escalation),
        this.repository.getCallCount(orgId, startDate, endDate, status, entityId, escalation)
      ]);

      const formattedCalls = (calls || []).map((row: any) => {
        // Use denormalized column for intent, fall back to captured_data JSON
        const intent = row.call_intent || null;
        // Still parse captured_data for customer name (PII, not a filter dimension)
        const capturedData = safeJsonParse(row.captured_data);
        const firstName = capturedData?.full_name?.split(' ')[0] || capturedData?.first_name || null;
        const lastName = capturedData?.full_name?.split(' ').slice(1).join(' ') || capturedData?.last_name || null;

        return {
          id: row.id,
          callSid: row.call_sid,
          entityName: row.entity_name || 'Unknown',
          callType: row.call_type,
          callStatus: row.call_status,
          callOutcome: row.call_outcome || null,
          callDuration: row.call_duration || 0,
          totalCost: round2(row.total_cost || 0),
          intent,
          customerName: firstName ? maskCustomerName(firstName, lastName) : null,
          callStart: row.call_start,
          lastStep: row.last_step_reached || null,
          needsEscalation: !!row.needs_escalation,
          escalationReason: row.escalation_reason || null,
          endCallReason: row.end_call_reason || null,
          hasSummary: !!row.has_summary,
          hasTranscript: !!row.has_transcript,
          hasEvents: !!row.has_events
        };
      });

      return this.successResponse({
        calls: formattedCalls,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit)
        }
      });
    } catch (error) {
      logger.error('getRecentCalls', error as Error);
      return this.errorResponse('Failed to fetch recent calls');
    }
  }

  // ============================================
  // GET /dashboard/calls/:id
  // ============================================

  async getCallDetail(callId: number): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const call = await this.repository.getCallById(orgId, callId);
      if (!call) {
        return this.errorResponse('Call not found', 404);
      }

      // Fetch job via session_id (call_sid) since call_history_id is not set during booking
      const job = await this.repository.getJobBySessionId(orgId, call.call_sid);

      const capturedData = safeJsonParse(call.captured_data);
      const events = safeJsonParse(call.call_events) || [];
      const retryFields = safeJsonParse(call.retry_fields);
      const rawTokens = safeJsonParse(call.openai_tokens);

      // Normalize token keys from camelCase (stored) to snake_case (API)
      const openaiTokens = rawTokens ? {
        input_tokens: rawTokens.inputTokens || rawTokens.input_tokens || 0,
        output_tokens: rawTokens.outputTokens || rawTokens.output_tokens || 0,
        total_tokens: rawTokens.totalTokens || rawTokens.total_tokens || 0,
      } : null;

      // Mask PII in captured data
      if (capturedData) {
        if (capturedData.phone) capturedData.phone = maskPhone(capturedData.phone);
        if (capturedData.dob) capturedData.dob = maskDOB(capturedData.dob);
      }

      // Fetch summary from R2 (call_summary stores an R2 key, not inline text)
      let summaryText: string | null = null;
      if (call.call_summary) {
        try {
          const r2Object = await this.env.R2_BUCKET.get(call.call_summary);
          if (r2Object) {
            const summaryData = safeJsonParse(await r2Object.text());
            summaryText = summaryData?.summary || summaryData?.text || null;
          }
        } catch (e) {
          logger.warn('getCallDetail', 'Failed to fetch summary from R2', { key: call.call_summary });
        }
      }

      return this.successResponse({
        call: {
          id: call.id,
          callSid: call.call_sid,
          entityName: call.entity_name || 'Unknown',
          callType: call.call_type,
          callStatus: call.call_status,
          callStart: call.call_start,
          callEnd: call.call_end,
          callDuration: call.call_duration || 0,
          totalCost: round2((call.openai_cost || 0) + (call.transcript_cost || 0) + (call.outcome_cost || 0) + (call.deepgram_cost || 0) + (call.elevenlabs_cost || 0)),
          costBreakdown: {
            openai: round2(call.openai_cost || 0),
            transcript: round2(call.transcript_cost || 0),
            outcome: round2(call.outcome_cost || 0),
            deepgram: round2(call.deepgram_cost || 0),
            elevenlabs: round2(call.elevenlabs_cost || 0)
          },
          summary: summaryText,
          capturedData,
          hasAudio: !!call.call_audio,
          hasTranscript: !!call.call_transcript,

          // Call metadata
          callIntent: call.call_intent || null,
          callOutcome: call.call_outcome || null,
          serviceType: call.service_type || null,
          endCallReason: call.end_call_reason || null,
          lastStepReached: call.last_step_reached || null,
          flowComplete: !!call.flow_complete,
          actionSuccess: !!call.action_success,

          // Session metrics
          turnCount: call.turn_count || 0,
          errorCount: call.error_count || 0,
          totalRetries: call.total_retries || 0,
          retryFields,
          needsEscalation: !!call.needs_escalation,
          escalationReason: call.escalation_reason || null,

          // Token usage
          openaiTokens,

          // Performance metrics (null for calls before migration 010)
          avgResponseLatencyMs: call.avg_response_latency_ms || null,
          maxResponseLatencyMs: call.max_response_latency_ms || null,
          bargeInCount: call.barge_in_count || 0,
          totalFunctionCalls: call.total_function_calls || 0,
          avgFunctionCallMs: call.avg_function_call_ms || null,
          watchdogRecoveryCount: call.watchdog_recovery_count || 0,
          elevenLabsReconnectCount: call.elevenlabs_reconnect_count || 0,
          voiceProvider: call.voice_provider || null,

          // Structured events (actual DB event types: step_transition, turn, validation, function_call, intent_resolved)
          events: {
            stepChanges: events.filter((e: any) => e.type === 'step_transition'),
            errors: events.filter((e: any) => e.type === 'error'),
            dataCaptures: events.filter((e: any) => e.type === 'validation' && e.passed),
            turns: events.filter((e: any) => e.type === 'turn'),
            functionCalls: events.filter((e: any) => e.type === 'function_call'),
          },
        },

        // Linked job
        job: job ? {
          id: job.id,
          confirmationNumber: job.confirmation_number,
          serviceType: job.service_type,
          scheduledDate: job.scheduled_date,
          scheduledTime: job.scheduled_time,
          durationMinutes: job.duration_minutes,
          problemDescription: job.problem_description,
          status: job.status,
          bookedVia: job.booked_via,
        } : null,
      });
    } catch (error) {
      logger.error('getCallDetail', error as Error);
      return this.errorResponse('Failed to fetch call detail');
    }
  }

  // ============================================
  // GET /dashboard/funnel
  // ============================================

  async getFunnel(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId } = this.getQueryParams();

      const [funnelData, stepAbandonment, costPerBookingData, escalationStats, endCallReasons, retryFrictionRows] = await Promise.all([
        this.repository.getFunnelData(orgId, startDate, endDate, entityId),
        this.repository.getStepAbandonmentDistribution(orgId, startDate, endDate, entityId),
        this.repository.getCostPerSuccessfulBooking(orgId, startDate, endDate, entityId),
        this.repository.getEscalationStats(orgId, startDate, endDate, entityId),
        this.repository.getEndCallReasonDistribution(orgId, startDate, endDate, entityId),
        this.repository.getRetryFrictionData(orgId, startDate, endDate, entityId)
      ]);

      // Aggregate retry friction from per-call JSON into per-field totals
      const frictionMap: Record<string, { totalRetries: number; callsAffected: number }> = {};
      for (const row of (retryFrictionRows || [])) {
        const fields = safeJsonParse(row.retry_fields);
        if (!fields || typeof fields !== 'object') continue;
        for (const [field, retries] of Object.entries(fields)) {
          if (typeof retries !== 'number' || retries <= 0) continue;
          if (!frictionMap[field]) frictionMap[field] = { totalRetries: 0, callsAffected: 0 };
          frictionMap[field].totalRetries += retries;
          frictionMap[field].callsAffected += 1;
        }
      }

      const fieldFriction = Object.entries(frictionMap)
        .map(([field, data]) => ({
          field,
          totalRetries: data.totalRetries,
          callsAffected: data.callsAffected,
          avgRetriesPerCall: round2(data.totalRetries / data.callsAffected)
        }))
        .sort((a, b) => b.totalRetries - a.totalRetries);

      const totalEscalations = (escalationStats || []).reduce((sum: number, row: any) => sum + row.count, 0);

      return this.successResponse({
        funnel: {
          bookingFunnel: {
            totalCalls: funnelData?.total_calls || 0,
            reachedIntent: funnelData?.reached_intent || 0,
            intentBook: funnelData?.intent_book || 0,
            reachedDataCollection: funnelData?.reached_data_collection || 0,
            reachedScheduling: funnelData?.reached_scheduling || 0,
            reachedSlotSelection: funnelData?.reached_slot_selection || 0,
            reachedConfirmation: funnelData?.reached_confirmation || 0,
            booked: funnelData?.booked || 0
          },
          stepAbandonment: withPercentages(
            (stepAbandonment || []).map((row: any) => ({
              step: row.step,
              count: row.count
            }))
          ),
          costPerBooking: round2(costPerBookingData?.cost_per_booking || 0),
          escalations: {
            total: totalEscalations,
            byReason: (escalationStats || []).map((row: any) => ({
              reason: row.reason,
              count: row.count
            }))
          },
          endCallReasons: withPercentages(
            (endCallReasons || []).map((row: any) => ({
              reason: row.reason,
              count: row.count
            }))
          ),
          fieldFriction
        }
      });
    } catch (error) {
      logger.error('getFunnel', error as Error);
      return this.errorResponse('Failed to fetch funnel analytics');
    }
  }

  // ============================================
  // GET /dashboard/jobs/recent
  // ============================================

  async getRecentJobs(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate } = this.getQueryParams();
      const { page, limit, status } = this.getPaginationParams();

      const [jobs, total] = await Promise.all([
        this.repository.getRecentJobs(orgId, startDate, endDate, page, limit, status),
        this.repository.getRecentJobCount(orgId, startDate, endDate, status)
      ]);

      const formattedJobs = (jobs || []).map((row: any) => ({
        id: row.id,
        confirmationNumber: row.confirmation_number,
        serviceType: row.service_type,
        scheduledDate: row.scheduled_date,
        scheduledTime: row.scheduled_time,
        customerName: maskCustomerName(row.customer_first_name, row.customer_last_name),
        problemDescription: row.problem_description,
        status: row.status,
        bookedVia: row.booked_via,
        createdAt: row.created_at,
        callId: row.call_history_id || null
      }));

      return this.successResponse({
        jobs: formattedJobs,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit)
        }
      });
    } catch (error) {
      logger.error('getRecentJobs', error as Error);
      return this.errorResponse('Failed to fetch recent jobs');
    }
  }

  // ============================================
  // GET /dashboard/entities/compare
  // ============================================

  async getEntityComparison(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate } = this.getQueryParams();

      const rows = await this.repository.getEntityComparison(orgId, startDate, endDate);

      const entities = (rows || []).map((row: any) => {
        const total = row.total_calls || 0;
        const completed = row.completed_calls || 0;
        const booked = row.booked_calls || 0;
        const errors = row.calls_with_errors || 0;
        const escalated = row.escalated_calls || 0;
        const failed = row.failed_calls || 0;
        const totalCost = row.total_cost || 0;

        return {
          entityId: row.entity_id,
          entityName: row.entity_name || 'Unknown',
          entityType: row.entity_type || 'web',
          totalCalls: total,
          completedCalls: completed,
          bookedCalls: booked,
          conversionRate: (row.book_intent_calls || 0) > 0
            ? round2((booked / row.book_intent_calls) * 100) : 0,
          avgDurationSeconds: Math.round(row.avg_duration || 0),
          totalCost: round2(totalCost),
          costPerCall: total > 0 ? round2(totalCost / total) : 0,
          costPerBooking: booked > 0 ? round2(totalCost / booked) : 0,
          errorRate: total > 0 ? round2((errors / total) * 100) : 0,
          escalationRate: total > 0 ? round2((escalated / total) * 100) : 0,
          failureRate: total > 0 ? round2((failed / total) * 100) : 0,
          cancelIntentCalls: row.cancel_intent_calls || 0,
          rescheduleIntentCalls: row.reschedule_intent_calls || 0,
        };
      });

      return this.successResponse({ entities });
    } catch (error) {
      logger.error('getEntityComparison', error as Error);
      return this.errorResponse('Failed to fetch entity comparison');
    }
  }

  // ============================================
  // GET /dashboard/calls/:id/audio
  // ============================================

  async getCallAudio(callId: number): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const call = await this.repository.getCallMediaKeys(orgId, callId);
      if (!call) return this.errorResponse('Call not found', 404);

      const url = new URL(this.context.req.url);
      const type = url.searchParams.get('type') || 'combined'; // combined, user, ai

      // Derive R2 key
      let r2Key: string | null = null;
      if (type === 'combined' && call.call_audio) {
        r2Key = call.call_audio;
      } else if (call.call_sid) {
        r2Key = `calls/${call.call_sid}/conversation-${type}.wav`;
      }

      if (!r2Key) {
        return this.errorResponse('No audio available for this call', 404);
      }

      const r2Object = await this.env.R2_BUCKET.get(r2Key);
      if (!r2Object) {
        return this.errorResponse('Audio file not found', 404);
      }

      return new Response(r2Object.body as ReadableStream, {
        headers: {
          'Content-Type': 'audio/wav',
          'Content-Length': String(r2Object.size),
          'Accept-Ranges': 'bytes',
          'Content-Disposition': `inline; filename="call-${callId}-${type}.wav"`,
          'Cache-Control': 'private, max-age=3600'
        }
      });
    } catch (error) {
      logger.error('getCallAudio', error as Error);
      return this.errorResponse('Failed to fetch call audio');
    }
  }

  // ============================================
  // GET /dashboard/calls/:id/transcript
  // ============================================

  async getCallTranscript(callId: number): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const call = await this.repository.getCallMediaKeys(orgId, callId);
      if (!call) return this.errorResponse('Call not found', 404);

      // Derive R2 key
      let r2Key: string | null = null;
      if (call.call_transcript) {
        r2Key = call.call_transcript;
      } else if (call.call_sid) {
        r2Key = `calls/${call.call_sid}/conversation-transcript.json`;
      }

      if (!r2Key) {
        return this.errorResponse('No transcript available for this call', 404);
      }

      const r2Object = await this.env.R2_BUCKET.get(r2Key);
      if (!r2Object) {
        return this.errorResponse('Transcript file not found', 404);
      }

      const transcriptText = await r2Object.text();
      const transcriptData = safeJsonParse(transcriptText);

      if (!transcriptData) {
        return this.errorResponse('Failed to parse transcript', 500);
      }

      return this.successResponse({
        transcript: {
          callId,
          text: transcriptData.text || '',
          language: transcriptData.language || null,
          duration: transcriptData.duration || null,
          segments: transcriptData.segments || transcriptData.words || [],
          model: transcriptData.model || null,
          created: transcriptData.created || null
        }
      });
    } catch (error) {
      logger.error('getCallTranscript', error as Error);
      return this.errorResponse('Failed to fetch call transcript');
    }
  }

  // ============================================
  // GET /dashboard/export/calls
  // ============================================

  async exportCalls(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId, callType } = this.getQueryParams();
      const url = new URL(this.context.req.url);
      const requestedLimit = parseInt(url.searchParams.get('limit') || '1000', 10);
      const limit = Math.min(1000, Math.max(1, requestedLimit));

      const rows = await this.repository.getCallsForExport(orgId, startDate, endDate, limit, entityId, callType);

      const headers = [
        'ID', 'Call SID', 'Entity', 'Type', 'Status', 'Outcome', 'Intent',
        'Service Type', 'Duration (s)', 'Start', 'End', 'Last Step',
        'Total Cost', 'OpenAI Cost', 'Transcript Cost', 'Outcome Cost', 'Deepgram Cost', 'ElevenLabs Cost',
        'Turn Count', 'Error Count', 'Escalated', 'Customer Name', 'Phone'
      ];

      const keys = [
        'id', 'call_sid', 'entity_name', 'call_type', 'call_status', 'call_outcome', 'call_intent',
        'service_type', 'call_duration', 'call_start', 'call_end', 'last_step_reached',
        'total_cost', 'openai_cost', 'transcript_cost', 'outcome_cost', 'deepgram_cost', 'elevenlabs_cost',
        'turn_count', 'error_count', 'escalated', 'customer_name', 'phone'
      ];

      // Format rows with PII masking
      const formattedRows = (rows || []).map((row: any) => {
        const capturedData = safeJsonParse(row.captured_data);
        const firstName = capturedData?.full_name?.split(' ')[0] || capturedData?.first_name || '';
        const lastName = capturedData?.full_name?.split(' ').slice(1).join(' ') || capturedData?.last_name || '';

        return {
          ...row,
          escalated: row.needs_escalation ? 'Yes' : 'No',
          customer_name: firstName ? maskCustomerName(firstName, lastName) : '',
          phone: capturedData?.phone ? maskPhone(capturedData.phone) : ''
        };
      });

      const csv = buildCSV(headers, formattedRows, keys);
      const filename = `calls-${startDate}-to-${endDate}.csv`;

      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-cache'
        }
      });
    } catch (error) {
      logger.error('exportCalls', error as Error);
      return this.errorResponse('Failed to export calls');
    }
  }

  // ============================================
  // GET /dashboard/export/jobs
  // ============================================

  async exportJobs(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate } = this.getQueryParams();
      const { status } = this.getPaginationParams();
      const url = new URL(this.context.req.url);
      const requestedLimit = parseInt(url.searchParams.get('limit') || '1000', 10);
      const limit = Math.min(1000, Math.max(1, requestedLimit));

      const rows = await this.repository.getJobsForExport(orgId, startDate, endDate, limit, status);

      const headers = [
        'ID', 'Confirmation #', 'Service Type', 'Date', 'Time',
        'Customer Name', 'Phone', 'Problem Description', 'Status', 'Booked Via', 'Created'
      ];

      const keys = [
        'id', 'confirmation_number', 'service_type', 'scheduled_date', 'scheduled_time',
        'customer_name', 'phone', 'problem_description', 'status', 'booked_via', 'created_at'
      ];

      const formattedRows = (rows || []).map((row: any) => ({
        ...row,
        customer_name: maskCustomerName(row.customer_first_name, row.customer_last_name),
        phone: row.customer_phone ? maskPhone(row.customer_phone) : ''
      }));

      const csv = buildCSV(headers, formattedRows, keys);
      const filename = `jobs-${startDate}-to-${endDate}.csv`;

      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-cache'
        }
      });
    } catch (error) {
      logger.error('exportJobs', error as Error);
      return this.errorResponse('Failed to export jobs');
    }
  }

  // ============================================
  // GET /dashboard/roi
  // ============================================

  async getROI(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId, period } = this.getQueryParams();
      const url = new URL(this.context.req.url);
      const humanCostPerCall = parseFloat(url.searchParams.get('humanCostPerCall') || '8.50');
      const humanCostPerHour = parseFloat(url.searchParams.get('humanCostPerHour') || '22');
      const humanMultiplier = 1.5; // humans are slower (hold times, breaks, errors)
      const workingHoursPerDay = 8;

      const prev = computePreviousPeriod(startDate, endDate);

      const [callStats, prevCallStats] = await Promise.all([
        this.repository.getCallStats(orgId, startDate, endDate, entityId),
        this.repository.getCallStats(orgId, prev.startDate, prev.endDate, entityId)
      ]);

      // Current period metrics
      const totalCalls = callStats?.total_calls || 0;
      const successfulCalls = callStats?.completed_calls || 0;
      const totalAiCost = round2(callStats?.total_cost || 0);
      const avgDuration = callStats?.avg_duration || 0;
      const aiCostPerCall = totalCalls > 0 ? round2(totalAiCost / totalCalls) : 0;

      const savingsPerCall = round2(humanCostPerCall - aiCostPerCall);
      const totalSavings = round2(savingsPerCall * successfulCalls);
      const totalHumanEquivalent = round2(humanCostPerCall * successfulCalls);
      const savingsPercentage = humanCostPerCall > 0 ? round2((savingsPerCall / humanCostPerCall) * 100) : 0;

      const hoursHandled = round2((avgDuration * successfulCalls) / 3600);
      const humanHoursEquivalent = round2(hoursHandled * humanMultiplier);

      const startMs = new Date(startDate + 'T00:00:00Z').getTime();
      const endMs = new Date(endDate + 'T00:00:00Z').getTime();
      const daysInPeriod = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
      const workingDays = Math.max(1, Math.round(daysInPeriod * 5 / 7)); // approximate
      const humanFTEEquivalent = round2(humanHoursEquivalent / (workingHoursPerDay * workingDays));
      const annualProjection = round2((totalSavings / daysInPeriod) * 365);
      const roiPercentage = totalAiCost > 0 ? round2((totalSavings / totalAiCost) * 100) : 0;

      // Previous period for deltas
      const prevTotalCalls = prevCallStats?.total_calls || 0;
      const prevSuccessfulCalls = prevCallStats?.completed_calls || 0;
      const prevTotalAiCost = round2(prevCallStats?.total_cost || 0);
      const prevAiCostPerCall = prevTotalCalls > 0 ? round2(prevTotalAiCost / prevTotalCalls) : 0;
      const prevSavingsPerCall = round2(humanCostPerCall - prevAiCostPerCall);
      const prevTotalSavings = round2(prevSavingsPerCall * prevSuccessfulCalls);
      const prevSavingsPercentage = humanCostPerCall > 0 ? round2((prevSavingsPerCall / humanCostPerCall) * 100) : 0;
      const prevRoiPercentage = prevTotalAiCost > 0 ? round2((prevTotalSavings / prevTotalAiCost) * 100) : 0;

      return this.successResponse({
        roi: {
          assumptions: {
            humanCostPerCall,
            humanCostPerHour,
            humanInefficiencyMultiplier: humanMultiplier,
            workingHoursPerDay
          },
          metrics: {
            aiCostPerCall,
            savingsPerCall,
            totalSavings,
            totalHumanEquivalent,
            savingsPercentage,
            roiPercentage,
            annualProjection
          },
          volume: {
            totalCalls,
            successfulCalls,
            totalAiCost,
            hoursHandled,
            humanHoursEquivalent,
            humanFTEEquivalent
          },
          period: { startDate, endDate, daysInPeriod },
          change: {
            totalSavings: computeDelta(totalSavings, prevTotalSavings),
            savingsPercentage: computeDelta(savingsPercentage, prevSavingsPercentage),
            roiPercentage: computeDelta(roiPercentage, prevRoiPercentage),
            aiCostPerCall: computeDelta(aiCostPerCall, prevAiCostPerCall)
          },
          previousPeriod: { startDate: prev.startDate, endDate: prev.endDate }
        }
      });
    } catch (error) {
      logger.error('getROI', error as Error);
      return this.errorResponse('Failed to compute ROI');
    }
  }

  // ============================================
  // GET /dashboard/summary
  // ============================================

  async getSummary(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId, period } = this.getQueryParams();
      const url = new URL(this.context.req.url);
      const humanCostPerCall = parseFloat(url.searchParams.get('humanCostPerCall') || '8.50');
      const prev = computePreviousPeriod(startDate, endDate);

      // Parallel queries — all existing repository methods
      const [
        callStats, activeEntities, qualityStats, escalationStats, costPerBookingData,
        prevCallStats, prevQualityStats, prevEscalationStats
      ] = await Promise.all([
        this.repository.getCallStats(orgId, startDate, endDate, entityId),
        this.repository.getActiveEntityCount(orgId, startDate, endDate),
        this.repository.getQualityStats(orgId, startDate, endDate, entityId),
        this.repository.getEscalationStats(orgId, startDate, endDate, entityId),
        this.repository.getCostPerSuccessfulBooking(orgId, startDate, endDate, entityId),
        // Previous period
        this.repository.getCallStats(orgId, prev.startDate, prev.endDate, entityId),
        this.repository.getQualityStats(orgId, prev.startDate, prev.endDate, entityId),
        this.repository.getEscalationStats(orgId, prev.startDate, prev.endDate, entityId)
      ]);

      // Current period
      const totalCalls = callStats?.total_calls || 0;
      const completedCalls = callStats?.completed_calls || 0;
      const bookedCalls = callStats?.booked_calls || 0;
      const totalCost = round2(callStats?.total_cost || 0);
      const costPerCall = totalCalls > 0 ? round2(totalCost / totalCalls) : 0;
      const costPerBooking = round2(costPerBookingData?.cost_per_booking || 0);
      const bookIntentCalls = callStats?.book_intent_calls || 0;
      const successRate = totalCalls > 0 ? round2((completedCalls / totalCalls) * 100) : 0;
      const conversionRate = bookIntentCalls > 0 ? round2((bookedCalls / bookIntentCalls) * 100) : 0;
      const avgDuration = Math.round(callStats?.avg_duration || 0);

      const callsWithErrors = qualityStats?.calls_with_errors || 0;
      const totalEscalations = qualityStats?.total_escalations || 0;
      const errorRate = totalCalls > 0 ? round2((callsWithErrors / totalCalls) * 100) : 0;
      const escalationRate = totalCalls > 0 ? round2((totalEscalations / totalCalls) * 100) : 0;
      const avgTurns = round2(qualityStats?.avg_turns_per_call || 0);

      const qualityScore = computeQualityScore({
        totalCalls,
        completedCalls,
        bookedCalls,
        bookIntentCalls,
        escalationRate,
        errorRate,
        avgTurnsPerCall: avgTurns
      });

      const savingsVsHuman = round2((humanCostPerCall - costPerCall) * totalCalls);

      // Previous period
      const prevTotalCalls = prevCallStats?.total_calls || 0;
      const prevCompleted = prevCallStats?.completed_calls || 0;
      const prevBooked = prevCallStats?.booked_calls || 0;
      const prevTotalCost = round2(prevCallStats?.total_cost || 0);
      const prevCostPerCall = prevTotalCalls > 0 ? round2(prevTotalCost / prevTotalCalls) : 0;
      const prevBookIntentCalls = prevCallStats?.book_intent_calls || 0;
      const prevSuccessRate = prevTotalCalls > 0 ? round2((prevCompleted / prevTotalCalls) * 100) : 0;
      const prevConversionRate = prevBookIntentCalls > 0 ? round2((prevBooked / prevBookIntentCalls) * 100) : 0;

      const prevCallsWithErrors = prevQualityStats?.calls_with_errors || 0;
      const prevTotalEscalations = prevQualityStats?.total_escalations || 0;
      const prevErrorRate = prevTotalCalls > 0 ? round2((prevCallsWithErrors / prevTotalCalls) * 100) : 0;
      const prevEscalationRate = prevTotalCalls > 0 ? round2((prevTotalEscalations / prevTotalCalls) * 100) : 0;
      const prevAvgTurns = round2(prevQualityStats?.avg_turns_per_call || 0);

      const prevQualityScore = computeQualityScore({
        totalCalls: prevTotalCalls,
        completedCalls: prevCompleted,
        bookedCalls: prevBooked,
        bookIntentCalls: prevBookIntentCalls,
        escalationRate: prevEscalationRate,
        errorRate: prevErrorRate,
        avgTurnsPerCall: prevAvgTurns
      });

      return this.successResponse({
        summary: {
          volume: { totalCalls, completedCalls, bookedCalls, activeEntities },
          performance: { successRate, conversionRate, avgDurationSeconds: avgDuration },
          cost: { totalCost, avgCostPerCall: costPerCall, avgCostPerBooking: costPerBooking, savingsVsHuman },
          quality: { qualityScore: qualityScore.overall, avgTurnsPerCall: avgTurns, escalationRate, errorRate },
          period: { label: period, startDate, endDate },
          change: {
            totalCalls: computeDelta(totalCalls, prevTotalCalls),
            completedCalls: computeDelta(completedCalls, prevCompleted),
            bookedCalls: computeDelta(bookedCalls, prevBooked),
            successRate: computeDelta(successRate, prevSuccessRate),
            conversionRate: computeDelta(conversionRate, prevConversionRate),
            totalCost: computeDelta(totalCost, prevTotalCost),
            costPerCall: computeDelta(costPerCall, prevCostPerCall),
            qualityScore: computeDelta(qualityScore.overall, prevQualityScore.overall)
          },
          previousPeriod: { startDate: prev.startDate, endDate: prev.endDate }
        }
      });
    } catch (error) {
      logger.error('getSummary', error as Error);
      return this.errorResponse('Failed to compute summary');
    }
  }

  // ============================================
  // GET /dashboard/performance
  // ============================================

  async getPerformance(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId } = this.getQueryParams();
      const prev = computePreviousPeriod(startDate, endDate);

      const [
        latencyStats, latencyTrend, latencyByProvider,
        bargeInTrend, bargeInByOutcome,
        reliabilityStats, functionCallTrend,
        prevLatencyStats, prevReliabilityStats
      ] = await Promise.all([
        this.repository.getLatencyStats(orgId, startDate, endDate, entityId),
        this.repository.getLatencyTrend(orgId, startDate, endDate, entityId),
        this.repository.getLatencyByProvider(orgId, startDate, endDate),
        this.repository.getBargeInTrend(orgId, startDate, endDate, entityId),
        this.repository.getBargeInByOutcome(orgId, startDate, endDate),
        this.repository.getReliabilityStats(orgId, startDate, endDate, entityId),
        this.repository.getFunctionCallTrend(orgId, startDate, endDate),
        // Previous period for deltas
        this.repository.getLatencyStats(orgId, prev.startDate, prev.endDate, entityId),
        this.repository.getReliabilityStats(orgId, prev.startDate, prev.endDate, entityId)
      ]);

      const avgLatency = Math.round(latencyStats?.avg_latency_ms || 0);
      const worstLatency = Math.round(latencyStats?.worst_latency_ms || 0);
      const callsWithLatency = latencyStats?.calls_with_latency || 0;

      const totalBargeIns = reliabilityStats?.total_barge_ins || 0;
      const callsWithBargeIn = reliabilityStats?.calls_with_barge_in || 0;
      const totalCalls = reliabilityStats?.total_calls || 0;
      const bargeInRate = totalCalls > 0 ? round2((callsWithBargeIn / totalCalls) * 100) : 0;

      const watchdogRecoveries = reliabilityStats?.total_watchdog_recoveries || 0;
      const callsWithRecovery = reliabilityStats?.calls_with_watchdog_recovery || 0;
      const watchdogRecoveryRate = totalCalls > 0 ? round2((callsWithRecovery / totalCalls) * 100) : 0;

      const elReconnects = reliabilityStats?.total_el_reconnects || 0;
      const avgFuncCalls = round2(reliabilityStats?.avg_function_calls || 0);
      const avgFuncMs = Math.round(reliabilityStats?.avg_function_call_ms || 0);

      // Previous period values
      const prevAvgLatency = Math.round(prevLatencyStats?.avg_latency_ms || 0);
      const prevTotalCalls = prevReliabilityStats?.total_calls || 0;
      const prevCallsWithBargeIn = prevReliabilityStats?.calls_with_barge_in || 0;
      const prevBargeInRate = prevTotalCalls > 0 ? round2((prevCallsWithBargeIn / prevTotalCalls) * 100) : 0;
      const prevCallsWithRecovery = prevReliabilityStats?.calls_with_watchdog_recovery || 0;
      const prevWatchdogRecoveryRate = prevTotalCalls > 0 ? round2((prevCallsWithRecovery / prevTotalCalls) * 100) : 0;

      return this.successResponse({
        performance: {
          latency: {
            avgMs: avgLatency,
            worstMs: worstLatency,
            callsWithData: callsWithLatency,
            trend: (latencyTrend || []).map((row: any) => ({
              date: row.date,
              avgLatencyMs: Math.round(row.avg_latency_ms),
              maxLatencyMs: Math.round(row.max_latency_ms),
              callCount: row.call_count
            })),
            byProvider: (latencyByProvider || []).map((row: any) => ({
              provider: row.voice_provider || 'unknown',
              callCount: row.call_count,
              avgLatencyMs: Math.round(row.avg_latency_ms),
              avgCost: round2(row.avg_cost)
            }))
          },
          bargeIn: {
            totalBargeIns,
            callsWithBargeIn,
            bargeInRate,
            trend: (bargeInTrend || []).map((row: any) => ({
              date: row.date,
              avgBargeIns: round2(row.avg_barge_ins),
              totalBargeIns: row.total_barge_ins,
              callCount: row.call_count
            })),
            byOutcome: (bargeInByOutcome || []).map((row: any) => ({
              outcome: row.outcome,
              avgBargeIns: round2(row.avg_barge_ins),
              callCount: row.call_count
            }))
          },
          reliability: {
            totalCalls,
            watchdogRecoveries,
            callsWithRecovery,
            watchdogRecoveryRate,
            elReconnects,
            avgFunctionCallsPerCall: avgFuncCalls,
            avgFunctionCallMs: avgFuncMs,
            functionCallTrend: (functionCallTrend || []).map((row: any) => ({
              date: row.date,
              avgFunctionCalls: round2(row.avg_function_calls),
              avgFunctionCallMs: Math.round(row.avg_function_call_ms || 0),
              callCount: row.call_count
            }))
          },
          change: {
            avgLatency: computeDelta(avgLatency, prevAvgLatency),
            bargeInRate: computeDelta(bargeInRate, prevBargeInRate),
            watchdogRecoveryRate: computeDelta(watchdogRecoveryRate, prevWatchdogRecoveryRate)
          },
          previousPeriod: { startDate: prev.startDate, endDate: prev.endDate }
        }
      });
    } catch (error) {
      logger.error('getPerformance', error as Error);
      return this.errorResponse('Failed to fetch performance metrics');
    }
  }

  // ============================================
  // GET /dashboard/errors
  // ============================================

  async getErrors(): Promise<Response> {
    try {
      const orgId = this.user.organization_id;
      if (!orgId) return this.errorResponse('Organization context required', 400);

      const { startDate, endDate, entityId } = this.getQueryParams();
      const { page, limit } = this.getPaginationParams();

      const [summary, trend, byProvider, byCode, affected] = await Promise.all([
        this.repository.getErrorSummary(orgId, startDate, endDate, entityId),
        this.repository.getErrorTrend(orgId, startDate, endDate, entityId),
        this.repository.getErrorBreakdownByProvider(orgId, startDate, endDate, entityId),
        this.repository.getErrorBreakdownByCode(orgId, startDate, endDate, entityId),
        this.repository.getAffectedConversations(orgId, startDate, endDate, entityId, page, limit)
      ]);

      const totalErrors = summary?.total_errors || 0;
      const affectedConversations = summary?.affected_conversations || 0;
      const recoveredCount = summary?.recovered_count || 0;

      // Pivot trend rows (date + provider → flat object per date)
      const trendMap: Record<string, Record<string, number>> = {};
      for (const row of (trend || [])) {
        if (!trendMap[row.date]) {
          trendMap[row.date] = { openai: 0, elevenlabs: 0, deepgram: 0, booking: 0, system: 0 };
        }
        trendMap[row.date][row.provider] = row.count;
      }
      const trendData = Object.entries(trendMap)
        .map(([date, providers]) => ({ date, ...providers }))
        .sort((a, b) => a.date.localeCompare(b.date));

      // Format affected conversations
      const formattedAffected = (affected || []).map((row: any) => ({
        sessionId: row.session_id,
        callHistoryId: row.call_history_id,
        callStart: row.call_start,
        duration: row.call_duration || 0,
        outcome: row.call_outcome,
        lastStep: row.last_step_reached,
        errorCount: row.error_count,
        providers: row.providers ? row.providers.split(',') : [],
        errorCodes: row.error_codes ? row.error_codes.split(',') : [],
        maxSeverity: row.max_severity || 'medium'
      }));

      return this.successResponse({
        errors: {
          summary: {
            totalErrors,
            affectedConversations,
            criticalCount: summary?.critical_count || 0,
            highCount: summary?.high_count || 0,
            mediumCount: summary?.medium_count || 0,
            lowCount: summary?.low_count || 0,
            recoveryRate: totalErrors > 0 ? round2((recoveredCount / totalErrors) * 100) : 0
          },
          byProvider: (byProvider || []).map((row: any) => ({
            provider: row.provider,
            count: row.count,
            affectedSessions: row.affected_sessions
          })),
          topErrors: (byCode || []).map((row: any) => ({
            provider: row.provider,
            errorCode: row.error_code,
            severity: row.severity,
            count: row.count,
            errorMessage: row.error_message || null
          })),
          trend: trendData,
          affectedConversations: formattedAffected,
          pagination: {
            page,
            limit,
            total: affectedConversations,
            totalPages: Math.ceil(affectedConversations / limit)
          }
        }
      });
    } catch (error) {
      logger.error('getErrors', error as Error);
      return this.errorResponse('Failed to fetch error analytics');
    }
  }
}
