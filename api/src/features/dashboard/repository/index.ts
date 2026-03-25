import { BaseRepository } from '../../../shared/base/base.repository.js';
import { createLogger } from '../../../utils/logger.js';

const FILE = 'features/dashboard/repository/index.ts';
const logger = createLogger(FILE);

// Full cost expression — replaces total_cost (GENERATED column only sums 3 of 5 providers in existing DBs)
const FULL_COST = '(COALESCE(openai_cost,0)+COALESCE(transcript_cost,0)+COALESCE(outcome_cost,0)+COALESCE(deepgram_cost,0)+COALESCE(elevenlabs_cost,0))';
const FULL_COST_CH = '(COALESCE(ch.openai_cost,0)+COALESCE(ch.transcript_cost,0)+COALESCE(ch.outcome_cost,0)+COALESCE(ch.deepgram_cost,0)+COALESCE(ch.elevenlabs_cost,0))';

// Exclude in-progress and broken calls from analytics (they have NULL intent/outcome/duration)
const COMPLETED_CALL_FILTER = "AND call_status != 'in-progress'";

export class DashboardRepository extends BaseRepository {

  // ============================================
  // Overview / Stats
  // ============================================

  async getCallStats(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COUNT(*) as total_calls,
           SUM(CASE WHEN call_status = 'completed' THEN 1 ELSE 0 END) as completed_calls,
           SUM(CASE WHEN call_intent = 'BOOK' AND call_outcome = 'booked' THEN 1 ELSE 0 END) as booked_calls,
           SUM(CASE WHEN call_outcome = 'abandoned' THEN 1 ELSE 0 END) as abandoned_calls,
           SUM(CASE WHEN call_outcome = 'escalated' THEN 1 ELSE 0 END) as escalated_calls,
           SUM(CASE WHEN call_intent = 'BOOK' THEN 1 ELSE 0 END) as book_intent_calls,
           SUM(CASE WHEN call_intent = 'CANCEL' THEN 1 ELSE 0 END) as cancel_intent_calls,
           SUM(CASE WHEN call_intent = 'RESCHEDULE' THEN 1 ELSE 0 END) as reschedule_intent_calls,
           SUM(CASE WHEN call_intent = 'CHECK' THEN 1 ELSE 0 END) as check_intent_calls,
           SUM(CASE WHEN call_intent = 'CANCEL' AND call_outcome = 'cancelled' THEN 1 ELSE 0 END) as successful_cancels,
           SUM(CASE WHEN call_intent = 'RESCHEDULE' AND call_outcome = 'rescheduled' THEN 1 ELSE 0 END) as successful_reschedules,
           SUM(CASE WHEN call_intent = 'CHECK' AND call_outcome = 'checked' THEN 1 ELSE 0 END) as successful_checks,
           COALESCE(AVG(call_duration), 0) as avg_duration,
           COALESCE(SUM(${FULL_COST}), 0) as total_cost
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getCallStats', error as Error, { orgId });
      throw error;
    }
  }

  async getTodayCallStats(orgId: number): Promise<any> {
    try {
      return await this.executeQuery(
        `SELECT
           COUNT(*) as total_calls,
           SUM(CASE WHEN call_status = 'completed' THEN 1 ELSE 0 END) as completed_calls,
           SUM(CASE WHEN call_intent = 'BOOK' AND call_outcome = 'booked' THEN 1 ELSE 0 END) as booked_calls,
           SUM(CASE WHEN call_intent = 'BOOK' THEN 1 ELSE 0 END) as book_intent_calls,
           SUM(CASE WHEN call_intent = 'CANCEL' THEN 1 ELSE 0 END) as cancel_intent_calls,
           SUM(CASE WHEN call_intent = 'CANCEL' AND call_outcome = 'cancelled' THEN 1 ELSE 0 END) as successful_cancels,
           SUM(CASE WHEN call_intent = 'RESCHEDULE' THEN 1 ELSE 0 END) as reschedule_intent_calls,
           SUM(CASE WHEN call_intent = 'RESCHEDULE' AND call_outcome = 'rescheduled' THEN 1 ELSE 0 END) as successful_reschedules,
           COALESCE(AVG(call_duration), 0) as avg_duration,
           COALESCE(SUM(${FULL_COST}), 0) as total_cost
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) = DATE('now') ${COMPLETED_CALL_FILTER}`,
        [orgId],
        'first'
      );
    } catch (error) {
      logger.error('getTodayCallStats', error as Error, { orgId });
      throw error;
    }
  }

  async getJobCount(orgId: number, startDate: string, endDate: string, status?: string): Promise<number> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let statusFilter = '';
      if (status) {
        statusFilter = ' AND status = ?';
        params.push(status);
      }
      const result: any = await this.executeQuery(
        `SELECT COUNT(*) as count
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${statusFilter}`,
        params,
        'first'
      );
      return result?.count || 0;
    } catch (error) {
      logger.error('getJobCount', error as Error, { orgId });
      throw error;
    }
  }

  async getTodayJobCount(orgId: number): Promise<number> {
    try {
      const result: any = await this.executeQuery(
        `SELECT COUNT(*) as count
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) = DATE('now')`,
        [orgId],
        'first'
      );
      return result?.count || 0;
    } catch (error) {
      logger.error('getTodayJobCount', error as Error, { orgId });
      throw error;
    }
  }

  async getActiveEntityCount(orgId: number, startDate: string, endDate: string): Promise<number> {
    try {
      const result: any = await this.executeQuery(
        `SELECT COUNT(DISTINCT entity_id) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?`,
        [orgId, startDate, endDate],
        'first'
      );
      return result?.count || 0;
    } catch (error) {
      logger.error('getActiveEntityCount', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Call Analytics
  // ============================================

  async getCallsByStatus(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT COALESCE(call_status, 'unknown') as status, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${entityFilter}
         GROUP BY call_status
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getCallsByStatus', error as Error, { orgId });
      throw error;
    }
  }

  async getCallsByType(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT call_type as type, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY call_type
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getCallsByType', error as Error, { orgId });
      throw error;
    }
  }

  async getCallsByEntity(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT ch.entity_id, e.name as entity_name, COUNT(*) as count
         FROM call_history ch
         LEFT JOIN entities e ON ch.entity_id = e.id
         WHERE ch.organization_id = ?
           AND DATE(ch.created_at) >= ?
           AND DATE(ch.created_at) <= ?
         GROUP BY ch.entity_id
         ORDER BY count DESC`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getCallsByEntity', error as Error, { orgId });
      throw error;
    }
  }

  async getCallVolumeTrend(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT DATE(created_at) as date, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY DATE(created_at)
         ORDER BY date`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getCallVolumeTrend', error as Error, { orgId });
      throw error;
    }
  }

  async getPeakHours(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT CAST(strftime('%H', call_start) AS INTEGER) as hour, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_start IS NOT NULL ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY hour
         ORDER BY hour`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getPeakHours', error as Error, { orgId });
      throw error;
    }
  }

  async getDurationDistribution(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           CASE
             WHEN call_duration < 60 THEN '0-60s'
             WHEN call_duration < 180 THEN '1-3min'
             WHEN call_duration < 300 THEN '3-5min'
             WHEN call_duration < 600 THEN '5-10min'
             ELSE '10min+'
           END as bucket,
           COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_duration IS NOT NULL ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY bucket
         ORDER BY MIN(call_duration)`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getDurationDistribution', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Job Analytics
  // ============================================

  async getJobsByStatus(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT status, COUNT(*) as count
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
         GROUP BY status
         ORDER BY count DESC`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getJobsByStatus', error as Error, { orgId });
      throw error;
    }
  }

  async getTopServiceTypes(orgId: number, startDate: string, endDate: string, limit: number = 10): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT service_type as reason, COUNT(*) as count
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND service_type IS NOT NULL
           AND service_type != ''
         GROUP BY service_type
         ORDER BY count DESC
         LIMIT ?`,
        [orgId, startDate, endDate, limit],
        'all'
      );
    } catch (error) {
      logger.error('getTopServiceTypes', error as Error, { orgId });
      throw error;
    }
  }

  async getJobBookingTrend(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           DATE(created_at) as date,
           SUM(CASE WHEN status IN ('scheduled', 'completed') THEN 1 ELSE 0 END) as booked,
           SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
         GROUP BY DATE(created_at)
         ORDER BY date`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getJobBookingTrend', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Cost Analytics
  // ============================================

  async getCostTotals(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COALESCE(SUM(${FULL_COST}), 0) as total,
           COALESCE(SUM(openai_cost), 0) as openai,
           COALESCE(SUM(transcript_cost), 0) as transcript,
           COALESCE(SUM(outcome_cost), 0) as outcome,
           COALESCE(SUM(deepgram_cost), 0) as deepgram,
           COALESCE(SUM(elevenlabs_cost), 0) as elevenlabs,
           COALESCE(AVG(${FULL_COST}), 0) as avg_per_call
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getCostTotals', error as Error, { orgId });
      throw error;
    }
  }

  async getCostTrend(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           DATE(created_at) as date,
           COALESCE(SUM(${FULL_COST}), 0) as total,
           COALESCE(SUM(openai_cost), 0) as openai,
           COALESCE(SUM(transcript_cost), 0) as transcript,
           COALESCE(SUM(outcome_cost), 0) as outcome,
           COALESCE(SUM(deepgram_cost), 0) as deepgram,
           COALESCE(SUM(elevenlabs_cost), 0) as elevenlabs
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${entityFilter}
         GROUP BY DATE(created_at)
         ORDER BY date`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getCostTrend', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Quality Metrics
  // ============================================

  async getIntentDistribution(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT call_intent as intent, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_intent IS NOT NULL ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY call_intent
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getIntentDistribution', error as Error, { orgId });
      throw error;
    }
  }

  /**
   * Get recent calls with call_events for service-layer parsing (turn/error counts).
   * Bounded to limit rows to keep performance reasonable.
   */
  async getRecentCallsWithEvents(orgId: number, startDate: string, endDate: string, limit: number = 200): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT call_events
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_events IS NOT NULL
         ORDER BY created_at DESC
         LIMIT ?`,
        [orgId, startDate, endDate, limit],
        'all'
      );
    } catch (error) {
      logger.error('getRecentCallsWithEvents', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Failure Analytics
  // ============================================

  /**
   * Success vs failure trend over time (for line/bar chart).
   * "failed" includes: failed, busy, no-answer statuses.
   * "completed" is the success status.
   */
  async getSuccessFailureTrend(orgId: number, startDate: string, endDate: string, entityId?: number, callType?: string): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (entityId) {
        filters += ' AND entity_id = ?';
        params.push(entityId);
      }
      if (callType) {
        filters += ' AND call_type = ?';
        params.push(callType);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           DATE(created_at) as date,
           COUNT(*) as total,
           SUM(CASE WHEN call_status = 'completed' THEN 1 ELSE 0 END) as successful,
           SUM(CASE WHEN call_status IN ('failed', 'busy', 'no-answer') THEN 1 ELSE 0 END) as failed
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${filters}
         GROUP BY DATE(created_at)
         ORDER BY date`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getSuccessFailureTrend', error as Error, { orgId });
      throw error;
    }
  }

  /**
   * Failure breakdown by reason/status (for pie/donut chart).
   */
  async getFailureBreakdown(orgId: number, startDate: string, endDate: string, entityId?: number, callType?: string): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (entityId) {
        filters += ' AND entity_id = ?';
        params.push(entityId);
      }
      if (callType) {
        filters += ' AND call_type = ?';
        params.push(callType);
      }
      return await this.executeQuery<any[]>(
        `SELECT COALESCE(call_status, 'unknown') as status, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_status != 'completed'${filters}
         GROUP BY call_status
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getFailureBreakdown', error as Error, { orgId });
      throw error;
    }
  }

  /**
   * Get failed calls with details (for failure list).
   */
  async getFailedCalls(orgId: number, startDate: string, endDate: string, page: number, limit: number, entityId?: number, callType?: string): Promise<any[]> {
    try {
      const offset = (page - 1) * limit;
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (entityId) {
        filters += ' AND ch.entity_id = ?';
        params.push(entityId);
      }
      if (callType) {
        filters += ' AND ch.call_type = ?';
        params.push(callType);
      }
      params.push(limit, offset);

      return await this.executeQuery<any[]>(
        `SELECT ch.id, ch.call_sid, e.name as entity_name, ch.call_type, ch.call_status,
                ch.call_duration, ${FULL_COST_CH} as total_cost, ch.call_start, ch.captured_data, ch.call_events,
                ch.call_intent, ch.call_outcome, ch.last_step_reached, ch.error_count
         FROM call_history ch
         LEFT JOIN entities e ON ch.entity_id = e.id
         WHERE ch.organization_id = ?
           AND DATE(ch.created_at) >= ?
           AND DATE(ch.created_at) <= ?
           AND ch.call_status != 'completed'${filters}
         ORDER BY ch.created_at DESC
         LIMIT ? OFFSET ?`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getFailedCalls', error as Error, { orgId, page });
      throw error;
    }
  }

  async getFailedCallCount(orgId: number, startDate: string, endDate: string, entityId?: number, callType?: string): Promise<number> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (entityId) {
        filters += ' AND entity_id = ?';
        params.push(entityId);
      }
      if (callType) {
        filters += ' AND call_type = ?';
        params.push(callType);
      }
      const result: any = await this.executeQuery(
        `SELECT COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_status IN ('failed', 'busy', 'no-answer')${filters}`,
        params,
        'first'
      );
      return result?.count || 0;
    } catch (error) {
      logger.error('getFailedCallCount', error as Error, { orgId });
      throw error;
    }
  }

  /**
   * Success/failure split by call type (web vs inbound vs outbound) for comparison chart.
   */
  async getSuccessRateByCallType(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           call_type as type,
           COUNT(*) as total,
           SUM(CASE WHEN call_status = 'completed' THEN 1 ELSE 0 END) as successful,
           SUM(CASE WHEN call_status IN ('failed', 'busy', 'no-answer') THEN 1 ELSE 0 END) as failed
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
         GROUP BY call_type
         ORDER BY total DESC`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getSuccessRateByCallType', error as Error, { orgId });
      throw error;
    }
  }

  async getFailureByStep(orgId: number, startDate: string, endDate: string, entityId?: number, callType?: string): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (entityId) {
        filters += ' AND entity_id = ?';
        params.push(entityId);
      }
      if (callType) {
        filters += ' AND call_type = ?';
        params.push(callType);
      }
      return await this.executeQuery<any[]>(
        `SELECT COALESCE(last_step_reached, 'unknown') as step, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_status != 'completed'
           AND last_step_reached IS NOT NULL${filters}
         GROUP BY last_step_reached
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getFailureByStep', error as Error, { orgId });
      throw error;
    }
  }

  async getFailureByOutcome(orgId: number, startDate: string, endDate: string, entityId?: number, callType?: string): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (entityId) {
        filters += ' AND entity_id = ?';
        params.push(entityId);
      }
      if (callType) {
        filters += ' AND call_type = ?';
        params.push(callType);
      }
      return await this.executeQuery<any[]>(
        `SELECT COALESCE(call_outcome, 'unknown') as outcome, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_status != 'completed'${filters}
         GROUP BY call_outcome
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getFailureByOutcome', error as Error, { orgId });
      throw error;
    }
  }

  /**
   * Average call duration by call type (for comparison chart).
   */
  async getAvgDurationByCallType(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           call_type as type,
           COALESCE(AVG(call_duration), 0) as avg_duration,
           COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
         GROUP BY call_type
         ORDER BY count DESC`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getAvgDurationByCallType', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Recent Calls (Paginated)
  // ============================================

  async getRecentCalls(orgId: number, startDate: string, endDate: string, page: number, limit: number, status?: string, entityId?: number, escalation?: boolean): Promise<any[]> {
    try {
      const offset = (page - 1) * limit;
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (status) {
        filters += ' AND ch.call_status = ?';
        params.push(status);
      }
      if (entityId) {
        filters += ' AND ch.entity_id = ?';
        params.push(entityId);
      }
      if (escalation !== undefined) {
        filters += ' AND ch.needs_escalation = ?';
        params.push(escalation ? 1 : 0);
      }
      params.push(limit, offset);

      return await this.executeQuery<any[]>(
        `SELECT ch.id, ch.call_sid, e.name as entity_name, ch.call_type, ch.call_status,
                ch.call_duration, ${FULL_COST_CH} as total_cost, ch.captured_data, ch.call_start,
                ch.call_intent, ch.call_outcome, ch.last_step_reached,
                ch.needs_escalation, ch.escalation_reason, ch.end_call_reason,
                CASE WHEN ch.call_summary IS NOT NULL THEN 1 ELSE 0 END as has_summary,
                CASE WHEN ch.call_transcript IS NOT NULL THEN 1 ELSE 0 END as has_transcript,
                CASE WHEN ch.call_events IS NOT NULL THEN 1 ELSE 0 END as has_events
         FROM call_history ch
         LEFT JOIN entities e ON ch.entity_id = e.id
         WHERE ch.organization_id = ?
           AND DATE(ch.created_at) >= ?
           AND DATE(ch.created_at) <= ?${filters}
         ORDER BY ch.created_at DESC
         LIMIT ? OFFSET ?`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getRecentCalls', error as Error, { orgId, page });
      throw error;
    }
  }

  async getCallCount(orgId: number, startDate: string, endDate: string, status?: string, entityId?: number, escalation?: boolean): Promise<number> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (status) {
        filters += ' AND call_status = ?';
        params.push(status);
      }
      if (entityId) {
        filters += ' AND entity_id = ?';
        params.push(entityId);
      }
      if (escalation !== undefined) {
        filters += ' AND needs_escalation = ?';
        params.push(escalation ? 1 : 0);
      }
      const result: any = await this.executeQuery(
        `SELECT COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${filters}`,
        params,
        'first'
      );
      return result?.count || 0;
    } catch (error) {
      logger.error('getCallCount', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Call Detail
  // ============================================

  async getCallById(orgId: number, callId: number): Promise<any | null> {
    try {
      return await this.executeQuery(
        `SELECT ch.*, e.name as entity_name
         FROM call_history ch
         LEFT JOIN entities e ON ch.entity_id = e.id
         WHERE ch.id = ? AND ch.organization_id = ?`,
        [callId, orgId],
        'first'
      );
    } catch (error) {
      logger.error('getCallById', error as Error, { orgId, callId });
      throw error;
    }
  }

  async getJobByCallId(orgId: number, callHistoryId: number): Promise<any | null> {
    try {
      return await this.executeQuery(
        `SELECT id, confirmation_number, service_type, scheduled_date, scheduled_time,
                duration_minutes, problem_description, status, booked_via, created_at
         FROM jobs
         WHERE organization_id = ? AND call_history_id = ?`,
        [orgId, callHistoryId],
        'first'
      );
    } catch (error) {
      logger.error('getJobByCallId', error as Error, { orgId, callHistoryId });
      return null;
    }
  }

  async getJobBySessionId(orgId: number, sessionId: string): Promise<any | null> {
    try {
      return await this.executeQuery(
        `SELECT id, confirmation_number, service_type, scheduled_date, scheduled_time,
                duration_minutes, problem_description, status, booked_via, created_at
         FROM jobs
         WHERE organization_id = ? AND session_id = ?`,
        [orgId, sessionId],
        'first'
      );
    } catch (error) {
      logger.error('getJobBySessionId', error as Error, { orgId, sessionId });
      return null;
    }
  }

  // ============================================
  // Recent Jobs (Paginated)
  // ============================================

  async getRecentJobs(orgId: number, startDate: string, endDate: string, page: number, limit: number, status?: string): Promise<any[]> {
    try {
      const offset = (page - 1) * limit;
      const params: any[] = [orgId, startDate, endDate];
      let statusFilter = '';
      if (status) {
        statusFilter = ' AND status = ?';
        params.push(status);
      }
      params.push(limit, offset);

      return await this.executeQuery<any[]>(
        `SELECT a.id, a.confirmation_number, a.service_type, a.scheduled_date, a.scheduled_time,
                a.customer_first_name, a.customer_last_name, a.problem_description, a.status, a.booked_via, a.created_at,
                ch.id as call_history_id
         FROM jobs a
         LEFT JOIN call_history ch ON ch.call_sid = a.session_id AND ch.organization_id = a.organization_id
         WHERE a.organization_id = ?
           AND DATE(a.created_at) >= ?
           AND DATE(a.created_at) <= ?${statusFilter ? statusFilter.replace('status', 'a.status') : ''}
         ORDER BY a.created_at DESC
         LIMIT ? OFFSET ?`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getRecentJobs', error as Error, { orgId, page });
      throw error;
    }
  }

  async getRecentJobCount(orgId: number, startDate: string, endDate: string, status?: string): Promise<number> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let statusFilter = '';
      if (status) {
        statusFilter = ' AND status = ?';
        params.push(status);
      }
      const result: any = await this.executeQuery(
        `SELECT COUNT(*) as count
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${statusFilter}`,
        params,
        'first'
      );
      return result?.count || 0;
    } catch (error) {
      logger.error('getRecentJobCount', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Funnel & Outcome Analytics (uses denormalized columns)
  // ============================================

  async getCallOutcomeDistribution(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT COALESCE(call_outcome, 'unknown') as outcome, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${entityFilter}
         GROUP BY call_outcome
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getCallOutcomeDistribution', error as Error, { orgId });
      throw error;
    }
  }

  async getFunnelData(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COUNT(*) as total_calls,
           SUM(CASE WHEN call_intent IS NOT NULL THEN 1 ELSE 0 END) as reached_intent,
           SUM(CASE WHEN call_intent = 'BOOK' THEN 1 ELSE 0 END) as intent_book,
           SUM(CASE WHEN call_intent = 'BOOK' AND last_step_reached IN (
             'service_type','problem_description','full_name','first_name','last_name','phone',
             'service_address','preferred_time','slot_selection','final_confirmation','create_job','offer_additional_help'
           ) THEN 1 ELSE 0 END) as reached_data_collection,
           SUM(CASE WHEN call_intent = 'BOOK' AND last_step_reached IN (
             'preferred_time','slot_selection','final_confirmation','create_job','offer_additional_help'
           ) THEN 1 ELSE 0 END) as reached_scheduling,
           SUM(CASE WHEN call_intent = 'BOOK' AND last_step_reached IN (
             'slot_selection','final_confirmation','create_job','offer_additional_help'
           ) THEN 1 ELSE 0 END) as reached_slot_selection,
           SUM(CASE WHEN call_intent = 'BOOK' AND last_step_reached IN (
             'final_confirmation','create_job','offer_additional_help'
           ) THEN 1 ELSE 0 END) as reached_confirmation,
           SUM(CASE WHEN call_intent = 'BOOK' AND call_outcome = 'booked' THEN 1 ELSE 0 END) as booked
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getFunnelData', error as Error, { orgId });
      throw error;
    }
  }

  async getStepAbandonmentDistribution(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT last_step_reached as step, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_outcome = 'abandoned'
           AND last_step_reached IS NOT NULL${entityFilter}
         GROUP BY last_step_reached
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getStepAbandonmentDistribution', error as Error, { orgId });
      throw error;
    }
  }

  async getCostPerSuccessfulBooking(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COALESCE(SUM(${FULL_COST}), 0) as total_cost,
           COUNT(*) as total_calls,
           SUM(CASE WHEN call_outcome = 'booked' THEN 1 ELSE 0 END) as bookings,
           CASE
             WHEN SUM(CASE WHEN call_outcome = 'booked' THEN 1 ELSE 0 END) > 0
             THEN COALESCE(SUM(${FULL_COST}), 0) / SUM(CASE WHEN call_outcome = 'booked' THEN 1 ELSE 0 END)
             ELSE 0
           END as cost_per_booking
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_intent = 'BOOK' ${COMPLETED_CALL_FILTER}${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getCostPerSuccessfulBooking', error as Error, { orgId });
      throw error;
    }
  }

  async getEscalationStats(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT COALESCE(escalation_reason, 'unknown') as reason, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND needs_escalation = 1${entityFilter}
         GROUP BY escalation_reason
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getEscalationStats', error as Error, { orgId });
      throw error;
    }
  }

  async getRetryFrictionData(orgId: number, startDate: string, endDate: string, entityId?: number, limit: number = 500): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      params.push(limit);
      return await this.executeQuery<any[]>(
        `SELECT retry_fields, total_retries
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND retry_fields IS NOT NULL${entityFilter}
         ORDER BY created_at DESC
         LIMIT ?`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getRetryFrictionData', error as Error, { orgId });
      throw error;
    }
  }

  async getEndCallReasonDistribution(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT COALESCE(end_call_reason, 'unknown') as reason, COUNT(*) as count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${entityFilter}
         GROUP BY end_call_reason
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getEndCallReasonDistribution', error as Error, { orgId });
      throw error;
    }
  }

  /**
   * Quality metrics using denormalized columns (replaces expensive JSON parsing).
   */
  async getQualityStats(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COUNT(*) as total_calls,
           COALESCE(AVG(turn_count), 0) as avg_turns_per_call,
           SUM(CASE WHEN error_count > 0 THEN 1 ELSE 0 END) as calls_with_errors,
           SUM(CASE WHEN needs_escalation = 1 THEN 1 ELSE 0 END) as total_escalations
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getQualityStats', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Entity Comparison
  // ============================================

  async getEntityComparison(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           ch.entity_id,
           e.name as entity_name,
           e.type as entity_type,
           COUNT(*) as total_calls,
           SUM(CASE WHEN ch.call_status = 'completed' THEN 1 ELSE 0 END) as completed_calls,
           SUM(CASE WHEN ch.call_intent = 'BOOK' AND ch.call_outcome = 'booked' THEN 1 ELSE 0 END) as booked_calls,
           SUM(CASE WHEN ch.call_intent = 'BOOK' THEN 1 ELSE 0 END) as book_intent_calls,
           SUM(CASE WHEN ch.call_intent = 'CANCEL' THEN 1 ELSE 0 END) as cancel_intent_calls,
           SUM(CASE WHEN ch.call_intent = 'RESCHEDULE' THEN 1 ELSE 0 END) as reschedule_intent_calls,
           COALESCE(AVG(ch.call_duration), 0) as avg_duration,
           COALESCE(SUM(${FULL_COST_CH}), 0) as total_cost,
           SUM(CASE WHEN ch.error_count > 0 THEN 1 ELSE 0 END) as calls_with_errors,
           SUM(CASE WHEN ch.needs_escalation = 1 THEN 1 ELSE 0 END) as escalated_calls,
           SUM(CASE WHEN ch.call_status IN ('failed', 'busy', 'no-answer') THEN 1 ELSE 0 END) as failed_calls
         FROM call_history ch
         LEFT JOIN entities e ON ch.entity_id = e.id
         WHERE ch.organization_id = ?
           AND DATE(ch.created_at) >= ?
           AND DATE(ch.created_at) <= ?
           AND ch.call_status != 'in-progress'
         GROUP BY ch.entity_id
         ORDER BY total_calls DESC`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getEntityComparison', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Call Media Keys (for audio/transcript endpoints)
  // ============================================

  async getCallMediaKeys(orgId: number, callId: number): Promise<any | null> {
    try {
      return await this.executeQuery(
        `SELECT id, call_sid, call_audio, call_transcript, call_summary
         FROM call_history
         WHERE id = ? AND organization_id = ?`,
        [callId, orgId],
        'first'
      );
    } catch (error) {
      logger.error('getCallMediaKeys', error as Error, { orgId, callId });
      throw error;
    }
  }

  // ============================================
  // Export (CSV)
  // ============================================

  async getCallsForExport(
    orgId: number, startDate: string, endDate: string, limit: number,
    entityId?: number, callType?: string
  ): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let filters = '';
      if (entityId) {
        filters += ' AND ch.entity_id = ?';
        params.push(entityId);
      }
      if (callType) {
        filters += ' AND ch.call_type = ?';
        params.push(callType);
      }
      params.push(limit);

      return await this.executeQuery<any[]>(
        `SELECT ch.id, ch.call_sid, e.name as entity_name, ch.call_type, ch.call_status,
                ch.call_outcome, ch.call_intent, ch.service_type, ch.call_duration,
                ch.call_start, ch.call_end, ch.last_step_reached,
                ${FULL_COST_CH} as total_cost, ch.openai_cost, ch.transcript_cost, ch.outcome_cost, ch.deepgram_cost, ch.elevenlabs_cost,
                ch.turn_count, ch.error_count, ch.needs_escalation,
                ch.captured_data
         FROM call_history ch
         LEFT JOIN entities e ON ch.entity_id = e.id
         WHERE ch.organization_id = ?
           AND DATE(ch.created_at) >= ?
           AND DATE(ch.created_at) <= ?${filters}
         ORDER BY ch.created_at DESC
         LIMIT ?`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getCallsForExport', error as Error, { orgId });
      throw error;
    }
  }

  async getJobsForExport(
    orgId: number, startDate: string, endDate: string, limit: number,
    status?: string
  ): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let statusFilter = '';
      if (status) {
        statusFilter = ' AND status = ?';
        params.push(status);
      }
      params.push(limit);

      return await this.executeQuery<any[]>(
        `SELECT id, confirmation_number, service_type, scheduled_date, scheduled_time,
                customer_first_name, customer_last_name, customer_phone,
                problem_description, status, booked_via, created_at
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?${statusFilter}
         ORDER BY created_at DESC
         LIMIT ?`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getJobsForExport', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Error Analytics
  // ============================================

  async getErrorSummary(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COUNT(*) as total_errors,
           COUNT(DISTINCT session_id) as affected_conversations,
           COUNT(CASE WHEN severity = 'critical' THEN 1 END) as critical_count,
           COUNT(CASE WHEN severity = 'high' THEN 1 END) as high_count,
           COUNT(CASE WHEN severity = 'medium' THEN 1 END) as medium_count,
           COUNT(CASE WHEN severity = 'low' THEN 1 END) as low_count,
           COUNT(CASE WHEN resolved = 1 THEN 1 END) as recovered_count
         FROM conversation_errors
         WHERE organization_id = ?
           AND DATE(occurred_at) >= ?
           AND DATE(occurred_at) <= ?${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getErrorSummary', error as Error, { orgId });
      throw error;
    }
  }

  async getErrorTrend(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           DATE(occurred_at) as date,
           provider,
           COUNT(*) as count
         FROM conversation_errors
         WHERE organization_id = ?
           AND DATE(occurred_at) >= ?
           AND DATE(occurred_at) <= ?${entityFilter}
         GROUP BY DATE(occurred_at), provider
         ORDER BY date`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getErrorTrend', error as Error, { orgId });
      throw error;
    }
  }

  async getErrorBreakdownByProvider(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           provider,
           COUNT(*) as count,
           COUNT(DISTINCT session_id) as affected_sessions
         FROM conversation_errors
         WHERE organization_id = ?
           AND DATE(occurred_at) >= ?
           AND DATE(occurred_at) <= ?${entityFilter}
         GROUP BY provider
         ORDER BY count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getErrorBreakdownByProvider', error as Error, { orgId });
      throw error;
    }
  }

  async getErrorBreakdownByCode(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           provider,
           error_code,
           severity,
           COUNT(*) as count,
           MAX(error_message) as error_message
         FROM conversation_errors
         WHERE organization_id = ?
           AND DATE(occurred_at) >= ?
           AND DATE(occurred_at) <= ?${entityFilter}
         GROUP BY provider, error_code, severity
         ORDER BY count DESC
         LIMIT 20`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getErrorBreakdownByCode', error as Error, { orgId });
      throw error;
    }
  }

  async getAffectedConversations(
    orgId: number, startDate: string, endDate: string,
    entityId?: number, page: number = 1, limit: number = 20
  ): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND ce.entity_id = ?';
        params.push(entityId);
      }
      const offset = (page - 1) * limit;
      params.push(limit, offset);

      return await this.executeQuery<any[]>(
        `SELECT
           ce.session_id,
           ce.call_history_id,
           ch.call_start,
           ch.call_duration,
           ch.call_outcome,
           ch.last_step_reached,
           COUNT(*) as error_count,
           GROUP_CONCAT(DISTINCT ce.provider) as providers,
           GROUP_CONCAT(DISTINCT ce.error_code) as error_codes,
           MAX(CASE
             WHEN ce.severity = 'critical' THEN 4
             WHEN ce.severity = 'high' THEN 3
             WHEN ce.severity = 'medium' THEN 2
             WHEN ce.severity = 'low' THEN 1
             ELSE 0
           END) as severity_rank,
           CASE
             WHEN MAX(CASE WHEN ce.severity = 'critical' THEN 4 WHEN ce.severity = 'high' THEN 3 WHEN ce.severity = 'medium' THEN 2 WHEN ce.severity = 'low' THEN 1 ELSE 0 END) = 4 THEN 'critical'
             WHEN MAX(CASE WHEN ce.severity = 'critical' THEN 4 WHEN ce.severity = 'high' THEN 3 WHEN ce.severity = 'medium' THEN 2 WHEN ce.severity = 'low' THEN 1 ELSE 0 END) = 3 THEN 'high'
             WHEN MAX(CASE WHEN ce.severity = 'critical' THEN 4 WHEN ce.severity = 'high' THEN 3 WHEN ce.severity = 'medium' THEN 2 WHEN ce.severity = 'low' THEN 1 ELSE 0 END) = 2 THEN 'medium'
             ELSE 'low'
           END as max_severity
         FROM conversation_errors ce
         LEFT JOIN call_history ch ON ce.call_history_id = ch.id
         WHERE ce.organization_id = ?
           AND DATE(ce.occurred_at) >= ?
           AND DATE(ce.occurred_at) <= ?${entityFilter}
         GROUP BY ce.session_id
         ORDER BY error_count DESC
         LIMIT ? OFFSET ?`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getAffectedConversations', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Agent Performance Analytics
  // ============================================

  async getLatencyStats(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COUNT(CASE WHEN avg_response_latency_ms IS NOT NULL THEN 1 END) as calls_with_latency,
           COALESCE(AVG(avg_response_latency_ms), 0) as avg_latency_ms,
           COALESCE(MAX(max_response_latency_ms), 0) as worst_latency_ms
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getLatencyStats', error as Error, { orgId });
      throw error;
    }
  }

  async getLatencyTrend(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           DATE(created_at) as date,
           COALESCE(AVG(avg_response_latency_ms), 0) as avg_latency_ms,
           COALESCE(MAX(max_response_latency_ms), 0) as max_latency_ms,
           COUNT(*) as call_count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND avg_response_latency_ms IS NOT NULL ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY DATE(created_at)
         ORDER BY date`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getLatencyTrend', error as Error, { orgId });
      throw error;
    }
  }

  async getLatencyByProvider(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           COALESCE(voice_provider, 'unknown') as provider,
           COUNT(*) as call_count,
           COALESCE(AVG(avg_response_latency_ms), 0) as avg_latency_ms,
           COALESCE(AVG(call_duration), 0) as avg_duration,
           COALESCE(SUM(${FULL_COST}), 0) as total_cost,
           COALESCE(AVG(${FULL_COST}), 0) as avg_cost_per_call
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}
         GROUP BY voice_provider`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getLatencyByProvider', error as Error, { orgId });
      throw error;
    }
  }

  async getBargeInTrend(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           DATE(created_at) as date,
           COALESCE(AVG(barge_in_count), 0) as avg_barge_ins,
           COALESCE(SUM(barge_in_count), 0) as total_barge_ins,
           COUNT(*) as call_count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY DATE(created_at)
         ORDER BY date`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getBargeInTrend', error as Error, { orgId });
      throw error;
    }
  }

  async getBargeInByOutcome(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           COALESCE(call_outcome, 'unknown') as outcome,
           COUNT(*) as call_count,
           COALESCE(AVG(barge_in_count), 0) as avg_barge_ins
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}
         GROUP BY call_outcome
         ORDER BY avg_barge_ins DESC`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getBargeInByOutcome', error as Error, { orgId });
      throw error;
    }
  }

  async getReliabilityStats(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery(
        `SELECT
           COUNT(*) as total_calls,
           SUM(CASE WHEN barge_in_count > 0 THEN 1 ELSE 0 END) as calls_with_barge_in,
           COALESCE(SUM(barge_in_count), 0) as total_barge_ins,
           SUM(CASE WHEN watchdog_recovery_count > 0 THEN 1 ELSE 0 END) as calls_with_watchdog_recovery,
           COALESCE(SUM(watchdog_recovery_count), 0) as total_watchdog_recoveries,
           SUM(CASE WHEN elevenlabs_reconnect_count > 0 THEN 1 ELSE 0 END) as calls_with_el_reconnect,
           COALESCE(SUM(elevenlabs_reconnect_count), 0) as total_el_reconnects,
           COALESCE(AVG(total_function_calls), 0) as avg_function_calls,
           COALESCE(AVG(avg_function_call_ms), 0) as avg_function_call_ms
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}${entityFilter}`,
        params,
        'first'
      );
    } catch (error) {
      logger.error('getReliabilityStats', error as Error, { orgId });
      throw error;
    }
  }

  async getFunctionCallTrend(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           DATE(created_at) as date,
           COALESCE(AVG(total_function_calls), 0) as avg_function_calls,
           COALESCE(AVG(avg_function_call_ms), 0) as avg_function_call_ms,
           COUNT(*) as call_count
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND total_function_calls > 0 ${COMPLETED_CALL_FILTER}
         GROUP BY DATE(created_at)
         ORDER BY date`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getFunctionCallTrend', error as Error, { orgId });
      throw error;
    }
  }

  // ============================================
  // Cross-Dimensional Analytics
  // ============================================

  async getDurationByIntent(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           COALESCE(call_intent, 'UNKNOWN') as intent,
           COUNT(*) as call_count,
           COALESCE(ROUND(AVG(call_duration)), 0) as avg_duration,
           COALESCE(MIN(call_duration), 0) as min_duration,
           COALESCE(MAX(call_duration), 0) as max_duration
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY call_intent
         ORDER BY call_count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getDurationByIntent', error as Error, { orgId });
      throw error;
    }
  }

  async getDurationByOutcome(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           COALESCE(call_outcome, 'unknown') as outcome,
           COUNT(*) as call_count,
           COALESCE(ROUND(AVG(call_duration)), 0) as avg_duration
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_duration IS NOT NULL ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY call_outcome
         ORDER BY call_count DESC`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getDurationByOutcome', error as Error, { orgId });
      throw error;
    }
  }

  async getSuccessRateByHour(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           CAST(strftime('%H', call_start) AS INTEGER) as hour,
           COUNT(*) as total,
           SUM(CASE WHEN call_outcome = 'booked' THEN 1 ELSE 0 END) as booked,
           SUM(CASE WHEN call_status = 'completed' THEN 1 ELSE 0 END) as completed
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_start IS NOT NULL
           AND call_intent = 'BOOK' ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY hour
         ORDER BY hour`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getSuccessRateByHour', error as Error, { orgId });
      throw error;
    }
  }

  async getSuccessRateByDayOfWeek(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           CAST(strftime('%w', call_start) AS INTEGER) as day_of_week,
           COUNT(*) as total,
           SUM(CASE WHEN call_outcome = 'booked' THEN 1 ELSE 0 END) as booked,
           SUM(CASE WHEN call_status = 'completed' THEN 1 ELSE 0 END) as completed
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_start IS NOT NULL
           AND call_intent = 'BOOK' ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY day_of_week
         ORDER BY day_of_week`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getSuccessRateByDayOfWeek', error as Error, { orgId });
      throw error;
    }
  }

  async getRetryOutcomeCorrelation(orgId: number, startDate: string, endDate: string, entityId?: number): Promise<any[]> {
    try {
      const params: any[] = [orgId, startDate, endDate];
      let entityFilter = '';
      if (entityId) {
        entityFilter = ' AND entity_id = ?';
        params.push(entityId);
      }
      return await this.executeQuery<any[]>(
        `SELECT
           CASE
             WHEN total_retries IS NULL OR total_retries = 0 THEN '0'
             WHEN total_retries = 1 THEN '1'
             WHEN total_retries <= 3 THEN '2-3'
             ELSE '4+'
           END as retry_bucket,
           COUNT(*) as total_calls,
           SUM(CASE WHEN call_outcome = 'booked' THEN 1 ELSE 0 END) as booked,
           SUM(CASE WHEN call_outcome = 'abandoned' THEN 1 ELSE 0 END) as abandoned,
           COALESCE(ROUND(AVG(call_duration)), 0) as avg_duration
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND call_intent = 'BOOK' ${COMPLETED_CALL_FILTER}${entityFilter}
         GROUP BY retry_bucket
         ORDER BY MIN(COALESCE(total_retries, 0))`,
        params,
        'all'
      );
    } catch (error) {
      logger.error('getRetryOutcomeCorrelation', error as Error, { orgId });
      throw error;
    }
  }

  async getBookingLeadDays(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           CASE
             WHEN ROUND(julianday(scheduled_date) - julianday(DATE(created_at))) = 0 THEN 'Same day'
             WHEN ROUND(julianday(scheduled_date) - julianday(DATE(created_at))) = 1 THEN 'Next day'
             WHEN ROUND(julianday(scheduled_date) - julianday(DATE(created_at))) <= 3 THEN '2-3 days'
             WHEN ROUND(julianday(scheduled_date) - julianday(DATE(created_at))) <= 7 THEN '4-7 days'
             WHEN ROUND(julianday(scheduled_date) - julianday(DATE(created_at))) <= 14 THEN '1-2 weeks'
             ELSE '2+ weeks'
           END as lead_bucket,
           COUNT(*) as count
         FROM jobs
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ?
           AND status IN ('scheduled', 'completed')
         GROUP BY lead_bucket
         ORDER BY MIN(ROUND(julianday(scheduled_date) - julianday(DATE(created_at))))`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getBookingLeadDays', error as Error, { orgId });
      throw error;
    }
  }

  async getCostByIntent(orgId: number, startDate: string, endDate: string): Promise<any[]> {
    try {
      return await this.executeQuery<any[]>(
        `SELECT
           COALESCE(call_intent, 'UNKNOWN') as intent,
           COUNT(*) as call_count,
           COALESCE(SUM(${FULL_COST}), 0) as total_cost,
           COALESCE(AVG(${FULL_COST}), 0) as avg_cost,
           SUM(CASE WHEN call_outcome = 'booked' THEN 1 ELSE 0 END) as bookings
         FROM call_history
         WHERE organization_id = ?
           AND DATE(created_at) >= ?
           AND DATE(created_at) <= ? ${COMPLETED_CALL_FILTER}
         GROUP BY call_intent
         ORDER BY total_cost DESC`,
        [orgId, startDate, endDate],
        'all'
      );
    } catch (error) {
      logger.error('getCostByIntent', error as Error, { orgId });
      throw error;
    }
  }
}
