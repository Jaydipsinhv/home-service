/**
 * Job Service
 *
 * Main facade for job booking operations.
 * Domain: Home Services (multi-trade job booking)
 *
 * Two core operations: getAvailability() + createJob()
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
} from './types.js';
import { LocalJobProvider } from './local-job.provider.js';

export class JobService {
  private provider: JobProvider;
  private organizationId: number;

  constructor(organizationId: number, db: D1Database) {
    this.organizationId = organizationId;
    this.provider = new LocalJobProvider(db, organizationId);
  }

  // ============================================
  // Availability
  // ============================================

  async getAvailability(params: {
    startDate: string;
    endDate: string;
    minTime?: string;
    maxTime?: string;
    timePreference?: 'morning' | 'afternoon' | 'any';
  }): Promise<AvailabilityResponse> {
    console.log(`\n🔧 [JobService] getAvailability:`, JSON.stringify(params));

    const request: AvailabilityRequest = {
      organizationId: this.organizationId,
      ...params,
    };

    const response = await this.provider.getAvailability(request);

    console.log(`🔧 [JobService] availability result:`, {
      success: response.success,
      slotCount: response.slots.length,
      message: response.message,
    });

    return response;
  }

  // ============================================
  // Job Creation
  // ============================================

  async createJob(params: {
    slotId: string;
    customerFirstName: string;
    customerLastName: string;
    customerPhone: string;
    serviceType: string;
    problemDescription?: string;
    serviceAddress: string;
    sessionId?: string;
    preferredTime?: string;
    bookedVia?: string;
    durationMinutes?: number;
    tradeId?: number;
    organizationServiceId?: number;
    workerId?: number;
  }): Promise<CreateJobResponse> {
    console.log(`\n🔧 [JobService] createJob:`, JSON.stringify({
      slotId: params.slotId,
      customer: `${params.customerFirstName} ${params.customerLastName}`,
      serviceType: params.serviceType,
      address: params.serviceAddress,
    }));

    const request: CreateJobRequest = {
      organizationId: this.organizationId,
      ...params,
    };

    const response = await this.provider.createJob(request);

    console.log(`🔧 [JobService] createJob result:`, {
      success: response.success,
      confirmationNumber: response.confirmationNumber,
      message: response.message,
    });

    return response;
  }

  // ============================================
  // Slot Validation
  // ============================================

  async isSlotAvailable(slotId: string): Promise<boolean> {
    return this.provider.isSlotAvailable(slotId);
  }

  // ============================================
  // Appointment Management
  // ============================================

  async lookupAppointments(customerPhone: string): Promise<LookupAppointmentsResponse> {
    console.log(`\n🔧 [JobService] lookupAppointments: phone=${customerPhone}`);
    const response = await this.provider.lookupAppointments(customerPhone);
    console.log(`🔧 [JobService] lookupAppointments result:`, {
      success: response.success,
      count: response.appointments.length,
    });
    return response;
  }

  async rescheduleJob(jobId: string, newSlotId: string): Promise<RescheduleJobResponse> {
    console.log(`\n🔧 [JobService] rescheduleJob: jobId=${jobId}, newSlot=${newSlotId}`);
    const response = await this.provider.rescheduleJob(jobId, newSlotId);
    console.log(`🔧 [JobService] rescheduleJob result:`, {
      success: response.success,
      message: response.message,
    });
    return response;
  }

  async cancelJob(jobId: string): Promise<CancelJobResponse> {
    console.log(`\n🔧 [JobService] cancelJob: jobId=${jobId}`);
    const response = await this.provider.cancelJob(jobId);
    console.log(`🔧 [JobService] cancelJob result:`, {
      success: response.success,
      message: response.message,
    });
    return response;
  }
}
