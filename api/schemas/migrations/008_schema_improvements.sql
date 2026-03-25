-- Migration: Schema improvements for home services
-- Version: 008
-- Date: 2026-02-27
-- Purpose: Add missing columns to jobs table (booked_via, call_history_id,
--          preferred_time, duration_minutes), add missing indexes, and
--          add double-booking protection via UNIQUE constraints.

-- ============================================================================
-- New columns on jobs table
-- ============================================================================

-- FK to call_history (backfilled at session end)
ALTER TABLE jobs ADD COLUMN call_history_id INTEGER DEFAULT NULL REFERENCES call_history(id);

-- Booking source channel
ALTER TABLE jobs ADD COLUMN booked_via TEXT DEFAULT 'voice_agent';

-- Customer's original time preference (e.g., "morning", "next Tuesday")
ALTER TABLE jobs ADD COLUMN preferred_time TEXT DEFAULT NULL;

-- Service visit duration in minutes
ALTER TABLE jobs ADD COLUMN duration_minutes INTEGER DEFAULT 60;

-- ============================================================================
-- New indexes on jobs
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_jobs_call_history ON jobs(call_history_id);
CREATE INDEX IF NOT EXISTS idx_jobs_session ON jobs(session_id);

-- Idempotency: prevent same session from booking same slot twice
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_session_slot
  ON jobs(session_id, slot_id) WHERE status = 'scheduled';

-- ============================================================================
-- New indexes on service_slots
-- ============================================================================

-- Reverse lookup from slot to job (for cancellations)
CREATE INDEX IF NOT EXISTS idx_service_slots_job ON service_slots(job_id);

-- Double-booking protection: only one booked slot per org+date+time
CREATE UNIQUE INDEX IF NOT EXISTS idx_service_slots_unique_booking
  ON service_slots(organization_id, slot_date, slot_time) WHERE is_booked = 1;

-- ============================================================================
-- New index on call_history
-- ============================================================================

-- Filter failed job creation queries
CREATE INDEX IF NOT EXISTS idx_ch_org_date_action
  ON call_history(organization_id, created_at, action_success);
