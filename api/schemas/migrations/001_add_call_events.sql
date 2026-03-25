-- Migration: Add call_events column for turn-by-turn event logging
-- Version: 001
-- Date: 2026-02-10
-- Purpose: Store trimmed call event log for debugging and analytics

ALTER TABLE call_history ADD COLUMN call_events TEXT DEFAULT NULL;
