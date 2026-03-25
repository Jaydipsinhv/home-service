-- Migration: Home Services
-- Version: 007
-- Date: 2026-02-13
-- Purpose: Replace healthcare appointment tables with home services job booking.
--          This migration is for upgrading existing databases.
--          Fresh databases use schema.sql which already includes these tables.

-- ============================================================================
-- DROP LEGACY HEALTHCARE TABLES
-- ============================================================================

DROP TABLE IF EXISTS time_slots;
DROP TABLE IF EXISTS doctor_exceptions;
DROP TABLE IF EXISTS doctor_schedules;
DROP TABLE IF EXISTS doctor_appointment_types;
DROP TABLE IF EXISTS appointment_types;
DROP TABLE IF EXISTS doctors;
DROP TABLE IF EXISTS clinics;
DROP TABLE IF EXISTS patients;
DROP TABLE IF EXISTS appointments;

-- ============================================================================
-- JOBS (Voice-booked service jobs)
-- ============================================================================
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    organization_id INTEGER NOT NULL,

    -- Unique confirmation number for customer reference
    confirmation_number TEXT UNIQUE NOT NULL,

    -- Slot reference
    slot_id TEXT NOT NULL,

    -- Customer information
    customer_first_name TEXT NOT NULL,
    customer_last_name TEXT NOT NULL,
    customer_phone TEXT,

    -- Service details
    service_type TEXT NOT NULL,
    problem_description TEXT,
    service_address TEXT NOT NULL,

    -- Scheduling
    scheduled_date TEXT NOT NULL,          -- YYYY-MM-DD
    scheduled_time TEXT NOT NULL,          -- HH:MM (24h format)

    -- Job status
    status TEXT DEFAULT 'scheduled' CHECK(status IN (
        'scheduled',      -- Active upcoming job
        'completed',      -- Service was performed
        'cancelled',      -- Customer cancelled
        'no_show'         -- Customer wasn't available
    )),

    -- Booking metadata
    session_id TEXT,                       -- Call session that created this booking

    -- Timestamps
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    -- Foreign keys
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

-- Jobs indexes
CREATE INDEX IF NOT EXISTS idx_jobs_org ON jobs(organization_id);
CREATE INDEX IF NOT EXISTS idx_jobs_confirmation ON jobs(confirmation_number);
CREATE INDEX IF NOT EXISTS idx_jobs_customer_name ON jobs(LOWER(customer_first_name), LOWER(customer_last_name));
CREATE INDEX IF NOT EXISTS idx_jobs_customer_phone ON jobs(customer_phone);
CREATE INDEX IF NOT EXISTS idx_jobs_date ON jobs(scheduled_date);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_upcoming ON jobs(organization_id, status, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_jobs_slot ON jobs(slot_id, status);

-- ============================================================================
-- SERVICE SLOTS (Track which slots are booked)
-- ============================================================================
CREATE TABLE IF NOT EXISTS service_slots (
    id TEXT PRIMARY KEY,                   -- e.g., slot_2026-03-01_0900
    organization_id INTEGER NOT NULL,
    slot_date TEXT NOT NULL,               -- YYYY-MM-DD
    slot_time TEXT NOT NULL,               -- HH:MM (24h format)
    is_booked INTEGER DEFAULT 0,           -- 0 = available, 1 = booked
    job_id TEXT,                           -- FK to jobs if booked

    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (job_id) REFERENCES jobs(id)
);

CREATE INDEX IF NOT EXISTS idx_service_slots_org_date ON service_slots(organization_id, slot_date);
CREATE INDEX IF NOT EXISTS idx_service_slots_booked ON service_slots(is_booked, slot_date);
