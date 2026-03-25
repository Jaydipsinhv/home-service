-- Migration: Add performance metrics to call_history
-- Version: 006
-- Date: 2026-02-13
-- Purpose: Persists agent response latency, barge-in counts, function call stats,
--          reliability signals, and provider attribution for dashboard analytics.

-- Agent Response Performance
ALTER TABLE call_history ADD COLUMN avg_response_latency_ms INTEGER DEFAULT NULL;
ALTER TABLE call_history ADD COLUMN max_response_latency_ms INTEGER DEFAULT NULL;

-- Customer Interruption Signal
ALTER TABLE call_history ADD COLUMN barge_in_count INTEGER DEFAULT 0;

-- Backend Performance
ALTER TABLE call_history ADD COLUMN total_function_calls INTEGER DEFAULT 0;
ALTER TABLE call_history ADD COLUMN avg_function_call_ms INTEGER DEFAULT NULL;

-- Reliability Signals
ALTER TABLE call_history ADD COLUMN watchdog_recovery_count INTEGER DEFAULT 0;
ALTER TABLE call_history ADD COLUMN elevenlabs_reconnect_count INTEGER DEFAULT 0;

-- Provider Attribution
ALTER TABLE call_history ADD COLUMN voice_provider TEXT DEFAULT NULL;

-- Denormalized Error Severity (avoids JOIN for filtering)
ALTER TABLE call_history ADD COLUMN max_error_severity TEXT DEFAULT NULL;

-- Indexes for new columns used in dashboard queries
CREATE INDEX IF NOT EXISTS idx_ch_voice_provider ON call_history(organization_id, voice_provider, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_latency ON call_history(organization_id, avg_response_latency_ms, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_barge_in ON call_history(organization_id, barge_in_count, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_max_severity ON call_history(organization_id, max_error_severity, created_at);
