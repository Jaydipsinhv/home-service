-- Migration: Dashboard analytics denormalized columns
-- Version: 005
-- Date: 2026-02-10
-- Purpose: Add denormalized columns to call_history for fast dashboard queries,
--          persist orchestration state data.

-- ============================================================
-- call_history: Denormalized analytics columns
-- ============================================================
-- NOTE: total_cost GENERATED column already exists from original CREATE TABLE.

-- Denormalized from captured_data JSON (eliminate json_extract)
ALTER TABLE call_history ADD COLUMN call_intent TEXT DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN patient_type TEXT DEFAULT NULL;

-- Call outcome (richer than call_status)
-- Values: job_booked, abandoned, escalated, failed, completed_no_action
ALTER TABLE call_history ADD COLUMN call_outcome TEXT DEFAULT NULL;

-- End-call metadata from orchestration state
ALTER TABLE call_history ADD COLUMN end_call_reason TEXT DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN last_step_reached TEXT DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN flow_complete INTEGER DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN turn_count INTEGER DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN needs_escalation INTEGER DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN escalation_reason TEXT DEFAULT NULL;

-- Retry/friction tracking
ALTER TABLE call_history ADD COLUMN total_retries INTEGER DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN retry_fields TEXT DEFAULT NULL;

-- Action result
ALTER TABLE call_history ADD COLUMN action_success INTEGER DEFAULT NULL;

-- Error count (quick filter for calls with errors)
ALTER TABLE call_history ADD COLUMN error_count INTEGER DEFAULT NULL;

-- ============================================================
-- Composite indexes for dashboard query performance
-- ============================================================

-- Outcome distribution queries
CREATE INDEX IF NOT EXISTS idx_ch_org_date_outcome
  ON call_history(organization_id, created_at, call_outcome);

-- Intent distribution queries
CREATE INDEX IF NOT EXISTS idx_ch_org_date_intent
  ON call_history(organization_id, created_at, call_intent);

-- Customer type queries
CREATE INDEX IF NOT EXISTS idx_ch_org_date_pt
  ON call_history(organization_id, created_at, patient_type);

-- Funnel/step analysis
CREATE INDEX IF NOT EXISTS idx_ch_org_date_step
  ON call_history(organization_id, created_at, last_step_reached);

-- Escalation tracking
CREATE INDEX IF NOT EXISTS idx_ch_org_escalation
  ON call_history(organization_id, needs_escalation, created_at);
