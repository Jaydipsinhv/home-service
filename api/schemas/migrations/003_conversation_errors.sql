-- Migration: Conversation error tracking
-- Version: 003
-- Date: 2026-02-13
-- Purpose: Queryable per-error table for dashboard analytics.
--          Errors collected in-memory during calls, flushed to DB at session end.

CREATE TABLE IF NOT EXISTS conversation_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_history_id INTEGER,               -- FK, set at session end
  organization_id INTEGER NOT NULL,
  entity_id INTEGER,
  session_id TEXT NOT NULL,              -- DO session ID

  -- Error classification
  provider TEXT NOT NULL,                -- 'openai', 'elevenlabs', 'deepgram', 'booking', 'system'
  error_code TEXT NOT NULL,              -- 'system_busy', 'rate_limit', 'connection_failed', etc.
  error_message TEXT,                    -- Truncated (200 chars max)
  severity TEXT NOT NULL DEFAULT 'medium', -- 'low', 'medium', 'high', 'critical'
  category TEXT NOT NULL,                -- From ErrorCategory enum

  -- Context
  step TEXT,                             -- Orchestration step when error occurred
  resolved INTEGER DEFAULT 0,           -- Was the error recovered from?

  -- Timestamps
  occurred_at TEXT NOT NULL,             -- When error happened during the call
  created_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (call_history_id) REFERENCES call_history(id)
);

-- Dashboard query indexes
CREATE INDEX IF NOT EXISTS idx_ce_org_date ON conversation_errors(organization_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ce_provider ON conversation_errors(organization_id, provider, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ce_severity ON conversation_errors(organization_id, severity, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ce_call ON conversation_errors(call_history_id);
CREATE INDEX IF NOT EXISTS idx_ce_session ON conversation_errors(session_id);
