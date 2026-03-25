-- Seed: Trade Catalog
-- Purpose: System-level trades, service categories, and service catalog
-- Run after schema.sql to populate the trade catalog

-- ============================================================================
-- TRADES (12 major US home service trades)
-- ============================================================================

INSERT INTO trades (name, slug, icon, description, safety_rules, emergency_keywords, display_order) VALUES
('Electrical', 'electrical', 'zap',
  'Electrical systems, wiring, panels, outlets, lighting',
  '["NEVER diagnose electrical issues or give repair advice","NEVER estimate pricing","NEVER advise the customer to do any electrical work themselves"]',
  '["fire","smoke","sparking","burning smell","shock","electrocuted","arcing","melting","flames"]',
  1),
('Plumbing', 'plumbing', 'droplets',
  'Water systems, drains, pipes, fixtures, water heaters',
  '["NEVER diagnose plumbing issues or give repair advice","NEVER estimate pricing","If customer reports active flooding or gas smell, escalate immediately"]',
  '["flooding","burst pipe","gas smell","sewage","water everywhere","gushing","no water"]',
  2),
('HVAC', 'hvac', 'thermometer',
  'Heating, ventilation, air conditioning, ductwork',
  '["NEVER diagnose HVAC issues or give repair advice","NEVER estimate pricing","If customer reports gas smell or CO alarm, escalate immediately"]',
  '["gas smell","carbon monoxide","co alarm","no heat in winter","no cooling extreme heat","smoke from unit"]',
  3),
('Landscaping', 'landscaping', 'trees',
  'Lawn care, garden design, irrigation, tree services',
  '["NEVER give plant diagnosis advice","NEVER estimate pricing"]',
  '["fallen tree on house","tree on power line","sinkhole"]',
  4),
('Cleaning', 'cleaning', 'sparkles',
  'House cleaning, deep cleaning, carpet, window cleaning',
  '["NEVER estimate pricing without inspection details","Ask about pets and allergies for chemical sensitivities"]',
  NULL,
  5),
('Pest Control', 'pest-control', 'bug',
  'Insect control, rodent removal, termite treatment',
  '["NEVER identify pest species from description alone","NEVER recommend DIY pesticide use","Ask if anyone in household has chemical sensitivities"]',
  '["snake","swarm","bees in wall","wasps attacking","rodent infestation"]',
  6),
('Roofing', 'roofing', 'home',
  'Roof repair, replacement, inspection, gutters',
  '["NEVER advise customer to go on their roof","NEVER estimate pricing without inspection","Most roofing requires on-site estimate"]',
  '["roof collapsed","active leak during storm","tree fell on roof","hole in roof"]',
  7),
('Painting', 'painting', 'paintbrush',
  'Interior and exterior painting, staining, wallpaper',
  '["NEVER estimate pricing without knowing square footage and surface condition","Ask about lead paint concerns for homes built before 1978"]',
  NULL,
  8),
('Carpentry', 'carpentry', 'hammer',
  'Woodwork, framing, cabinetry, handyman services',
  '["NEVER estimate pricing for structural work without inspection","Structural work may require permits — note this for the technician"]',
  '["structural damage","floor collapsing","wall cracking","support beam"]',
  9),
('Appliance Repair', 'appliance-repair', 'wrench',
  'Washer, dryer, dishwasher, refrigerator, oven repair',
  '["NEVER diagnose appliance issues remotely","Ask for appliance brand and model if customer knows it","Ask if appliance is under warranty"]',
  '["gas smell from stove","appliance smoking","appliance on fire","sparking appliance"]',
  10),
('Garage Door', 'garage-door', 'door-open',
  'Garage door repair, installation, opener, springs',
  '["NEVER advise customer to fix garage door springs themselves — they are under extreme tension","NEVER estimate pricing for spring replacement without inspection"]',
  '["door fell","spring snapped","door stuck open cant secure home","cable snapped"]',
  11),
('Locksmith', 'locksmith', 'key-round',
  'Lock repair, rekey, installation, emergency lockout',
  '["Verify customer identity for lockout calls — ask if they can provide proof of residence","NEVER give lock-picking advice"]',
  '["locked out","cant get in","break in","lock broken after attempted break in","keys locked in car"]',
  12);

-- ============================================================================
-- ELECTRICAL — Categories & Services (full detail)
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), 'Panel & Circuit Breaker',  'panel-circuit-breaker',  1),
((SELECT id FROM trades WHERE slug='electrical'), 'Outlets & Switches',       'outlets-switches',       2),
((SELECT id FROM trades WHERE slug='electrical'), 'Lighting',                 'lighting',               3),
((SELECT id FROM trades WHERE slug='electrical'), 'Wiring',                   'wiring',                 4),
((SELECT id FROM trades WHERE slug='electrical'), 'Safety & Inspection',      'safety-inspection',      5),
((SELECT id FROM trades WHERE slug='electrical'), 'EV Charging',              'ev-charging',            6),
((SELECT id FROM trades WHERE slug='electrical'), 'Generator',                'generator',              7),
((SELECT id FROM trades WHERE slug='electrical'), 'Smart Home',               'smart-home',             8);

-- Panel & Circuit Breaker
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='panel-circuit-breaker' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Electrical Panel Upgrade',    'panel-upgrade',       180, '["panel","upgrade","200 amp","100 amp","breaker box","fuse box","service upgrade"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='panel-circuit-breaker' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Circuit Breaker Replacement', 'breaker-replacement', 60,  '["breaker","circuit breaker","tripping","trips","keeps tripping","fuse"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='panel-circuit-breaker' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Electrical Panel Inspection', 'panel-inspection',    60,  '["panel inspection","safety inspection","panel check","electrical inspection"]', 3),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='panel-circuit-breaker' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Sub-Panel Installation',      'sub-panel',           180, '["sub panel","subpanel","additional panel","garage panel"]', 4);

-- Outlets & Switches
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='outlets-switches' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Outlet Installation',      'outlet-installation',   45,  '["outlet","plug","socket","receptacle","new outlet","add outlet"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='outlets-switches' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Outlet Repair',            'outlet-repair',         30,  '["outlet repair","dead outlet","outlet not working","no power outlet","broken outlet"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='outlets-switches' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'GFCI Outlet Installation', 'gfci-installation',     45,  '["gfci","gfi","ground fault","bathroom outlet","kitchen outlet","outdoor outlet"]', 3),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='outlets-switches' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Switch Installation',      'switch-installation',   30,  '["switch","light switch","dimmer","dimmer switch","toggle","three way","3 way"]', 4),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='outlets-switches' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'USB Outlet Installation',  'usb-outlet',            30,  '["usb","usb outlet","charging outlet","usb plug"]', 5);

-- Lighting
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='lighting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Light Fixture Installation',   'light-fixture',          45,  '["light","light fixture","fixture","chandelier","pendant","sconce"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='lighting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Recessed Lighting',            'recessed-lighting',      120, '["recessed","can light","pot light","downlight","recessed lighting"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='lighting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Ceiling Fan Installation',     'ceiling-fan',            60,  '["ceiling fan","fan","fan installation","fan replacement"]', 3),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='lighting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Outdoor Lighting',             'outdoor-lighting',       90,  '["outdoor light","landscape light","security light","flood light","porch light","motion light"]', 4),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='lighting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Under-Cabinet Lighting',       'under-cabinet-lighting', 60,  '["under cabinet","cabinet light","kitchen lighting","led strip"]', 5);

-- Wiring
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='wiring' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Whole House Rewiring',     'whole-house-rewire',  480, '["rewire","rewiring","old wiring","knob and tube","aluminum wiring","house rewire"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='wiring' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'New Circuit Installation',  'new-circuit',         90,  '["new circuit","dedicated circuit","run a line","new line","circuit for"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='wiring' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Appliance Circuit',         'appliance-circuit',   90,  '["appliance circuit","dryer circuit","stove circuit","oven circuit","washer circuit","240 volt","220"]', 3);

-- Safety & Inspection
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='safety-inspection' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Smoke Detector Installation',  'smoke-detector',       30, '["smoke detector","smoke alarm","fire alarm","fire detector"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='safety-inspection' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'CO Detector Installation',     'co-detector',          30, '["carbon monoxide","co detector","co alarm","gas detector"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='safety-inspection' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Electrical Safety Inspection',  'safety-inspection-svc', 90, '["inspection","safety check","home inspection","electrical check","code compliance"]', 3),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='safety-inspection' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Surge Protector Installation',  'whole-home-surge',     60, '["surge protector","surge protection","whole home surge","power surge"]', 4);

-- EV Charging
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='ev-charging' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'EV Charger Installation', 'ev-charger',          120, '["ev charger","ev charging","electric vehicle","tesla charger","level 2","car charger","charging station"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='ev-charging' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'EV Panel Upgrade',        'ev-panel-upgrade',    240, '["ev panel","panel for ev","panel upgrade ev","need more power for charger"]', 2);

-- Generator
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='generator' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Generator Installation',       'generator-install',    240, '["generator","backup generator","standby generator","whole home generator","generac"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='generator' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Generator Maintenance',        'generator-maintenance', 60, '["generator maintenance","generator service","generator tune up","generator repair"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='generator' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Transfer Switch Installation', 'transfer-switch',      120, '["transfer switch","automatic transfer","manual transfer","generator switch"]', 3);

-- Smart Home
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='smart-home' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Smart Thermostat Installation', 'smart-thermostat',    45,  '["smart thermostat","nest","ecobee","wifi thermostat","programmable thermostat"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='smart-home' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Smart Home Wiring',            'smart-home-wiring',   120, '["smart home","home automation","structured wiring","network wiring","cat6","ethernet"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='smart-home' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Doorbell Camera Installation', 'doorbell-camera',     45,  '["doorbell camera","ring","video doorbell","smart doorbell","nest doorbell"]', 3);

-- ============================================================================
-- PLUMBING — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='plumbing'), 'Drains & Sewer',     'drains-sewer',      1),
((SELECT id FROM trades WHERE slug='plumbing'), 'Fixtures & Faucets', 'fixtures-faucets',  2),
((SELECT id FROM trades WHERE slug='plumbing'), 'Water Heater',       'water-heater',      3),
((SELECT id FROM trades WHERE slug='plumbing'), 'Pipes & Leaks',      'pipes-leaks',       4),
((SELECT id FROM trades WHERE slug='plumbing'), 'Toilet',             'toilet',            5);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='drains-sewer' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),     'Drain Cleaning',           'drain-cleaning',       60,  '["drain","clog","clogged","blocked","slow drain","backed up"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='drains-sewer' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),     'Sewer Line Repair',        'sewer-repair',         240, '["sewer","sewer line","main line","sewer backup"]', 2),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='fixtures-faucets' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Faucet Installation',      'faucet-install',       60,  '["faucet","tap","kitchen faucet","bathroom faucet","faucet replacement"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='fixtures-faucets' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Sink Installation',        'sink-install',         90,  '["sink","new sink","sink replacement","basin"]', 2),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='water-heater' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),     'Water Heater Replacement', 'water-heater-replace', 180, '["water heater","hot water","no hot water","water heater replacement","tank"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='water-heater' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),     'Tankless Water Heater',    'tankless-install',     240, '["tankless","on demand","instant hot water","tankless water heater"]', 2),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='pipes-leaks' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),      'Leak Repair',              'leak-repair',          60,  '["leak","leaking","dripping","pipe leak","water leak","burst pipe"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='pipes-leaks' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),      'Pipe Replacement',         'pipe-replacement',     180, '["pipe","repiping","old pipes","galvanized","copper","pex"]', 2),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='toilet' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),           'Toilet Repair',            'toilet-repair',        45,  '["toilet","toilet repair","running toilet","toilet leak","flush"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='toilet' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')),           'Toilet Installation',      'toilet-install',       90,  '["toilet install","new toilet","toilet replacement","replace toilet"]', 2);

-- ============================================================================
-- HVAC — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='hvac'), 'AC Service',             'ac-service',       1),
((SELECT id FROM trades WHERE slug='hvac'), 'Heating Service',        'heating-service',  2),
((SELECT id FROM trades WHERE slug='hvac'), 'Maintenance & Tune-Up',  'maintenance',      3),
((SELECT id FROM trades WHERE slug='hvac'), 'Ductwork',               'ductwork',         4),
((SELECT id FROM trades WHERE slug='hvac'), 'Air Quality',            'air-quality',      5);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='ac-service' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')),      'AC Repair',            'ac-repair',        120, '["ac","air conditioning","ac repair","not cooling","warm air","ac broken","air conditioner"]', 1),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='ac-service' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')),      'AC Installation',      'ac-install',       480, '["new ac","ac install","ac replacement","central air","ac unit"]', 2),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='heating-service' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'Furnace Repair',       'furnace-repair',   120, '["furnace","heater","heating","not heating","furnace repair","no heat"]', 1),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='heating-service' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'Furnace Installation', 'furnace-install',  480, '["new furnace","furnace replacement","furnace install","heating system"]', 2),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='maintenance' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')),     'HVAC Tune-Up',         'hvac-tune-up',     60,  '["tune up","maintenance","seasonal","checkup","hvac check","ac maintenance"]', 1),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='ductwork' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')),        'Duct Cleaning',        'duct-cleaning',    180, '["duct cleaning","air duct","ductwork","dust","dirty ducts","vent cleaning"]', 1),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='ductwork' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')),        'Duct Repair',          'duct-repair',      120, '["duct repair","leaky ducts","duct seal","ductwork repair"]', 2),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='air-quality' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')),     'Air Purifier Install', 'air-purifier',     90,  '["air purifier","air quality","air filter","uv light","whole home purifier"]', 1);

-- ============================================================================
-- ELECTRICAL — Additional Services
-- ============================================================================

-- New category: Emergency & Troubleshooting
INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), 'Emergency & Troubleshooting', 'emergency-troubleshooting', 9);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='emergency-troubleshooting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'General Electrical Troubleshooting', 'general-troubleshoot', 60, '["troubleshoot","not working","problem","electrical issue","something wrong","diagnose","intermittent","weird","acting up"]', 1),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='emergency-troubleshooting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Flickering / Dimming Lights', 'flickering-lights', 60, '["flickering","dimming","lights flicker","lights dim","brownout","voltage drop","lights blink","blinking"]', 2),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='emergency-troubleshooting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Power Outage Diagnosis', 'power-outage', 60, '["no power","power outage","power out","electricity out","lost power","partial outage","half the house","no electricity","blackout"]', 3),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='emergency-troubleshooting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Burning Smell Investigation', 'burning-smell', 60, '["burning smell","electrical smell","hot wire","melting","smoky smell","burning","hot outlet","warm outlet"]', 4),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='emergency-troubleshooting' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Sparking Outlet or Switch', 'sparking-outlet', 45, '["sparking","sparks","arcing","popping","arc flash","spark","buzzing outlet","buzzing switch"]', 5);

-- Additional Wiring services
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='wiring' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Hot Tub / Pool Wiring', 'hot-tub-pool-wiring', 180, '["hot tub","pool","spa","pool pump","hot tub wiring","pool wiring","spa wiring","jacuzzi"]', 4),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='wiring' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Outdoor / Landscape Wiring', 'outdoor-wiring', 120, '["outdoor wiring","landscape wiring","yard wiring","garden lights","outdoor power","exterior outlet","patio wiring"]', 5);

-- Additional Safety & Inspection services
INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='safety-inspection' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Code Violation Repair', 'code-violation', 120, '["code violation","not up to code","code compliance","failed inspection","electrical code","permit"]', 5),
((SELECT id FROM trades WHERE slug='electrical'), (SELECT id FROM service_categories WHERE slug='safety-inspection' AND trade_id=(SELECT id FROM trades WHERE slug='electrical')), 'Grounding & Bonding', 'grounding-bonding', 90, '["grounding","ground","bonding","ungrounded","no ground","ground wire","grounding rod"]', 6);

-- ============================================================================
-- PLUMBING — Additional Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='plumbing'), 'Gas Lines',   'gas-lines',   6),
((SELECT id FROM trades WHERE slug='plumbing'), 'Bathroom',    'bathroom',    7),
((SELECT id FROM trades WHERE slug='plumbing'), 'Kitchen',     'kitchen',     8);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
-- Gas Lines
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='gas-lines' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Gas Line Repair', 'gas-line-repair', 120, '["gas line","gas leak","gas pipe","gas smell","gas repair"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='gas-lines' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Gas Line Installation', 'gas-line-install', 180, '["gas line install","new gas line","gas for stove","gas for dryer","gas hookup","gas connection"]', 2),
-- Bathroom
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='bathroom' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Shower / Tub Repair', 'shower-tub-repair', 90, '["shower","tub","bathtub","shower leak","shower head","shower valve","tub drain","shower repair"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='bathroom' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Bathroom Remodel Plumbing', 'bathroom-remodel', 480, '["bathroom remodel","bathroom renovation","remodel plumbing","bathroom update"]', 2),
-- Kitchen
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='kitchen' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Garbage Disposal', 'garbage-disposal', 60, '["garbage disposal","disposal","food disposal","insinkerator","disposal repair","disposal install"]', 1),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='kitchen' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Dishwasher Connection', 'dishwasher-connection', 60, '["dishwasher","dishwasher install","dishwasher hookup","dishwasher connection","dishwasher leak"]', 2),
-- Additional Pipes & Leaks
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='pipes-leaks' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Water Line Repair', 'water-line-repair', 120, '["water line","main water","water main","supply line","water line repair"]', 3),
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='pipes-leaks' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Sump Pump Service', 'sump-pump', 90, '["sump pump","basement pump","flood prevention","sump","sump pump repair"]', 4),
-- Additional Fixtures
((SELECT id FROM trades WHERE slug='plumbing'), (SELECT id FROM service_categories WHERE slug='fixtures-faucets' AND trade_id=(SELECT id FROM trades WHERE slug='plumbing')), 'Water Pressure Issues', 'water-pressure', 60, '["water pressure","low pressure","no pressure","weak flow","low flow","pressure regulator"]', 3);

-- ============================================================================
-- HVAC — Additional Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='hvac'), 'Thermostat',  'thermostat',  6),
((SELECT id FROM trades WHERE slug='hvac'), 'Heat Pump',   'heat-pump',   7);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
-- Thermostat
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='thermostat' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'Thermostat Repair', 'thermostat-repair', 60, '["thermostat","thermostat not working","thermostat broken","temperature wrong","thermostat repair"]', 1),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='thermostat' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'Smart Thermostat Installation', 'smart-thermostat-install', 60, '["smart thermostat","nest","ecobee","wifi thermostat","programmable thermostat"]', 2),
-- Heat Pump
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='heat-pump' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'Heat Pump Repair', 'heat-pump-repair', 120, '["heat pump","heat pump repair","heat pump not working","heat pump frozen"]', 1),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='heat-pump' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'Heat Pump Installation', 'heat-pump-install', 480, '["heat pump install","new heat pump","heat pump replacement"]', 2),
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='heat-pump' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'Mini Split Installation', 'mini-split-install', 240, '["mini split","ductless","wall unit","split system","ductless mini split","ductless ac"]', 3),
-- Additional AC
((SELECT id FROM trades WHERE slug='hvac'), (SELECT id FROM service_categories WHERE slug='ac-service' AND trade_id=(SELECT id FROM trades WHERE slug='hvac')), 'AC Refrigerant Recharge', 'ac-recharge', 60, '["refrigerant","freon","recharge","low coolant","ac not cold enough","needs freon"]', 3);

-- ============================================================================
-- LANDSCAPING — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='landscaping'), 'Lawn Care',       'lawn-care',      1),
((SELECT id FROM trades WHERE slug='landscaping'), 'Tree Services',   'tree-services',  2),
((SELECT id FROM trades WHERE slug='landscaping'), 'Irrigation',      'irrigation',     3),
((SELECT id FROM trades WHERE slug='landscaping'), 'Hardscaping',     'hardscaping',    4);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='landscaping'), (SELECT id FROM service_categories WHERE slug='lawn-care' AND trade_id=(SELECT id FROM trades WHERE slug='landscaping')),     'Lawn Mowing & Maintenance', 'lawn-mowing',    60,  '["lawn","mowing","grass","yard maintenance","lawn care","cut grass","lawn service"]', 1),
((SELECT id FROM trades WHERE slug='landscaping'), (SELECT id FROM service_categories WHERE slug='lawn-care' AND trade_id=(SELECT id FROM trades WHERE slug='landscaping')),     'Landscape Design & Planting', 'landscape-design', 240, '["landscape","garden","planting","flower bed","shrubs","landscape design","garden design"]', 2),
((SELECT id FROM trades WHERE slug='landscaping'), (SELECT id FROM service_categories WHERE slug='tree-services' AND trade_id=(SELECT id FROM trades WHERE slug='landscaping')), 'Tree Trimming & Removal', 'tree-trimming',  180, '["tree","tree trimming","tree removal","tree cutting","branch","stump","stump removal","dead tree"]', 1),
((SELECT id FROM trades WHERE slug='landscaping'), (SELECT id FROM service_categories WHERE slug='irrigation' AND trade_id=(SELECT id FROM trades WHERE slug='landscaping')),    'Sprinkler System Install / Repair', 'sprinkler', 120, '["sprinkler","irrigation","watering system","sprinkler repair","sprinkler install","drip system"]', 1),
((SELECT id FROM trades WHERE slug='landscaping'), (SELECT id FROM service_categories WHERE slug='hardscaping' AND trade_id=(SELECT id FROM trades WHERE slug='landscaping')),   'Patio & Walkway', 'patio-walkway', 480, '["patio","walkway","pavers","retaining wall","stone","brick","hardscape"]', 1);

-- ============================================================================
-- CLEANING — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='cleaning'), 'House Cleaning',    'house-cleaning',   1),
((SELECT id FROM trades WHERE slug='cleaning'), 'Specialty Cleaning','specialty-cleaning', 2);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='cleaning'), (SELECT id FROM service_categories WHERE slug='house-cleaning' AND trade_id=(SELECT id FROM trades WHERE slug='cleaning')),    'Standard House Cleaning', 'standard-cleaning',  120, '["house cleaning","clean house","regular cleaning","weekly cleaning","maid","housekeeper"]', 1),
((SELECT id FROM trades WHERE slug='cleaning'), (SELECT id FROM service_categories WHERE slug='house-cleaning' AND trade_id=(SELECT id FROM trades WHERE slug='cleaning')),    'Deep Cleaning', 'deep-cleaning', 240, '["deep clean","deep cleaning","thorough cleaning","spring cleaning","move out","move in"]', 2),
((SELECT id FROM trades WHERE slug='cleaning'), (SELECT id FROM service_categories WHERE slug='specialty-cleaning' AND trade_id=(SELECT id FROM trades WHERE slug='cleaning')), 'Carpet Cleaning', 'carpet-cleaning', 120, '["carpet","carpet cleaning","carpet stain","steam clean","carpet shampoo"]', 1),
((SELECT id FROM trades WHERE slug='cleaning'), (SELECT id FROM service_categories WHERE slug='specialty-cleaning' AND trade_id=(SELECT id FROM trades WHERE slug='cleaning')), 'Window Cleaning', 'window-cleaning', 120, '["window","window cleaning","windows","window wash","glass cleaning"]', 2),
((SELECT id FROM trades WHERE slug='cleaning'), (SELECT id FROM service_categories WHERE slug='specialty-cleaning' AND trade_id=(SELECT id FROM trades WHERE slug='cleaning')), 'Pressure Washing', 'pressure-washing', 180, '["pressure wash","power wash","pressure washing","driveway cleaning","deck cleaning","siding cleaning"]', 3);

-- ============================================================================
-- PEST CONTROL — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='pest-control'), 'General Pest',    'general-pest',    1),
((SELECT id FROM trades WHERE slug='pest-control'), 'Specific Pest',   'specific-pest',   2),
((SELECT id FROM trades WHERE slug='pest-control'), 'Wildlife',        'wildlife',        3);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='pest-control'), (SELECT id FROM service_categories WHERE slug='general-pest' AND trade_id=(SELECT id FROM trades WHERE slug='pest-control')),  'General Pest Treatment', 'general-pest-treatment', 60, '["pest","bugs","insects","infestation","pest control","exterminator","spray","pest treatment"]', 1),
((SELECT id FROM trades WHERE slug='pest-control'), (SELECT id FROM service_categories WHERE slug='general-pest' AND trade_id=(SELECT id FROM trades WHERE slug='pest-control')),  'Pest Inspection', 'pest-inspection', 60, '["pest inspection","bug inspection","termite inspection","home inspection pest"]', 2),
((SELECT id FROM trades WHERE slug='pest-control'), (SELECT id FROM service_categories WHERE slug='specific-pest' AND trade_id=(SELECT id FROM trades WHERE slug='pest-control')), 'Termite Treatment', 'termite-treatment', 180, '["termite","termites","wood damage","termite damage","termite treatment"]', 1),
((SELECT id FROM trades WHERE slug='pest-control'), (SELECT id FROM service_categories WHERE slug='specific-pest' AND trade_id=(SELECT id FROM trades WHERE slug='pest-control')), 'Rodent Control', 'rodent-control', 60, '["rodent","mouse","mice","rat","rats","rodent control","mouse trap","rat problem"]', 2),
((SELECT id FROM trades WHERE slug='pest-control'), (SELECT id FROM service_categories WHERE slug='specific-pest' AND trade_id=(SELECT id FROM trades WHERE slug='pest-control')), 'Bed Bug Treatment', 'bed-bug-treatment', 180, '["bed bug","bed bugs","bedbug","bedbugs","bite","bites at night"]', 3),
((SELECT id FROM trades WHERE slug='pest-control'), (SELECT id FROM service_categories WHERE slug='wildlife' AND trade_id=(SELECT id FROM trades WHERE slug='pest-control')),      'Wildlife Removal', 'wildlife-removal', 120, '["wildlife","raccoon","squirrel","opossum","skunk","bat","animal in attic","animal in wall"]', 1);

-- ============================================================================
-- ROOFING — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='roofing'), 'Roof Repair',        'roof-repair',       1),
((SELECT id FROM trades WHERE slug='roofing'), 'Roof Installation',  'roof-installation', 2),
((SELECT id FROM trades WHERE slug='roofing'), 'Gutters',            'gutters',           3);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='roofing'), (SELECT id FROM service_categories WHERE slug='roof-repair' AND trade_id=(SELECT id FROM trades WHERE slug='roofing')),       'Roof Leak Repair', 'roof-leak-repair', 120, '["roof leak","leaking roof","roof repair","leak in ceiling","water coming in","dripping ceiling"]', 1),
((SELECT id FROM trades WHERE slug='roofing'), (SELECT id FROM service_categories WHERE slug='roof-repair' AND trade_id=(SELECT id FROM trades WHERE slug='roofing')),       'Shingle Repair / Replacement', 'shingle-repair', 120, '["shingle","missing shingle","damaged shingle","blown off","shingle repair","wind damage"]', 2),
((SELECT id FROM trades WHERE slug='roofing'), (SELECT id FROM service_categories WHERE slug='roof-repair' AND trade_id=(SELECT id FROM trades WHERE slug='roofing')),       'Roof Inspection', 'roof-inspection', 60, '["roof inspection","roof check","roof assessment","storm damage","hail damage"]', 3),
((SELECT id FROM trades WHERE slug='roofing'), (SELECT id FROM service_categories WHERE slug='roof-installation' AND trade_id=(SELECT id FROM trades WHERE slug='roofing')), 'Full Roof Replacement', 'roof-replacement', 2880, '["new roof","roof replacement","reroof","roof install","roof replacement"]', 1),
((SELECT id FROM trades WHERE slug='roofing'), (SELECT id FROM service_categories WHERE slug='gutters' AND trade_id=(SELECT id FROM trades WHERE slug='roofing')),           'Gutter Repair / Installation', 'gutter-service', 180, '["gutter","gutters","gutter repair","gutter install","downspout","gutter cleaning","clogged gutter"]', 1);

-- ============================================================================
-- PAINTING — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='painting'), 'Interior Painting', 'interior-painting', 1),
((SELECT id FROM trades WHERE slug='painting'), 'Exterior Painting', 'exterior-painting', 2);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='painting'), (SELECT id FROM service_categories WHERE slug='interior-painting' AND trade_id=(SELECT id FROM trades WHERE slug='painting')), 'Interior Room Painting', 'interior-room', 240, '["interior paint","paint room","room painting","wall painting","paint walls","bedroom paint","living room paint"]', 1),
((SELECT id FROM trades WHERE slug='painting'), (SELECT id FROM service_categories WHERE slug='interior-painting' AND trade_id=(SELECT id FROM trades WHERE slug='painting')), 'Cabinet Painting / Refinishing', 'cabinet-painting', 480, '["cabinet paint","cabinet refinish","kitchen cabinets","paint cabinets","cabinet stain"]', 2),
((SELECT id FROM trades WHERE slug='painting'), (SELECT id FROM service_categories WHERE slug='interior-painting' AND trade_id=(SELECT id FROM trades WHERE slug='painting')), 'Wallpaper Installation / Removal', 'wallpaper', 240, '["wallpaper","wallpaper install","wallpaper removal","remove wallpaper","accent wall"]', 3),
((SELECT id FROM trades WHERE slug='painting'), (SELECT id FROM service_categories WHERE slug='exterior-painting' AND trade_id=(SELECT id FROM trades WHERE slug='painting')), 'Exterior House Painting', 'exterior-house', 1440, '["exterior paint","house painting","paint house","outside paint","siding paint"]', 1),
((SELECT id FROM trades WHERE slug='painting'), (SELECT id FROM service_categories WHERE slug='exterior-painting' AND trade_id=(SELECT id FROM trades WHERE slug='painting')), 'Deck / Fence Staining', 'deck-fence-stain', 480, '["deck stain","fence stain","deck paint","fence paint","wood stain","deck refinish"]', 2);

-- ============================================================================
-- CARPENTRY — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='carpentry'), 'General Carpentry', 'general-carpentry', 1),
((SELECT id FROM trades WHERE slug='carpentry'), 'Custom Work',       'custom-work',       2);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='carpentry'), (SELECT id FROM service_categories WHERE slug='general-carpentry' AND trade_id=(SELECT id FROM trades WHERE slug='carpentry')), 'Door Repair / Installation', 'door-service', 120, '["door","door repair","door install","door replacement","door frame","door hinge","screen door"]', 1),
((SELECT id FROM trades WHERE slug='carpentry'), (SELECT id FROM service_categories WHERE slug='general-carpentry' AND trade_id=(SELECT id FROM trades WHERE slug='carpentry')), 'Trim & Molding', 'trim-molding', 120, '["trim","molding","baseboard","crown molding","wainscoting","chair rail","casing"]', 2),
((SELECT id FROM trades WHERE slug='carpentry'), (SELECT id FROM service_categories WHERE slug='general-carpentry' AND trade_id=(SELECT id FROM trades WHERE slug='carpentry')), 'Deck Repair / Build', 'deck-service', 480, '["deck","deck repair","build deck","deck board","deck railing","deck stairs"]', 3),
((SELECT id FROM trades WHERE slug='carpentry'), (SELECT id FROM service_categories WHERE slug='general-carpentry' AND trade_id=(SELECT id FROM trades WHERE slug='carpentry')), 'Fence Repair / Installation', 'fence-service', 480, '["fence","fence repair","fence install","fence post","gate","fence replacement"]', 4),
((SELECT id FROM trades WHERE slug='carpentry'), (SELECT id FROM service_categories WHERE slug='custom-work' AND trade_id=(SELECT id FROM trades WHERE slug='carpentry')),       'Custom Shelving & Storage', 'custom-shelving', 240, '["shelf","shelves","shelving","built in","bookcase","closet","storage","custom cabinet"]', 1);

-- ============================================================================
-- APPLIANCE REPAIR — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='appliance-repair'), 'Kitchen Appliances', 'kitchen-appliances', 1),
((SELECT id FROM trades WHERE slug='appliance-repair'), 'Laundry Appliances', 'laundry-appliances', 2);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='appliance-repair'), (SELECT id FROM service_categories WHERE slug='kitchen-appliances' AND trade_id=(SELECT id FROM trades WHERE slug='appliance-repair')), 'Refrigerator Repair', 'fridge-repair', 90, '["refrigerator","fridge","freezer","fridge repair","not cooling","ice maker","fridge leak"]', 1),
((SELECT id FROM trades WHERE slug='appliance-repair'), (SELECT id FROM service_categories WHERE slug='kitchen-appliances' AND trade_id=(SELECT id FROM trades WHERE slug='appliance-repair')), 'Dishwasher Repair', 'dishwasher-repair', 60, '["dishwasher","dishwasher repair","dishwasher not working","dishwasher leak","dishes not clean"]', 2),
((SELECT id FROM trades WHERE slug='appliance-repair'), (SELECT id FROM service_categories WHERE slug='kitchen-appliances' AND trade_id=(SELECT id FROM trades WHERE slug='appliance-repair')), 'Oven / Stove Repair', 'oven-stove-repair', 90, '["oven","stove","range","oven repair","stove repair","burner","oven not heating","stove not working"]', 3),
((SELECT id FROM trades WHERE slug='appliance-repair'), (SELECT id FROM service_categories WHERE slug='laundry-appliances' AND trade_id=(SELECT id FROM trades WHERE slug='appliance-repair')), 'Washer Repair', 'washer-repair', 90, '["washer","washing machine","washer repair","washer not spinning","washer leak","laundry machine"]', 1),
((SELECT id FROM trades WHERE slug='appliance-repair'), (SELECT id FROM service_categories WHERE slug='laundry-appliances' AND trade_id=(SELECT id FROM trades WHERE slug='appliance-repair')), 'Dryer Repair', 'dryer-repair', 90, '["dryer","dryer repair","dryer not heating","dryer not drying","dryer vent","lint"]', 2);

-- ============================================================================
-- GARAGE DOOR — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='garage-door'), 'Garage Door Service', 'garage-door-service', 1);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='garage-door'), (SELECT id FROM service_categories WHERE slug='garage-door-service' AND trade_id=(SELECT id FROM trades WHERE slug='garage-door')), 'Garage Door Repair', 'garage-door-repair', 90, '["garage door repair","door stuck","door wont open","door wont close","noisy door","garage door problem"]', 1),
((SELECT id FROM trades WHERE slug='garage-door'), (SELECT id FROM service_categories WHERE slug='garage-door-service' AND trade_id=(SELECT id FROM trades WHERE slug='garage-door')), 'Spring Replacement', 'spring-replacement', 90, '["spring","broken spring","spring replacement","spring snapped","torsion spring","extension spring"]', 2),
((SELECT id FROM trades WHERE slug='garage-door'), (SELECT id FROM service_categories WHERE slug='garage-door-service' AND trade_id=(SELECT id FROM trades WHERE slug='garage-door')), 'Opener Repair / Installation', 'opener-service', 90, '["opener","garage door opener","remote","opener repair","new opener","opener install","keypad"]', 3),
((SELECT id FROM trades WHERE slug='garage-door'), (SELECT id FROM service_categories WHERE slug='garage-door-service' AND trade_id=(SELECT id FROM trades WHERE slug='garage-door')), 'New Garage Door Installation', 'garage-door-install', 480, '["new garage door","garage door replacement","replace door","garage door install"]', 4);

-- ============================================================================
-- LOCKSMITH — Categories & Services
-- ============================================================================

INSERT INTO service_categories (trade_id, name, slug, display_order) VALUES
((SELECT id FROM trades WHERE slug='locksmith'), 'Residential Locksmith', 'residential-locksmith', 1),
((SELECT id FROM trades WHERE slug='locksmith'), 'Emergency Locksmith',   'emergency-locksmith',   2);

INSERT INTO service_catalog (trade_id, category_id, name, slug, typical_duration_minutes, match_keywords, display_order) VALUES
((SELECT id FROM trades WHERE slug='locksmith'), (SELECT id FROM service_categories WHERE slug='residential-locksmith' AND trade_id=(SELECT id FROM trades WHERE slug='locksmith')), 'Lock Rekey', 'lock-rekey', 30, '["rekey","re-key","change locks","new keys","rekey locks","moved in","new house"]', 1),
((SELECT id FROM trades WHERE slug='locksmith'), (SELECT id FROM service_categories WHERE slug='residential-locksmith' AND trade_id=(SELECT id FROM trades WHERE slug='locksmith')), 'Lock Installation', 'lock-install', 60, '["new lock","lock install","deadbolt","smart lock","keypad lock","lock replacement"]', 2),
((SELECT id FROM trades WHERE slug='locksmith'), (SELECT id FROM service_categories WHERE slug='residential-locksmith' AND trade_id=(SELECT id FROM trades WHERE slug='locksmith')), 'Lock Repair', 'lock-repair', 45, '["lock repair","lock broken","lock stuck","key stuck","lock wont turn","hard to lock"]', 3),
((SELECT id FROM trades WHERE slug='locksmith'), (SELECT id FROM service_categories WHERE slug='emergency-locksmith' AND trade_id=(SELECT id FROM trades WHERE slug='locksmith')),   'Emergency Lockout', 'lockout', 30, '["locked out","lockout","cant get in","lost keys","keys inside","locked myself out"]', 1),
((SELECT id FROM trades WHERE slug='locksmith'), (SELECT id FROM service_categories WHERE slug='emergency-locksmith' AND trade_id=(SELECT id FROM trades WHERE slug='locksmith')),   'Break-In Repair', 'break-in-repair', 90, '["break in","broken into","forced entry","door kicked in","security","after burglary"]', 2);
