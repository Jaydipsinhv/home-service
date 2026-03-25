/**
 * Job Service - Barrel exports
 *
 * Domain: Home Services (Electrician job booking)
 */

export { JobService } from './job.service.js';
export { LocalJobProvider } from './local-job.provider.js';
export { JobRepository, rowToJob } from './job.repository.js';

// Types
export type {
  ServiceSlot,
  Job,
  JobStatus,
  AvailabilityRequest,
  AvailabilityResponse,
  CreateJobRequest,
  CreateJobResponse,
  JobRow,
  JobProvider,
  JobProviderConfig,
} from './types.js';

// Mock data
export {
  MORNING_SLOTS,
  AFTERNOON_SLOTS,
  ALL_SLOTS,
  SERVICE_DURATION_MINUTES,
  MAX_DAYS_AHEAD,
} from './mock-data.js';
