/**
 * Local Job Provider
 *
 * Generates available service slots and creates jobs using D1 database.
 * Domain: Home Services (multi-trade job booking)
 */

import {
  JobProvider,
  AvailabilityRequest,
  AvailabilityResponse,
  CreateJobRequest,
  CreateJobResponse,
  LookupAppointmentsResponse,
  RescheduleJobResponse,
  CancelJobResponse,
  ServiceSlot,
} from './types.js';
import type { AppointmentSummary } from '../../orchestration/types.js';
import { JobRepository } from './job.repository.js';
import { ALL_SLOTS, MORNING_SLOTS, AFTERNOON_SLOTS, MAX_DAYS_AHEAD } from './mock-data.js';

export class LocalJobProvider implements JobProvider {
  private repository: JobRepository;
  private organizationId: number;

  constructor(db: D1Database, organizationId: number) {
    this.repository = new JobRepository(db);
    this.organizationId = organizationId;
  }

  // ============================================
  // Availability
  // ============================================

  async getAvailability(request: AvailabilityRequest): Promise<AvailabilityResponse> {
    try {
      const { startDate, endDate, minTime, maxTime, timePreference } = request;

      // Validate dates — use 'Z' suffix to force UTC and prevent timezone off-by-one errors.
      // Without 'Z', new Date('2026-03-18T00:00:00') in IST creates Mar 18 00:00 IST,
      // but toISOString() returns Mar 17 18:30 UTC, losing a day.
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const start = new Date(startDate + 'T00:00:00Z');
      const end = new Date(endDate + 'T00:00:00Z');

      if (start < today) {
        return {
          success: false,
          slots: [],
          message: 'Cannot check availability for past dates.',
          error: 'past_date'
        };
      }

      const maxDate = new Date(today.getTime() + MAX_DAYS_AHEAD * 86400000);
      if (start > maxDate) {
        return {
          success: false,
          slots: [],
          message: `We can only schedule up to ${MAX_DAYS_AHEAD} days ahead.`,
          error: 'too_far_ahead'
        };
      }

      // Generate slots for each day in range
      const allSlots: ServiceSlot[] = [];
      const current = new Date(start);

      while (current <= end && current <= maxDate) {
        const dateStr = current.toISOString().split('T')[0];
        const daySlots = await this.generateSlotsForDay(dateStr, {
          minTime,
          maxTime,
          timePreference,
        });
        allSlots.push(...daySlots);
        current.setDate(current.getDate() + 1);
      }

      // Limit to 5 slots for clarity
      const limitedSlots = this.selectBestSlots(allSlots, 5, timePreference);

      if (limitedSlots.length === 0) {
        return {
          success: true,
          slots: [],
          message: 'No available slots found for that time period. Would you like to try different dates?'
        };
      }

      return {
        success: true,
        slots: limitedSlots,
        message: `Found ${limitedSlots.length} available time${limitedSlots.length > 1 ? 's' : ''}.`
      };
    } catch (error) {
      console.error('[LocalJobProvider] getAvailability error:', error);
      return {
        success: false,
        slots: [],
        message: 'Sorry, I had trouble checking availability. Let me try again.',
        error: 'internal_error'
      };
    }
  }

  // ============================================
  // Job Creation
  // ============================================

  async createJob(request: CreateJobRequest): Promise<CreateJobResponse> {
    try {
      // Parse slot ID to get date and time
      const slotParts = this.parseSlotId(request.slotId);
      if (!slotParts) {
        return {
          success: false,
          message: 'Invalid time slot. Please select a valid slot.',
          error: 'invalid_slot'
        };
      }

      // Check slot availability
      const isBooked = await this.repository.isSlotBooked(request.slotId);
      if (isBooked) {
        return {
          success: false,
          message: 'That time slot is no longer available. Would you like to choose a different time?',
          error: 'slot_taken'
        };
      }

      // Generate confirmation number
      const confirmationNumber = this.repository.generateConfirmationNumber();

      // Create the job
      const jobId = crypto.randomUUID();
      const job = await this.repository.create({
        id: jobId,
        organizationId: request.organizationId,
        confirmationNumber,
        slotId: request.slotId,
        customerFirstName: request.customerFirstName,
        customerLastName: request.customerLastName,
        customerPhone: request.customerPhone,
        serviceType: request.serviceType,
        problemDescription: request.problemDescription,
        serviceAddress: request.serviceAddress,
        scheduledDate: slotParts.date,
        scheduledTime: slotParts.time,
        sessionId: request.sessionId,
        callHistoryId: request.callHistoryId,
        bookedVia: request.bookedVia,
        preferredTime: request.preferredTime,
        durationMinutes: request.durationMinutes,
        tradeId: request.tradeId,
        organizationServiceId: request.organizationServiceId,
        workerId: request.workerId,
      });

      if (!job) {
        return {
          success: false,
          message: 'Sorry, there was an issue creating the job. Please try again.',
          error: 'create_failed'
        };
      }

      return {
        success: true,
        jobId,
        confirmationNumber,
        message: `Service visit confirmed! Your confirmation number is ${confirmationNumber}.`
      };
    } catch (error) {
      // Detect UNIQUE constraint violation (double-booking race condition)
      const errMsg = error instanceof Error ? error.message : String(error);
      if (errMsg.includes('UNIQUE constraint failed') || errMsg.includes('unique')) {
        console.warn('[LocalJobProvider] createJob: slot race condition detected', { slotId: request.slotId });
        return {
          success: false,
          message: 'That time slot was just booked by someone else. Would you like to choose a different time?',
          error: 'slot_taken'
        };
      }
      console.error('[LocalJobProvider] createJob error:', error);
      return {
        success: false,
        message: 'Sorry, there was an issue scheduling the service. Please try again.',
        error: 'internal_error'
      };
    }
  }

  // ============================================
  // Slot Availability Check
  // ============================================

  async isSlotAvailable(slotId: string): Promise<boolean> {
    const isBooked = await this.repository.isSlotBooked(slotId);
    return !isBooked;
  }

  // ============================================
  // Appointment Management
  // ============================================

  async lookupAppointments(phone: string): Promise<LookupAppointmentsResponse> {
    try {
      const jobs = await this.repository.findByCustomerPhone(phone, this.organizationId);

      if (jobs.length === 0) {
        return {
          success: true,
          appointments: [],
          message: 'No upcoming appointments found for this phone number.'
        };
      }

      const appointments: AppointmentSummary[] = jobs.map(job => ({
        jobId: job.id,
        confirmationNumber: job.confirmation_number,
        serviceType: job.service_type,
        scheduledDate: job.scheduled_date,
        scheduledTime: job.scheduled_time,
        displayDate: this.formatDisplayDate(job.scheduled_date),
        displayTime: this.formatDisplayTime(job.scheduled_time),
        serviceAddress: job.service_address,
        status: job.status,
      }));

      return {
        success: true,
        appointments,
        message: `Found ${appointments.length} upcoming appointment${appointments.length > 1 ? 's' : ''}.`
      };
    } catch (error) {
      console.error('[LocalJobProvider] lookupAppointments error:', error);
      return {
        success: false,
        appointments: [],
        message: 'Sorry, I had trouble looking up your appointments.',
        error: 'internal_error'
      };
    }
  }

  async rescheduleJob(jobId: string, newSlotId: string): Promise<RescheduleJobResponse> {
    try {
      // Parse the new slot ID to get date and time
      const slotParts = this.parseSlotId(newSlotId);
      if (!slotParts) {
        return {
          success: false,
          message: 'Invalid time slot for rescheduling.',
          error: 'invalid_slot'
        };
      }

      // Check if the new slot is available
      const isBooked = await this.repository.isSlotBooked(newSlotId);
      if (isBooked) {
        return {
          success: false,
          message: 'That time slot is no longer available. Would you like to choose a different time?',
          error: 'slot_taken'
        };
      }

      // Find the existing job to get confirmation number
      const existingJob = await this.repository.findById(jobId);
      if (!existingJob || existingJob.status !== 'scheduled') {
        return {
          success: false,
          message: 'Could not find the appointment to reschedule.',
          error: 'job_not_found'
        };
      }

      // Perform the reschedule
      const success = await this.repository.reschedule(jobId, newSlotId, slotParts.date, slotParts.time);
      if (!success) {
        return {
          success: false,
          message: 'Sorry, there was an issue rescheduling. Please try again.',
          error: 'reschedule_failed'
        };
      }

      return {
        success: true,
        message: 'Your appointment has been rescheduled.',
        confirmationNumber: existingJob.confirmation_number,
        newDisplayDate: this.formatDisplayDate(slotParts.date),
        newDisplayTime: this.formatDisplayTime(slotParts.time),
      };
    } catch (error) {
      console.error('[LocalJobProvider] rescheduleJob error:', error);
      return {
        success: false,
        message: 'Sorry, there was an issue rescheduling your appointment.',
        error: 'internal_error'
      };
    }
  }

  async cancelJob(jobId: string): Promise<CancelJobResponse> {
    try {
      // Find the existing job
      const existingJob = await this.repository.findById(jobId);
      if (!existingJob || existingJob.status !== 'scheduled') {
        return {
          success: false,
          message: 'Could not find the appointment to cancel.',
          error: 'job_not_found'
        };
      }

      const success = await this.repository.cancel(jobId);
      if (!success) {
        return {
          success: false,
          message: 'Sorry, there was an issue cancelling your appointment.',
          error: 'cancel_failed'
        };
      }

      return {
        success: true,
        message: 'Your appointment has been cancelled.',
        confirmationNumber: existingJob.confirmation_number,
      };
    } catch (error) {
      console.error('[LocalJobProvider] cancelJob error:', error);
      return {
        success: false,
        message: 'Sorry, there was an issue cancelling your appointment.',
        error: 'internal_error'
      };
    }
  }

  // ============================================
  // Private Helpers
  // ============================================

  /**
   * Generate available slots for a specific day
   */
  private async generateSlotsForDay(
    dateStr: string,
    options: {
      minTime?: string;
      maxTime?: string;
      timePreference?: 'morning' | 'afternoon' | 'any';
    }
  ): Promise<ServiceSlot[]> {
    const { minTime, maxTime, timePreference } = options;

    // Select slot templates based on preference
    let templates = ALL_SLOTS;
    if (timePreference === 'morning') {
      templates = MORNING_SLOTS;
    } else if (timePreference === 'afternoon') {
      templates = AFTERNOON_SLOTS;
    }

    // Filter out past times if querying today (with 1-hour buffer for travel/prep)
    // Slot times (08:00, 09:00, etc.) represent local business hours,
    // so compare against local time, not UTC.
    const now = new Date();
    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (dateStr === todayLocal) {
      const bufferMs = 60 * 60 * 1000; // 1 hour buffer
      const minAvailable = new Date(now.getTime() + bufferMs);
      const minTimeStr = `${String(minAvailable.getHours()).padStart(2, '0')}:${String(minAvailable.getMinutes()).padStart(2, '0')}`;
      templates = templates.filter(s => s.time >= minTimeStr);
    }

    // Apply time range filters
    if (minTime) {
      templates = templates.filter(s => s.time >= minTime);
    }
    if (maxTime) {
      templates = templates.filter(s => s.time <= maxTime);
    }

    // Format display date
    const displayDate = this.formatDisplayDate(dateStr);

    // Build slots and check availability
    const slots: ServiceSlot[] = [];
    for (const template of templates) {
      const slotId = `slot_${dateStr}_${template.time.replace(':', '')}`;

      // Check if already booked
      const isBooked = await this.repository.isSlotBooked(slotId);
      if (!isBooked) {
        slots.push({
          slotId,
          date: dateStr,
          time: template.time,
          displayDate,
          displayTime: template.display,
          available: true,
        });
      }
    }

    return slots;
  }

  /**
   * Select the best slots from available options
   * Distributes across morning/afternoon for variety
   */
  private selectBestSlots(
    slots: ServiceSlot[],
    limit: number,
    timePreference?: 'morning' | 'afternoon' | 'any'
  ): ServiceSlot[] {
    if (slots.length <= limit) return slots;

    // If specific preference, just take first N
    if (timePreference === 'morning' || timePreference === 'afternoon') {
      return slots.slice(0, limit);
    }

    // Distribute across morning and afternoon
    const morning = slots.filter(s => s.time < '12:00');
    const afternoon = slots.filter(s => s.time >= '12:00');

    const result: ServiceSlot[] = [];
    const morningCount = Math.min(Math.ceil(limit / 2), morning.length);
    const afternoonCount = Math.min(limit - morningCount, afternoon.length);

    // Spread morning slots
    if (morning.length > 0) {
      const step = Math.max(1, Math.floor(morning.length / morningCount));
      for (let i = 0; i < morningCount && i * step < morning.length; i++) {
        result.push(morning[i * step]);
      }
    }

    // Spread afternoon slots
    if (afternoon.length > 0) {
      const step = Math.max(1, Math.floor(afternoon.length / afternoonCount));
      for (let i = 0; i < afternoonCount && i * step < afternoon.length; i++) {
        result.push(afternoon[i * step]);
      }
    }

    // Fill remaining if needed
    while (result.length < limit) {
      const next = slots.find(s => !result.includes(s));
      if (!next) break;
      result.push(next);
    }

    return result.slice(0, limit);
  }

  /**
   * Parse a slot ID to extract date and time
   * Format: slot_YYYY-MM-DD_HHMM
   */
  private parseSlotId(slotId: string): { date: string; time: string } | null {
    const match = slotId.match(/^slot_(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})$/);
    if (!match) return null;
    return {
      date: match[1],
      time: `${match[2]}:${match[3]}`,
    };
  }

  /**
   * Format a date string for display
   */
  private formatDisplayDate(dateStr: string): string {
    const date = new Date(dateStr + 'T12:00:00Z'); // UTC noon to avoid timezone off-by-one
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];

    const dayName = days[date.getUTCDay()];
    const monthName = months[date.getUTCMonth()];
    const dayNum = date.getUTCDate();
    const suffix = this.getOrdinalSuffix(dayNum);

    return `${dayName}, ${monthName} ${dayNum}${suffix}`;
  }

  /**
   * Format a time string (HH:MM) for display (e.g., "10:00 AM")
   */
  private formatDisplayTime(time: string): string {
    const [hours, minutes] = time.split(':').map(Number);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const displayHour = hours % 12 || 12;
    return `${displayHour}:${String(minutes).padStart(2, '0')} ${ampm}`;
  }

  /**
   * Get ordinal suffix for a day number
   */
  private getOrdinalSuffix(n: number): string {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
  }
}
