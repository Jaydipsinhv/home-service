/**
 * TypeScript interfaces for multi-trade database tables.
 *
 * Tables: trades, service_categories, service_catalog, trade_flow_steps,
 *         prompt_templates, organization_trades, organization_services,
 *         organization_prompts, workers, worker_trades
 */

// ============================================================================
// TRADES (System-level trade catalog)
// ============================================================================

export interface TradeRow {
  id: number;
  name: string;
  slug: string;
  icon: string | null;
  description: string | null;
  safety_rules: string | null;        // JSON array of safety rule strings
  emergency_keywords: string | null;   // JSON array of emergency keyword strings
  display_order: number;
  status: 'active' | 'inactive';
  created_at: string;
}

// ============================================================================
// SERVICE CATEGORIES (Groupings within a trade)
// ============================================================================

export interface ServiceCategoryRow {
  id: number;
  trade_id: number;
  name: string;
  slug: string;
  description: string | null;
  display_order: number;
  created_at: string;
}

// ============================================================================
// SERVICE CATALOG (Specific services — system-level templates)
// ============================================================================

export interface ServiceCatalogRow {
  id: number;
  trade_id: number;
  category_id: number;
  name: string;
  slug: string;
  description: string | null;
  typical_duration_minutes: number;
  requires_estimate: number;           // 0 or 1
  emergency_eligible: number;          // 0 or 1
  match_keywords: string | null;       // JSON array of keyword strings
  display_order: number;
  status: 'active' | 'inactive';
  created_at: string;
}

// ============================================================================
// TRADE FLOW STEPS (Per-trade step sequences)
// ============================================================================

export interface TradeFlowStepRow {
  id: number;
  trade_id: number | null;            // NULL = universal default
  intent: string;                      // e.g., 'BOOK_JOB'
  step_key: string;                    // e.g., 'service_type', 'full_name'
  step_order: number;
  is_required: number;                 // 0 or 1
  max_retries: number;
  validator: string | null;            // validator function name
  collects: string | null;             // data field this step collects
  requires_action: number;             // 0 or 1
  action_type: string | null;          // e.g., 'get_availability', 'create_job'
  continuation_type: string;           // 'brief' | 'none' | etc.
  grace_ms: number | null;
}

// ============================================================================
// PROMPT TEMPLATES (LLM instruction templates)
// ============================================================================

export interface PromptTemplateRow {
  id: number;
  trade_id: number | null;            // NULL = universal default
  template_key: string;                // e.g., 'step.greeting', 'system_prompt'
  content: string;                     // Template with {{variable}} placeholders
  description: string | null;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// ORGANIZATION TRADES (Which trades an org offers)
// ============================================================================

export interface OrganizationTradeRow {
  id: number;
  organization_id: number;
  trade_id: number;
  status: 'active' | 'inactive';
  created_at: string;
}

/** Joined result when loading org trades with trade details */
export interface OrganizationTradeWithDetails extends OrganizationTradeRow {
  trade_name: string;
  trade_slug: string;
  trade_icon: string | null;
  trade_description: string | null;
}

// ============================================================================
// ORGANIZATION SERVICES (Services an org offers)
// ============================================================================

export interface OrganizationServiceRow {
  id: number;
  organization_id: number;
  trade_id: number;
  service_catalog_id: number | null;
  name: string;
  description: string | null;
  price_type: 'fixed' | 'hourly' | 'estimate' | 'flat_rate';
  base_price_cents: number | null;
  duration_minutes: number;
  match_keywords: string | null;       // JSON array of keyword strings
  status: 'active' | 'inactive';
  created_at: string;
  updated_at: string;
}

// ============================================================================
// ORGANIZATION PROMPTS (Org-level prompt overrides)
// ============================================================================

export interface OrganizationPromptRow {
  id: number;
  organization_id: number;
  trade_id: number | null;
  template_key: string;
  content: string;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// WORKERS (Technicians who perform services)
// ============================================================================

export interface WorkerRow {
  id: number;
  organization_id: number;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string | null;
  status: 'active' | 'inactive' | 'on_leave';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// WORKER TRADES (Which trades each worker can perform)
// ============================================================================

export interface WorkerTradeRow {
  id: number;
  worker_id: number;
  trade_id: number;
  is_primary: number;                  // 0 or 1
}

/** Joined result when loading workers with their trades */
export interface WorkerWithTrades extends WorkerRow {
  trades: Array<{
    trade_id: number;
    trade_name: string;
    is_primary: number;
  }>;
}
