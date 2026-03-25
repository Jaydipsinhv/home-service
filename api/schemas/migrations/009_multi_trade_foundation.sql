-- Migration: Multi-Trade Foundation
-- Version: 009
-- Date: 2026-02-27
-- Purpose: Add trades, service catalog, workers, dynamic flow steps,
--          and prompt templates to support all home service trades.
--          Adds trade/worker awareness to jobs, service_slots, entities.

-- ============================================================================
-- SYSTEM-LEVEL CATALOG
-- ============================================================================

-- Trades (Electrical, Plumbing, HVAC, etc.)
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

-- Service categories within a trade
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

-- Service catalog (system-level templates)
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
-- DYNAMIC FLOW & PROMPTS
-- ============================================================================

-- Per-trade step sequences (replaces hardcoded BOOK_JOB_FLOW)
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

-- LLM instruction templates with {{variable}} interpolation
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
-- ORGANIZATION-LEVEL CONFIGURATION
-- ============================================================================

-- Which trades an org offers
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

-- Which services an org offers (from catalog or custom)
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

-- Org-level prompt overrides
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
-- WORKERS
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
-- ALTER EXISTING TABLES
-- ============================================================================

-- Jobs: add trade/service/worker references
ALTER TABLE jobs ADD COLUMN trade_id INTEGER DEFAULT NULL REFERENCES trades(id);
ALTER TABLE jobs ADD COLUMN organization_service_id INTEGER DEFAULT NULL REFERENCES organization_services(id);
ALTER TABLE jobs ADD COLUMN worker_id INTEGER DEFAULT NULL REFERENCES workers(id);

CREATE INDEX IF NOT EXISTS idx_jobs_trade ON jobs(trade_id);
CREATE INDEX IF NOT EXISTS idx_jobs_org_service ON jobs(organization_service_id);
CREATE INDEX IF NOT EXISTS idx_jobs_worker ON jobs(worker_id);
CREATE INDEX IF NOT EXISTS idx_jobs_org_trade ON jobs(organization_id, trade_id, status);

-- Service slots: add trade/worker awareness
ALTER TABLE service_slots ADD COLUMN trade_id INTEGER DEFAULT NULL REFERENCES trades(id);
ALTER TABLE service_slots ADD COLUMN worker_id INTEGER DEFAULT NULL REFERENCES workers(id);

CREATE INDEX IF NOT EXISTS idx_service_slots_trade ON service_slots(organization_id, trade_id, slot_date);
CREATE INDEX IF NOT EXISTS idx_service_slots_worker ON service_slots(worker_id, slot_date);

-- Entities: add optional trade scope
ALTER TABLE entities ADD COLUMN trade_id INTEGER DEFAULT NULL REFERENCES trades(id);
