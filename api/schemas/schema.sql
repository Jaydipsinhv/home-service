-- Home Services Platform Schema
-- Multi-tenant auth + voice agent call tracking + job booking

PRAGMA foreign_keys = OFF;

-- Drop existing tables
DROP TABLE IF EXISTS conversation_errors;
DROP TABLE IF EXISTS service_slots;
DROP TABLE IF EXISTS jobs;
DROP TABLE IF EXISTS call_history;
DROP TABLE IF EXISTS entities;
DROP TABLE IF EXISTS agents;
DROP TABLE IF EXISTS auth_users;
DROP TABLE IF EXISTS auth_roles;
DROP TABLE IF EXISTS organizations;

-- ============================================================================
-- ORGANIZATIONS
-- ============================================================================
CREATE TABLE organizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'suspended', 'inactive')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- ROLES (System templates + org-specific copies)
-- ============================================================================
CREATE TABLE auth_roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER, -- NULL = system template
    name TEXT NOT NULL,
    description TEXT,
    permissions TEXT, -- JSON: {"users":{"view":true,"create":true,...},...}
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

-- ============================================================================
-- USERS
-- ============================================================================
CREATE TABLE auth_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER, -- NULL for super admin
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role_id INTEGER NOT NULL,
    is_super_admin BOOLEAN DEFAULT FALSE,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES auth_roles(id)
);

-- ============================================================================
-- AGENTS
-- ============================================================================
CREATE TABLE agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    prompt TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

-- ============================================================================
-- ENTITIES (Campaigns - web, inbound, outbound)
-- ============================================================================
CREATE TABLE entities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    type TEXT NOT NULL CHECK(type IN ('web', 'inbound', 'outbound')),

    -- Web widget fields (only used when type = 'web')
    public_key TEXT UNIQUE,
    secret_key TEXT,
    allowed_domains TEXT,  -- JSON array: ["example.com", "*.example.com"]
    button_position TEXT DEFAULT 'bottom-right',
    button_color TEXT DEFAULT '#3B82F6',
    button_icon TEXT DEFAULT 'phone',
    widget_title TEXT DEFAULT 'Talk to us',
    widget_subtitle TEXT,

    -- Optional trade scope (NULL = handles all org trades)
    trade_id INTEGER DEFAULT NULL,

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE CASCADE,
    FOREIGN KEY (trade_id) REFERENCES trades(id)
);

-- ============================================================================
-- CALL HISTORY (Simplified - combines call_history, costs, outcomes)
-- ============================================================================
CREATE TABLE call_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id INTEGER NOT NULL,
    organization_id INTEGER NOT NULL,

    -- Twilio identifiers
    call_sid TEXT,
    stream_sid TEXT,

    -- Phone numbers (E.164 format)
    phone_from TEXT,
    phone_to TEXT,

    -- Call timing
    call_start DATETIME,
    call_end DATETIME,
    call_duration INTEGER DEFAULT 0, -- in seconds

    -- Call metadata
    call_status TEXT, -- 'completed', 'failed', 'busy', 'no-answer', etc.
    call_type TEXT NOT NULL CHECK(call_type IN ('web', 'inbound', 'outbound')),

    -- Audio & Transcript storage (R2 keys or URLs)
    call_audio TEXT DEFAULT NULL,
    call_transcript TEXT DEFAULT NULL,
    call_summary TEXT DEFAULT NULL,

    -- Token usage (JSON)
    openai_tokens TEXT DEFAULT NULL,

    -- Cost tracking
    openai_cost DECIMAL(10,4) DEFAULT 0.0000,
    transcript_cost DECIMAL(10,4) DEFAULT 0.0000,
    outcome_cost DECIMAL(10,4) DEFAULT 0.0000,
    deepgram_cost DECIMAL(10,4) DEFAULT 0.0000,
    elevenlabs_cost DECIMAL(10,4) DEFAULT 0.0000,
    total_cost DECIMAL(10,4) GENERATED ALWAYS AS (
        COALESCE(openai_cost, 0) + COALESCE(transcript_cost, 0) + COALESCE(outcome_cost, 0) + COALESCE(deepgram_cost, 0) + COALESCE(elevenlabs_cost, 0)
    ) STORED,

    -- Outcome (simplified - only captured_data)
    captured_data TEXT DEFAULT NULL, -- JSON with captured data from call

    -- Call event log (JSON) - turn-by-turn debugging data
    call_events TEXT DEFAULT NULL,

    -- Dashboard analytics (denormalized from captured_data/orchestration state)
    call_intent TEXT DEFAULT NULL,           -- BOOK_JOB, UNKNOWN
    patient_type TEXT DEFAULT NULL,          -- stores customer_type (legacy column name; SQLite can't rename)
    call_outcome TEXT DEFAULT NULL,          -- job_booked, abandoned, escalated, failed, completed_no_action
    end_call_reason TEXT DEFAULT NULL,       -- completed, customer_goodbye, transferred, browser_disconnect, connection_error
    last_step_reached TEXT DEFAULT NULL,     -- Final orchestration step when call ended
    flow_complete INTEGER DEFAULT NULL,      -- 0/1 boolean
    turn_count INTEGER DEFAULT NULL,         -- Total conversation turns
    needs_escalation INTEGER DEFAULT NULL,   -- 0/1 boolean
    escalation_reason TEXT DEFAULT NULL,     -- Why escalation was needed
    total_retries INTEGER DEFAULT NULL,      -- Sum of all field retry counts
    retry_fields TEXT DEFAULT NULL,          -- JSON: {"phone": 1, "service_address": 2}
    action_success INTEGER DEFAULT NULL,     -- 0/1 boolean - did final action succeed
    error_count INTEGER DEFAULT NULL,        -- Total errors during call

    -- Agent performance metrics (persisted at session end)
    avg_response_latency_ms INTEGER DEFAULT NULL,  -- Avg speech-end → response-created (ms)
    max_response_latency_ms INTEGER DEFAULT NULL,  -- Worst turn latency (ms)
    barge_in_count INTEGER DEFAULT 0,              -- Times customer interrupted agent
    total_function_calls INTEGER DEFAULT 0,        -- Number of LLM function calls
    avg_function_call_ms INTEGER DEFAULT NULL,     -- Avg function execution time (ms)
    watchdog_recovery_count INTEGER DEFAULT 0,     -- Times watchdog recovered from silence
    elevenlabs_reconnect_count INTEGER DEFAULT 0,  -- ElevenLabs WebSocket reconnections
    voice_provider TEXT DEFAULT NULL,              -- 'openai' or 'elevenlabs'
    max_error_severity TEXT DEFAULT NULL,          -- Worst error severity (avoids JOIN)

    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

-- ============================================================================
-- INDEXES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_entities_organization ON entities(organization_id);
CREATE INDEX IF NOT EXISTS idx_entities_user ON entities(user_id);
CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(type);
CREATE INDEX IF NOT EXISTS idx_entities_status ON entities(status);
CREATE INDEX IF NOT EXISTS idx_entities_public_key ON entities(public_key);
CREATE INDEX IF NOT EXISTS idx_organizations_slug ON organizations(slug);
CREATE INDEX IF NOT EXISTS idx_organizations_status ON organizations(status);
CREATE INDEX IF NOT EXISTS idx_auth_users_email ON auth_users(email);
CREATE INDEX IF NOT EXISTS idx_auth_users_organization ON auth_users(organization_id);
CREATE INDEX IF NOT EXISTS idx_auth_users_status ON auth_users(status);
CREATE INDEX IF NOT EXISTS idx_auth_roles_organization ON auth_roles(organization_id);
CREATE INDEX IF NOT EXISTS idx_agents_organization ON agents(organization_id);
CREATE INDEX IF NOT EXISTS idx_agents_status ON agents(status);
CREATE INDEX IF NOT EXISTS idx_call_history_entity ON call_history(entity_id);
CREATE INDEX IF NOT EXISTS idx_call_history_organization ON call_history(organization_id);
CREATE INDEX IF NOT EXISTS idx_call_history_call_sid ON call_history(call_sid);
CREATE INDEX IF NOT EXISTS idx_call_history_stream_sid ON call_history(stream_sid);
CREATE INDEX IF NOT EXISTS idx_call_history_call_type ON call_history(call_type);
CREATE INDEX IF NOT EXISTS idx_call_history_call_status ON call_history(call_status);
CREATE INDEX IF NOT EXISTS idx_call_history_created ON call_history(created_at);
CREATE INDEX IF NOT EXISTS idx_ch_org_date_outcome ON call_history(organization_id, created_at, call_outcome);
CREATE INDEX IF NOT EXISTS idx_ch_org_date_intent ON call_history(organization_id, created_at, call_intent);
CREATE INDEX IF NOT EXISTS idx_ch_org_date_pt ON call_history(organization_id, created_at, patient_type);
CREATE INDEX IF NOT EXISTS idx_ch_org_date_step ON call_history(organization_id, created_at, last_step_reached);
CREATE INDEX IF NOT EXISTS idx_ch_org_escalation ON call_history(organization_id, needs_escalation, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_voice_provider ON call_history(organization_id, voice_provider, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_latency ON call_history(organization_id, avg_response_latency_ms, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_barge_in ON call_history(organization_id, barge_in_count, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_max_severity ON call_history(organization_id, max_error_severity, created_at);
CREATE INDEX IF NOT EXISTS idx_ch_org_date_action ON call_history(organization_id, created_at, action_success);

-- ============================================================================
-- TRADES (System-level trade catalog)
-- ============================================================================
CREATE TABLE IF NOT EXISTS trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    icon TEXT DEFAULT NULL,
    description TEXT DEFAULT NULL,
    safety_rules TEXT DEFAULT NULL,
    emergency_keywords TEXT DEFAULT NULL,
    display_order INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trades_slug ON trades(slug);
CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status, display_order);

-- ============================================================================
-- SERVICE CATEGORIES (Groupings within a trade)
-- ============================================================================
CREATE TABLE IF NOT EXISTS service_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trade_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    description TEXT DEFAULT NULL,
    display_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    UNIQUE(trade_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_svc_cat_trade ON service_categories(trade_id);

-- ============================================================================
-- SERVICE CATALOG (Specific services — system-level templates)
-- ============================================================================
CREATE TABLE IF NOT EXISTS service_catalog (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trade_id INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    description TEXT DEFAULT NULL,
    typical_duration_minutes INTEGER DEFAULT 60,
    requires_estimate INTEGER DEFAULT 0,
    emergency_eligible INTEGER DEFAULT 0,
    match_keywords TEXT DEFAULT NULL,
    display_order INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES service_categories(id) ON DELETE CASCADE,
    UNIQUE(category_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_svc_catalog_trade ON service_catalog(trade_id);
CREATE INDEX IF NOT EXISTS idx_svc_catalog_category ON service_catalog(category_id);

-- ============================================================================
-- TRADE FLOW STEPS (Per-trade step sequences — replaces hardcoded flows)
-- ============================================================================
CREATE TABLE IF NOT EXISTS trade_flow_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trade_id INTEGER DEFAULT NULL,
    intent TEXT NOT NULL DEFAULT 'BOOK_JOB',
    step_key TEXT NOT NULL,
    step_order INTEGER NOT NULL,
    is_required INTEGER DEFAULT 1,
    max_retries INTEGER DEFAULT 2,
    validator TEXT DEFAULT NULL,
    collects TEXT DEFAULT NULL,
    requires_action INTEGER DEFAULT 0,
    action_type TEXT DEFAULT NULL,
    continuation_type TEXT DEFAULT 'brief',
    grace_ms INTEGER DEFAULT NULL,

    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    UNIQUE(trade_id, intent, step_key),
    UNIQUE(trade_id, intent, step_order)
);

CREATE INDEX IF NOT EXISTS idx_tfs_trade_intent ON trade_flow_steps(trade_id, intent);

-- ============================================================================
-- PROMPT TEMPLATES (LLM instruction templates with {{variable}} interpolation)
-- ============================================================================
CREATE TABLE IF NOT EXISTS prompt_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trade_id INTEGER DEFAULT NULL,
    template_key TEXT NOT NULL,
    content TEXT NOT NULL,
    description TEXT DEFAULT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    UNIQUE(trade_id, template_key)
);

CREATE INDEX IF NOT EXISTS idx_pt_trade ON prompt_templates(trade_id);
CREATE INDEX IF NOT EXISTS idx_pt_key ON prompt_templates(template_key);

-- ============================================================================
-- ORGANIZATION TRADES (Which trades an org offers)
-- ============================================================================
CREATE TABLE IF NOT EXISTS organization_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    trade_id INTEGER NOT NULL,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    UNIQUE(organization_id, trade_id)
);

CREATE INDEX IF NOT EXISTS idx_org_trades_org ON organization_trades(organization_id);

-- ============================================================================
-- ORGANIZATION SERVICES (Services an org offers — from catalog or custom)
-- ============================================================================
CREATE TABLE IF NOT EXISTS organization_services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    trade_id INTEGER NOT NULL,
    service_catalog_id INTEGER DEFAULT NULL,
    name TEXT NOT NULL,
    description TEXT DEFAULT NULL,
    price_type TEXT DEFAULT 'fixed' CHECK(price_type IN (
        'fixed', 'hourly', 'estimate', 'flat_rate'
    )),
    base_price_cents INTEGER DEFAULT NULL,
    duration_minutes INTEGER DEFAULT 60,
    match_keywords TEXT DEFAULT NULL,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    FOREIGN KEY (service_catalog_id) REFERENCES service_catalog(id),
    UNIQUE(organization_id, service_catalog_id)
);

CREATE INDEX IF NOT EXISTS idx_org_svc_org ON organization_services(organization_id);
CREATE INDEX IF NOT EXISTS idx_org_svc_trade ON organization_services(organization_id, trade_id);

-- ============================================================================
-- ORGANIZATION PROMPTS (Org-level prompt overrides)
-- ============================================================================
CREATE TABLE IF NOT EXISTS organization_prompts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    trade_id INTEGER DEFAULT NULL,
    template_key TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    UNIQUE(organization_id, trade_id, template_key)
);

CREATE INDEX IF NOT EXISTS idx_org_prompts_org ON organization_prompts(organization_id);

-- ============================================================================
-- WORKERS (Technicians who perform services)
-- ============================================================================
CREATE TABLE IF NOT EXISTS workers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    organization_id INTEGER NOT NULL,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    phone TEXT DEFAULT NULL,
    email TEXT DEFAULT NULL,
    status TEXT DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'on_leave')),
    notes TEXT DEFAULT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_workers_org ON workers(organization_id);
CREATE INDEX IF NOT EXISTS idx_workers_status ON workers(organization_id, status);

-- ============================================================================
-- WORKER TRADES (Which trades each worker can perform)
-- ============================================================================
CREATE TABLE IF NOT EXISTS worker_trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    worker_id INTEGER NOT NULL,
    trade_id INTEGER NOT NULL,
    is_primary INTEGER DEFAULT 1,

    FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
    FOREIGN KEY (trade_id) REFERENCES trades(id) ON DELETE CASCADE,
    UNIQUE(worker_id, trade_id)
);

CREATE INDEX IF NOT EXISTS idx_worker_trades_worker ON worker_trades(worker_id);
CREATE INDEX IF NOT EXISTS idx_worker_trades_trade ON worker_trades(trade_id);

-- ============================================================================
-- JOBS (Voice-booked service jobs)
-- ============================================================================
CREATE TABLE jobs (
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
    call_history_id INTEGER DEFAULT NULL,  -- FK to call_history (set post-session)
    booked_via TEXT DEFAULT 'voice_agent', -- 'voice_agent', 'web', 'phone', 'manual'
    preferred_time TEXT DEFAULT NULL,       -- Customer's original preference ("morning", "next Tuesday")
    duration_minutes INTEGER DEFAULT 60,   -- Service visit duration in minutes

    -- Trade/service/worker references
    trade_id INTEGER DEFAULT NULL,
    organization_service_id INTEGER DEFAULT NULL,
    worker_id INTEGER DEFAULT NULL,

    -- Timestamps
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    -- Foreign keys
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (call_history_id) REFERENCES call_history(id),
    FOREIGN KEY (trade_id) REFERENCES trades(id),
    FOREIGN KEY (organization_service_id) REFERENCES organization_services(id),
    FOREIGN KEY (worker_id) REFERENCES workers(id)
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
CREATE INDEX IF NOT EXISTS idx_jobs_call_history ON jobs(call_history_id);
CREATE INDEX IF NOT EXISTS idx_jobs_session ON jobs(session_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_session_slot ON jobs(session_id, slot_id) WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS idx_jobs_trade ON jobs(trade_id);
CREATE INDEX IF NOT EXISTS idx_jobs_org_service ON jobs(organization_service_id);
CREATE INDEX IF NOT EXISTS idx_jobs_worker ON jobs(worker_id);
CREATE INDEX IF NOT EXISTS idx_jobs_org_trade ON jobs(organization_id, trade_id, status);

-- ============================================================================
-- SERVICE SLOTS (Track which slots are booked)
-- ============================================================================
CREATE TABLE service_slots (
    id TEXT PRIMARY KEY,                   -- e.g., slot_2026-03-01_0900
    organization_id INTEGER NOT NULL,
    slot_date TEXT NOT NULL,               -- YYYY-MM-DD
    slot_time TEXT NOT NULL,               -- HH:MM (24h format)
    is_booked INTEGER DEFAULT 0,           -- 0 = available, 1 = booked
    job_id TEXT,                           -- FK to jobs if booked
    trade_id INTEGER DEFAULT NULL,
    worker_id INTEGER DEFAULT NULL,

    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
    FOREIGN KEY (job_id) REFERENCES jobs(id),
    FOREIGN KEY (trade_id) REFERENCES trades(id),
    FOREIGN KEY (worker_id) REFERENCES workers(id)
);

CREATE INDEX IF NOT EXISTS idx_service_slots_org_date ON service_slots(organization_id, slot_date);
CREATE INDEX IF NOT EXISTS idx_service_slots_booked ON service_slots(is_booked, slot_date);
CREATE INDEX IF NOT EXISTS idx_service_slots_job ON service_slots(job_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_service_slots_unique_booking ON service_slots(organization_id, slot_date, slot_time) WHERE is_booked = 1;
CREATE INDEX IF NOT EXISTS idx_service_slots_trade ON service_slots(organization_id, trade_id, slot_date);
CREATE INDEX IF NOT EXISTS idx_service_slots_worker ON service_slots(worker_id, slot_date);

-- ============================================================================
-- CONVERSATION ERRORS (Per-error tracking for dashboard analytics)
-- ============================================================================
CREATE TABLE conversation_errors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    call_history_id INTEGER,               -- FK, set at session end
    organization_id INTEGER NOT NULL,
    entity_id INTEGER,
    session_id TEXT NOT NULL,              -- DO session ID

    -- Error classification
    provider TEXT NOT NULL,                -- 'openai', 'elevenlabs', 'deepgram', 'booking', 'system'
    error_code TEXT NOT NULL,              -- 'system_busy', 'rate_limit', 'connection_failed', etc.
    error_message TEXT,                    -- Truncated (500 chars max)
    severity TEXT NOT NULL DEFAULT 'medium', -- 'low', 'medium', 'high', 'critical'
    category TEXT NOT NULL,                -- From ErrorCategory enum

    -- Context
    step TEXT,                             -- Orchestration step when error occurred
    resolved INTEGER DEFAULT 0,           -- Was the error recovered from?
    error_details TEXT DEFAULT NULL,       -- JSON: TrackedError.details (2000 chars max)

    -- Timestamps
    occurred_at TEXT NOT NULL,             -- When error happened during the call
    created_at TEXT DEFAULT (datetime('now')),

    FOREIGN KEY (call_history_id) REFERENCES call_history(id)
);

-- Conversation errors indexes
CREATE INDEX IF NOT EXISTS idx_ce_org_date ON conversation_errors(organization_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ce_provider ON conversation_errors(organization_id, provider, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ce_severity ON conversation_errors(organization_id, severity, occurred_at);
CREATE INDEX IF NOT EXISTS idx_ce_call ON conversation_errors(call_history_id);
CREATE INDEX IF NOT EXISTS idx_ce_session ON conversation_errors(session_id);

-- ============================================================================
-- SEED DATA
-- ============================================================================

-- Super Admin Organization
INSERT INTO organizations (id, name, slug, status) VALUES
(1, 'Super Admin', 'super-admin', 'active');

-- System role templates (organization_id = NULL)
-- These get copied when a new organization is created
INSERT INTO auth_roles (id, organization_id, name, description, permissions) VALUES
(1, NULL, 'Admin', 'Full organization access', '{"users":{"view":true,"create":true,"edit":true,"delete":true},"settings":{"view":true,"edit":true}}'),
(2, NULL, 'User', 'Standard user access', '{"users":{"view":true,"create":false,"edit":false,"delete":false},"settings":{"view":true,"edit":false}}');

-- Super Admin org roles (copy of system templates)
INSERT INTO auth_roles (id, organization_id, name, description, permissions) VALUES
(3, 1, 'Admin', 'Full organization access', '{"users":{"view":true,"create":true,"edit":true,"delete":true},"settings":{"view":true,"edit":true}}'),
(4, 1, 'User', 'Standard user access', '{"users":{"view":true,"create":false,"edit":false,"delete":false},"settings":{"view":true,"edit":false}}');

-- Super admin account (belongs to Super Admin org)
-- Password: Admin123!
INSERT INTO auth_users (id, organization_id, first_name, last_name, email, password, role_id, is_super_admin, status) VALUES
(1, 1, 'Super', 'Admin', 'superadmin@example.com', '$2a$12$Mz7wEBv0Lip1PDJ2gkSvcewp63DZYloryXQmR4ChbRmBkUCfoemY6', 3, TRUE, 'active');

PRAGMA foreign_keys = ON;
