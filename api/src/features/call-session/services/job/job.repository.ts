/**
 * Job Repository
 *
 * D1 database access for jobs and service slots.
 * Domain: Home Services (multi-trade job booking)
 */

import { JobRow } from './types.js';

export class JobRepository {
  private db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  // ============================================
  // Job Operations
  // ============================================

  /**
   * Create a new job record
   */
  async create(params: {
    id: string;
    organizationId: number;
    confirmationNumber: string;
    slotId: string;
    customerFirstName: string;
    customerLastName: string;
    customerPhone: string;
    serviceType: string;
    problemDescription?: string;
    serviceAddress: string;
    scheduledDate: string;
    scheduledTime: string;
    sessionId?: string;
    callHistoryId?: number;
    bookedVia?: string;
    preferredTime?: string;
    durationMinutes?: number;
    tradeId?: number;
    organizationServiceId?: number;
    workerId?: number;
  }): Promise<JobRow | null> {
    try {
      const now = new Date().toISOString();
      const result = await this.db
        .prepare(
          `INSERT INTO jobs (
            id, organization_id, confirmation_number, slot_id,
            customer_first_name, customer_last_name, customer_phone,
            service_type, problem_description, service_address,
            scheduled_date, scheduled_time, status, session_id,
            call_history_id, booked_via, preferred_time, duration_minutes,
            trade_id, organization_service_id, worker_id,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          params.id,
          params.organizationId,
          params.confirmationNumber,
          params.slotId,
          params.customerFirstName,
          params.customerLastName,
          params.customerPhone,
          params.serviceType,
          params.problemDescription || null,
          params.serviceAddress,
          params.scheduledDate,
          params.scheduledTime,
          params.sessionId || null,
          params.callHistoryId || null,
          params.bookedVia || 'voice_agent',
          params.preferredTime || null,
          params.durationMinutes || 60,
          params.tradeId || null,
          params.organizationServiceId || null,
          params.workerId || null,
          now,
          now
        )
        .run();

      if (result.success) {
        return this.findById(params.id);
      }
      return null;
    } catch (error) {
      console.error('[JobRepository] create error:', error);
      return null;
    }
  }

  /**
   * Find job by ID
   */
  async findById(id: string): Promise<JobRow | null> {
    try {
      const result = await this.db
        .prepare('SELECT * FROM jobs WHERE id = ?')
        .bind(id)
        .first<JobRow>();
      return result || null;
    } catch (error) {
      console.error('[JobRepository] findById error:', error);
      return null;
    }
  }

  /**
   * Find job by confirmation number
   */
  async findByConfirmationNumber(confirmationNumber: string): Promise<JobRow | null> {
    try {
      const result = await this.db
        .prepare('SELECT * FROM jobs WHERE confirmation_number = ?')
        .bind(confirmationNumber)
        .first<JobRow>();
      return result || null;
    } catch (error) {
      console.error('[JobRepository] findByConfirmationNumber error:', error);
      return null;
    }
  }

  /**
   * Check if a slot is already booked
   */
  async isSlotBooked(slotId: string): Promise<boolean> {
    try {
      const result = await this.db
        .prepare(
          `SELECT COUNT(*) as count FROM jobs
           WHERE slot_id = ? AND status = 'scheduled'`
        )
        .bind(slotId)
        .first<{ count: number }>();
      return (result?.count || 0) > 0;
    } catch (error) {
      console.error('[JobRepository] isSlotBooked error:', error);
      return false;
    }
  }

  /**
   * Update job status
   */
  async updateStatus(id: string, status: string): Promise<boolean> {
    try {
      const now = new Date().toISOString();
      const result = await this.db
        .prepare('UPDATE jobs SET status = ?, updated_at = ? WHERE id = ?')
        .bind(status, now, id)
        .run();
      return result.success;
    } catch (error) {
      console.error('[JobRepository] updateStatus error:', error);
      return false;
    }
  }

  /**
   * Get upcoming scheduled jobs for an organization
   */
  async getUpcoming(organizationId: number, limit = 20): Promise<JobRow[]> {
    try {
      const today = new Date().toISOString().split('T')[0];
      const result = await this.db
        .prepare(
          `SELECT * FROM jobs
           WHERE organization_id = ? AND status = 'scheduled' AND scheduled_date >= ?
           ORDER BY scheduled_date ASC, scheduled_time ASC
           LIMIT ?`
        )
        .bind(organizationId, today, limit)
        .all<JobRow>();
      return result.results || [];
    } catch (error) {
      console.error('[JobRepository] getUpcoming error:', error);
      return [];
    }
  }

  // ============================================
  // Appointment Management
  // ============================================

  /**
   * Find upcoming scheduled jobs by customer phone number
   */
  async findByCustomerPhone(phone: string, organizationId: number): Promise<JobRow[]> {
    try {
      const today = new Date().toISOString().split('T')[0];
      const result = await this.db
        .prepare(
          `SELECT * FROM jobs
           WHERE customer_phone = ? AND organization_id = ?
           AND status = 'scheduled' AND scheduled_date >= ?
           ORDER BY scheduled_date ASC, scheduled_time ASC
           LIMIT 10`
        )
        .bind(phone, organizationId, today)
        .all<JobRow>();
      return result.results || [];
    } catch (error) {
      console.error('[JobRepository] findByCustomerPhone error:', error);
      return [];
    }
  }

  /**
   * Reschedule a job (update slot, date, time)
   */
  async reschedule(
    jobId: string,
    newSlotId: string,
    newDate: string,
    newTime: string
  ): Promise<boolean> {
    try {
      const now = new Date().toISOString();
      const result = await this.db
        .prepare(
          `UPDATE jobs
           SET slot_id = ?, scheduled_date = ?, scheduled_time = ?, updated_at = ?
           WHERE id = ? AND status = 'scheduled'`
        )
        .bind(newSlotId, newDate, newTime, now, jobId)
        .run();
      return result.success && (result.meta?.changes ?? 0) > 0;
    } catch (error) {
      console.error('[JobRepository] reschedule error:', error);
      return false;
    }
  }

  /**
   * Cancel a job
   */
  async cancel(jobId: string): Promise<boolean> {
    return this.updateStatus(jobId, 'cancelled');
  }

  // ============================================
  // Utility
  // ============================================

  /**
   * Generate a unique confirmation number
   * Format: JOB-XXXXXX (6 alphanumeric characters)
   */
  generateConfirmationNumber(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Removed confusing chars (0/O, 1/I)
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return `JOB-${code}`;
  }
}

/**
 * Convert database row to a clean object
 */
export function rowToJob(row: JobRow) {
  return {
    id: row.id,
    organizationId: row.organization_id,
    confirmationNumber: row.confirmation_number,
    slotId: row.slot_id,
    customerFirstName: row.customer_first_name,
    customerLastName: row.customer_last_name,
    customerPhone: row.customer_phone,
    serviceType: row.service_type,
    problemDescription: row.problem_description,
    serviceAddress: row.service_address,
    scheduledDate: row.scheduled_date,
    scheduledTime: row.scheduled_time,
    status: row.status,
    sessionId: row.session_id,
    callHistoryId: row.call_history_id,
    bookedVia: row.booked_via,
    preferredTime: row.preferred_time,
    durationMinutes: row.duration_minutes,
    tradeId: row.trade_id,
    organizationServiceId: row.organization_service_id,
    workerId: row.worker_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
