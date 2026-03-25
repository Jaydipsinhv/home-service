import { createLogger } from '../../../utils/logger.js';
import { D1Result } from '../../../types/database';

const FILE = 'features/call-session/repository/call-history.repository.ts';
const logger = createLogger(FILE);

/**
 * Call History Repository
 * Handles call_history table operations
 */
export class CallHistoryRepository {
  private db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  /**
   * Create a new call history record
   */
  async createCallRecord(data: {
    entity_id: number;
    organization_id: number;
    call_sid: string;
    stream_sid?: string;
    phone_from?: string;
    phone_to?: string;
    call_start: string;
    call_status?: string;
    call_type: string;
  }): Promise<D1Result> {
    try {
      const result = await this.db.prepare(`
        INSERT INTO call_history (
          entity_id,
          organization_id,
          call_sid,
          stream_sid,
          phone_from,
          phone_to,
          call_start,
          call_status,
          call_type
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        data.entity_id,
        data.organization_id,
        data.call_sid,
        data.stream_sid || data.call_sid,
        data.phone_from || 'web',
        data.phone_to || 'web',
        data.call_start,
        data.call_status || 'in-progress',
        data.call_type
      ).run();

      logger.success('createCallRecord', 'Call record created', {
        callSid: data.call_sid,
        entityId: data.entity_id
      });

      return result as D1Result;
    } catch (error) {
      logger.error('createCallRecord', error as Error, { callSid: data.call_sid });
      throw error;
    }
  }

  /**
   * Update call record when call ends
   */
  async updateCallEnd(callSid: string, data: {
    call_end: string;
    call_duration?: number;
    call_status?: string;
    call_audio?: string | null;
    call_transcript?: string | null;
    call_summary?: string | null;
    openai_tokens?: any;
    openai_cost?: number;
    transcript_cost?: number;
    outcome_cost?: number;
    deepgram_cost?: number;
    elevenlabs_cost?: number;
    captured_data?: any;
    call_events?: string | null;
    // Dashboard analytics columns
    call_intent?: string | null;
    patient_type?: string | null; // legacy column name (SQLite can't rename columns); stores customer_type
    call_outcome?: string | null;
    end_call_reason?: string | null;
    last_step_reached?: string | null;
    flow_complete?: number | null;
    turn_count?: number | null;
    needs_escalation?: number | null;
    escalation_reason?: string | null;
    total_retries?: number | null;
    retry_fields?: string | null;
    action_success?: number | null;
    error_count?: number | null;
    // Performance metrics
    avg_response_latency_ms?: number | null;
    max_response_latency_ms?: number | null;
    barge_in_count?: number | null;
    total_function_calls?: number | null;
    avg_function_call_ms?: number | null;
    watchdog_recovery_count?: number | null;
    elevenlabs_reconnect_count?: number | null;
    voice_provider?: string | null;
    max_error_severity?: string | null;
  }): Promise<D1Result> {
    try {
      const result = await this.db.prepare(`
        UPDATE call_history SET
          call_end = ?,
          call_duration = ?,
          call_status = ?,
          call_audio = ?,
          call_transcript = ?,
          call_summary = ?,
          openai_tokens = ?,
          openai_cost = ?,
          transcript_cost = ?,
          outcome_cost = ?,
          deepgram_cost = ?,
          elevenlabs_cost = ?,
          captured_data = ?,
          call_events = ?,
          call_intent = ?,
          patient_type = ?,
          call_outcome = ?,
          end_call_reason = ?,
          last_step_reached = ?,
          flow_complete = ?,
          turn_count = ?,
          needs_escalation = ?,
          escalation_reason = ?,
          total_retries = ?,
          retry_fields = ?,
          action_success = ?,
          error_count = ?,
          avg_response_latency_ms = ?,
          max_response_latency_ms = ?,
          barge_in_count = ?,
          total_function_calls = ?,
          avg_function_call_ms = ?,
          watchdog_recovery_count = ?,
          elevenlabs_reconnect_count = ?,
          voice_provider = ?,
          max_error_severity = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE call_sid = ?
      `).bind(
        data.call_end,
        data.call_duration || 0,
        data.call_status || 'completed',
        data.call_audio || null,
        data.call_transcript || null,
        data.call_summary || null,
        data.openai_tokens ? JSON.stringify(data.openai_tokens) : null,
        data.openai_cost || 0,
        data.transcript_cost || 0,
        data.outcome_cost || 0,
        data.deepgram_cost || 0,
        data.elevenlabs_cost || 0,
        data.captured_data ? JSON.stringify(data.captured_data) : null,
        data.call_events || null,
        data.call_intent || null,
        data.patient_type || null,
        data.call_outcome || null,
        data.end_call_reason || null,
        data.last_step_reached || null,
        data.flow_complete ?? null,
        data.turn_count ?? null,
        data.needs_escalation ?? null,
        data.escalation_reason || null,
        data.total_retries ?? null,
        data.retry_fields || null,
        data.action_success ?? null,
        data.error_count ?? null,
        data.avg_response_latency_ms ?? null,
        data.max_response_latency_ms ?? null,
        data.barge_in_count ?? null,
        data.total_function_calls ?? null,
        data.avg_function_call_ms ?? null,
        data.watchdog_recovery_count ?? null,
        data.elevenlabs_reconnect_count ?? null,
        data.voice_provider ?? null,
        data.max_error_severity ?? null,
        callSid
      ).run();

      logger.success('updateCallEnd', 'Call record updated', {
        callSid,
        duration: data.call_duration,
        status: data.call_status
      });

      return result as D1Result;
    } catch (error) {
      logger.error('updateCallEnd', error as Error, { callSid });
      throw error;
    }
  }

  /**
   * Get call by call_sid
   */
  async getByCallSid(callSid: string): Promise<any | null> {
    try {
      const result = await this.db.prepare(`
        SELECT * FROM call_history WHERE call_sid = ?
      `).bind(callSid).first();

      return result;
    } catch (error) {
      logger.error('getByCallSid', error as Error, { callSid });
      throw error;
    }
  }

  /**
   * Get calls by entity_id
   */
  async getByEntityId(entityId: number, limit: number = 50): Promise<any[]> {
    try {
      const result = await this.db.prepare(`
        SELECT * FROM call_history
        WHERE entity_id = ?
        ORDER BY created_at DESC
        LIMIT ?
      `).bind(entityId, limit).all();

      return result.results || [];
    } catch (error) {
      logger.error('getByEntityId', error as Error, { entityId });
      throw error;
    }
  }

  /**
   * Get calls by organization_id
   */
  async getByOrganizationId(organizationId: number, limit: number = 100): Promise<any[]> {
    try {
      const result = await this.db.prepare(`
        SELECT ch.*, e.name as entity_name
        FROM call_history ch
        LEFT JOIN entities e ON ch.entity_id = e.id
        WHERE ch.organization_id = ?
        ORDER BY ch.created_at DESC
        LIMIT ?
      `).bind(organizationId, limit).all();

      return result.results || [];
    } catch (error) {
      logger.error('getByOrganizationId', error as Error, { organizationId });
      throw error;
    }
  }
}

