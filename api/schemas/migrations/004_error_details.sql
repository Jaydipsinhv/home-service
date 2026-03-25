-- Migration 004: Improve error storage for debugging
-- Adds error_details JSON column to store TrackedError.details context dict
-- (provider-specific data like args, response IDs, request details)

ALTER TABLE conversation_errors ADD COLUMN error_details TEXT DEFAULT NULL;
