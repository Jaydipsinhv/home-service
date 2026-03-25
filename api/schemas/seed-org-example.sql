-- Seed: Example Organization Onboarding
-- Purpose: Template for onboarding a new multi-trade organization
-- Run after schema.sql, seed-trades.sql, and seed-flows.sql
--
-- This example creates a multi-trade org ("Acme Home Services") with:
--   - 2 trades enabled (Electrical + Plumbing)
--   - 6 services configured with match_keywords
--   - 3 workers with trade assignments
--   - 1 agent
--   - 2 entities (one per-trade, one general)
--
-- To onboard a real org, copy this file and replace the values.
-- Trade IDs reference seed-trades.sql: 1=Electrical, 2=Plumbing, 3=HVAC, etc.

-- ============================================================================
-- 1. ORGANIZATION
-- ============================================================================

INSERT INTO organizations (name, slug, status) VALUES
('Acme Home Services', 'acme-home-services', 'active');

-- Store the org ID for subsequent inserts
-- In D1/SQLite, use last_insert_rowid() or replace with the actual ID.

-- ============================================================================
-- 2. ADMIN USER (org owner)
-- ============================================================================

-- Note: Password should be set via the auth API, not in seed data.
-- This creates the user record only. Adjust organization_id to match.
-- role_id 1 assumes a default "admin" role exists (created by your auth seed).
INSERT INTO auth_users (organization_id, first_name, last_name, email, password, role_id, status) VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'Acme', 'Admin', 'admin@acmehome.com',
 '$2a$10$placeholder_hash_replace_via_api', 1, 'active');

-- ============================================================================
-- 3. ENABLE TRADES
-- ============================================================================

INSERT INTO organization_trades (organization_id, trade_id, status) VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'), 'active'),
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'plumbing'), 'active');

-- ============================================================================
-- 4. ORGANIZATION SERVICES (with match_keywords for auto-resolution)
-- ============================================================================

-- Electrical services (8 services covering all major categories)
INSERT INTO organization_services
  (organization_id, trade_id, name, description, price_type, base_price_cents, duration_minutes, match_keywords)
VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'Outlet & Switch Services', 'Install, repair, or replace outlets, switches, GFCI, USB outlets',
 'fixed', 12500, 60,
 '["outlet","switch","plug","socket","outlet repair","switch repair","broken outlet","dead outlet","outlet not working","light switch","dimmer","gfci","usb outlet","receptacle"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'Panel & Circuit Breaker', 'Panel upgrades, breaker replacement, sub-panels, add circuits',
 'estimate', NULL, 240,
 '["panel","panel upgrade","breaker panel","electrical panel","fuse box","circuit breaker","add circuit","breaker","tripping","sub panel","200 amp","100 amp"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'Lighting Installation', 'Light fixtures, ceiling fans, recessed lights, outdoor lighting',
 'fixed', 15000, 90,
 '["light","light fixture","ceiling fan","recessed light","chandelier","track lighting","install light","outdoor light","can light","pendant","fan","under cabinet"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'Wiring & Rewiring', 'New circuits, whole-house rewiring, appliance circuits, outdoor wiring',
 'estimate', NULL, 180,
 '["wiring","rewire","rewiring","new circuit","dedicated circuit","old wiring","knob and tube","aluminum wiring","run a line","appliance circuit","dryer circuit","stove circuit","240 volt","220","outdoor wiring","hot tub","pool","spa"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'General Troubleshooting', 'Diagnose electrical issues, flickering lights, power problems',
 'fixed', 9900, 60,
 '["troubleshoot","not working","problem","electrical issue","something wrong","diagnose","flickering","dimming","intermittent","acting up","power outage","no power","power out","half the house","partial outage","buzzing","humming"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'Safety & Inspection', 'Electrical inspections, smoke detectors, surge protection, code compliance',
 'fixed', 14900, 90,
 '["inspection","safety check","electrical check","code compliance","smoke detector","carbon monoxide","co detector","surge protector","code violation","grounding","ground"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'EV Charger Installation', 'Electric vehicle charger installation and panel upgrades for EV',
 'estimate', NULL, 180,
 '["ev charger","ev charging","electric vehicle","tesla charger","level 2","car charger","charging station"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'electrical'),
 'Smart Home & Low Voltage', 'Smart thermostats, doorbells, home automation, network wiring',
 'fixed', 12500, 60,
 '["smart thermostat","nest","ecobee","smart home","home automation","doorbell camera","ring","video doorbell","network wiring","cat6","ethernet"]');

-- Plumbing services (6 services covering all major categories)
INSERT INTO organization_services
  (organization_id, trade_id, name, description, price_type, base_price_cents, duration_minutes, match_keywords)
VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'plumbing'),
 'Drain Cleaning', 'Clear clogged drains, sewer line cleaning',
 'fixed', 15000, 60,
 '["clogged drain","drain cleaning","slow drain","blocked drain","backed up","drain clog","sewer","main line"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'plumbing'),
 'Pipe Repair & Leak Fix', 'Repair or replace leaking, frozen, or burst pipes, water line repair',
 'fixed', 22500, 120,
 '["leaking pipe","pipe repair","broken pipe","pipe leak","burst pipe","frozen pipe","dripping","water line","water leak","leak"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'plumbing'),
 'Water Heater Service', 'Repair, maintain, or replace water heaters (tank and tankless)',
 'estimate', NULL, 120,
 '["water heater","no hot water","hot water tank","tankless","water heater repair","water heater replace"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'plumbing'),
 'Fixture Installation', 'Install or repair faucets, sinks, toilets, showers, tubs',
 'fixed', 17500, 90,
 '["faucet","sink","toilet","shower","tub","bathtub","fixture","tap","toilet repair","running toilet","toilet install","faucet install","shower head","shower valve"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'plumbing'),
 'Gas Line Services', 'Gas line repair, installation, and leak detection',
 'estimate', NULL, 120,
 '["gas line","gas leak","gas pipe","gas smell","gas repair","gas install","gas hookup","gas for stove","gas for dryer"]'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM trades WHERE slug = 'plumbing'),
 'General Plumbing', 'Water pressure issues, garbage disposal, sump pump, general troubleshooting',
 'fixed', 14900, 60,
 '["water pressure","low pressure","garbage disposal","disposal","sump pump","plumbing problem","plumbing issue","not working","something wrong"]');

-- ============================================================================
-- 5. WORKERS
-- ============================================================================

INSERT INTO workers (organization_id, first_name, last_name, phone, email, status, notes) VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'Mike', 'Johnson', '555-0101', 'mike@acmehome.com', 'active', 'Lead electrician, 10+ years experience'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'Sarah', 'Chen', '555-0102', 'sarah@acmehome.com', 'active', 'Master plumber, licensed'),

((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'Tom', 'Williams', '555-0103', 'tom@acmehome.com', 'active', 'Journeyman - electrical and plumbing');

-- ============================================================================
-- 6. WORKER TRADE ASSIGNMENTS
-- ============================================================================

-- Mike: Electrical only
INSERT INTO worker_trades (worker_id, trade_id, is_primary) VALUES
((SELECT id FROM workers WHERE email = 'mike@acmehome.com'),
 (SELECT id FROM trades WHERE slug = 'electrical'), 1);

-- Sarah: Plumbing only
INSERT INTO worker_trades (worker_id, trade_id, is_primary) VALUES
((SELECT id FROM workers WHERE email = 'sarah@acmehome.com'),
 (SELECT id FROM trades WHERE slug = 'plumbing'), 1);

-- Tom: Both trades (electrical primary)
INSERT INTO worker_trades (worker_id, trade_id, is_primary) VALUES
((SELECT id FROM workers WHERE email = 'tom@acmehome.com'),
 (SELECT id FROM trades WHERE slug = 'electrical'), 1),
((SELECT id FROM workers WHERE email = 'tom@acmehome.com'),
 (SELECT id FROM trades WHERE slug = 'plumbing'), 0);

-- ============================================================================
-- 7. AGENT
-- ============================================================================

INSERT INTO agents (organization_id, name, description, status) VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'Alex', 'Voice agent for Acme Home Services', 'active');

-- ============================================================================
-- 8. ENTITIES (Phone Lines / Web Widgets)
-- ============================================================================

-- Entity 1: General line (handles all trades, auto-detects from conversation)
INSERT INTO entities
  (organization_id, user_id, name, description, status, type, public_key, trade_id)
VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM auth_users WHERE email = 'admin@acmehome.com'),
 'Main Line', 'General intake - handles all trades', 'active', 'inbound',
 'pk_acme_main', NULL);

-- Entity 2: Electrical-only line (pre-scoped to electrical trade)
INSERT INTO entities
  (organization_id, user_id, name, description, status, type, public_key, trade_id)
VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM auth_users WHERE email = 'admin@acmehome.com'),
 'Electrical Line', 'Dedicated electrical service line', 'active', 'inbound',
 'pk_acme_electrical',
 (SELECT id FROM trades WHERE slug = 'electrical'));

-- Entity 3: Web widget (for test console at /test)
INSERT INTO entities
  (organization_id, user_id, name, description, status, type, public_key, trade_id)
VALUES
((SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 (SELECT id FROM auth_users WHERE email = 'admin@acmehome.com'),
 'Web Widget', 'Web-based voice agent widget for testing', 'active', 'web',
 'pk_acme_web_test', NULL);

-- ============================================================================
-- 9. TEST APPOINTMENTS (for testing MANAGE_APPOINTMENT flow)
-- ============================================================================

INSERT INTO jobs (id, organization_id, confirmation_number, slot_id, customer_first_name, customer_last_name, customer_phone, service_type, problem_description, service_address, scheduled_date, scheduled_time, status, booked_via)
VALUES
('test-job-1',
 (SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'JOB-TEST01', 'slot_2026-03-20_0900', 'John', 'Smith', '5551234567',
 'Electrical Troubleshooting', 'Outlets not working in kitchen',
 '123 Main Street, Anytown', '2026-03-20', '09:00', 'scheduled', 'manual'),

('test-job-2',
 (SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'JOB-TEST02', 'slot_2026-03-22_1400', 'John', 'Smith', '5551234567',
 'Panel Upgrade', 'Need 200 amp panel upgrade',
 '123 Main Street, Anytown', '2026-03-22', '14:00', 'scheduled', 'manual'),

('test-job-3',
 (SELECT id FROM organizations WHERE slug = 'acme-home-services'),
 'JOB-TEST03', 'slot_2026-03-25_1000', 'Jane', 'Doe', '5559876543',
 'Ceiling Fan Installation', 'Install new ceiling fan in living room',
 '456 Oak Avenue, Anytown', '2026-03-25', '10:00', 'scheduled', 'manual');

-- ============================================================================
-- VERIFICATION QUERIES (uncomment to verify)
-- ============================================================================

-- SELECT 'Org trades:' as label, COUNT(*) as count FROM organization_trades
--   WHERE organization_id = (SELECT id FROM organizations WHERE slug = 'acme-home-services');

-- SELECT 'Org services:' as label, COUNT(*) as count FROM organization_services
--   WHERE organization_id = (SELECT id FROM organizations WHERE slug = 'acme-home-services');

-- SELECT 'Workers:' as label, COUNT(*) as count FROM workers
--   WHERE organization_id = (SELECT id FROM organizations WHERE slug = 'acme-home-services');

-- SELECT 'Worker trade assignments:' as label, COUNT(*) as count FROM worker_trades wt
--   JOIN workers w ON wt.worker_id = w.id
--   WHERE w.organization_id = (SELECT id FROM organizations WHERE slug = 'acme-home-services');

-- SELECT 'Entities:' as label, COUNT(*) as count FROM entities
--   WHERE organization_id = (SELECT id FROM organizations WHERE slug = 'acme-home-services');
