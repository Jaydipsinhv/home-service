-- Migration: Add Deepgram ASR and ElevenLabs TTS cost columns
-- Version: 002
-- Date: 2026-02-10
-- Purpose: Track per-call costs for Deepgram speech-to-text and ElevenLabs text-to-speech

-- New cost columns alongside existing openai_cost, transcript_cost, outcome_cost
ALTER TABLE call_history ADD COLUMN deepgram_cost DECIMAL(10,4) DEFAULT 0.0000;
ALTER TABLE call_history ADD COLUMN elevenlabs_cost DECIMAL(10,4) DEFAULT 0.0000;

-- NOTE: schema.sql defines total_cost as a GENERATED column summing all 5 costs.
-- When applying this migration to an older database, the existing total_cost formula
-- may only sum 3 columns. SQLite cannot ALTER a GENERATED column, so dashboard
-- queries compute the full total explicitly from all 5 cost columns.
