/**
 * Job Service Types
 *
 * Domain: Home Services (multi-trade job booking)
 */

// ============================================
// Core Entities
// ============================================

export interface ServiceSlot {
  slotId: string;
  date: string;           // YYYY-MM-DD
  time: string;           // HH:MM
  displayDate: string;    // e.g., "Monday, March 3rd"
  displayTime: string;    // e.g., "9:00 AM"
  available: boolean;
}

export interface Job {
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
  status: JobStatus;
  sessionId?: string;
  callHistoryId?: number;
  bookedVia: string;
  preferredTime?: string;
  durationMinutes: number;
  tradeId?: number;
  organizationServiceId?: number;
  workerId?: number;
  createdAt: string;
  updatedAt: string;
}

export type JobStatus = 'scheduled' | 'completed' | 'cancelled' | 'no_show';

// ============================================
// Availability
// ============================================

export interface AvailabilityRequest {
  organizationId: number;
  tradeId?: number;       // Filter slots by trade (workers assigned to this trade)
  startDate: string;      // YYYY-MM-DD
  endDate: string;        // YYYY-MM-DD
  minTime?: string;       // HH:MM
  maxTime?: string;       // HH:MM
  timePreference?: 'morning' | 'afternoon' | 'any';
}

export interface AvailabilityResponse {
  success: boolean;
  slots: ServiceSlot[];
  message: string;
  error?: string;
}

// ============================================
// Job Creation
// ============================================

export interface CreateJobRequest {
  organizationId: number;
  slotId: string;
  customerFirstName: string;
  customerLastName: string;
  customerPhone: string;
  serviceType: string;
  problemDescription?: string;
  serviceAddress: string;
  sessionId?: string;
  callHistoryId?: number;
  bookedVia?: string;
  preferredTime?: string;
  durationMinutes?: number;
  tradeId?: number;
  organizationServiceId?: number;
  workerId?: number;
}

export interface CreateJobResponse {
  success: boolean;
  jobId?: string;
  confirmationNumber?: string;  // Format: JOB-XXXXXX
  message: string;
  error?: string;
}

// ============================================
// Database Row Types
// ============================================

export interface JobRow {
  id: string;
  organization_id: number;
  confirmation_number: string;
  slot_id: string;
  customer_first_name: string;
  customer_last_name: string;
  customer_phone: string;
  service_type: string;
  problem_description: string | null;
  service_address: string;
  scheduled_date: string;
  scheduled_time: string;
  status: string;
  session_id: string | null;
  call_history_id: number | null;
  booked_via: string;
  preferred_time: string | null;
  duration_minutes: number;
  trade_id: number | null;
  organization_service_id: number | null;
  worker_id: number | null;
  created_at: string;
  updated_at: string;
}

// ============================================
// Appointment Management
// ============================================

export interface LookupAppointmentsResponse {
  success: boolean;
  appointments: import('../../orchestration/types.js').AppointmentSummary[];
  message: string;
  error?: string;
}

export interface RescheduleJobResponse {
  success: boolean;
  message: string;
  confirmationNumber?: string;
  newDisplayDate?: string;
  newDisplayTime?: string;
  error?: string;
}

export interface CancelJobResponse {
  success: boolean;
  message: string;
  confirmationNumber?: string;
  error?: string;
}

// ============================================
// Provider Interface
// ============================================

export interface JobProvider {
  getAvailability(request: AvailabilityRequest): Promise<AvailabilityResponse>;
  createJob(request: CreateJobRequest): Promise<CreateJobResponse>;
  isSlotAvailable(slotId: string): Promise<boolean>;
  lookupAppointments(phone: string): Promise<LookupAppointmentsResponse>;
  rescheduleJob(jobId: string, newSlotId: string): Promise<RescheduleJobResponse>;
  cancelJob(jobId: string): Promise<CancelJobResponse>;
}

// ============================================
// Configuration
// ============================================

export interface JobProviderConfig {
  type: 'local';
  organizationId: number;
}
