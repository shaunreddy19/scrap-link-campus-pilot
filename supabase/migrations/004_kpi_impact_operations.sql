-- SCRAP-LINK Migration 004: Auditable Impact & Operations KPIs
-- KPI 1: Material Diversion & Purity Rate (inspected weight, contaminant weight, sampled flag, AI vs manual, recovery destination)
-- KPI 2: Logistics & Fleet Efficiency (trip_logs, logistics_baselines)
-- KPI 3: Verified Circular Activity & Carbon Footprint (emission_factors, emissions_calculations)

-- 1. Extend material_batches with auditable purity inspection & recovery destination fields
ALTER TABLE material_batches DROP CONSTRAINT IF EXISTS material_batches_material_category_check;
ALTER TABLE material_batches ADD CONSTRAINT material_batches_material_category_check
  CHECK (material_category IN ('PET', 'cardboard', 'electronics', 'metal', 'glass', 'organic', 'mixed', 'reject'));
ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS inspected_weight_kg NUMERIC(10, 3);
ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS contaminant_weight_kg NUMERIC(10, 3);
ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS is_sampled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS assessment_source TEXT NOT NULL DEFAULT 'manual'
  CHECK (assessment_source IN ('ai_assisted', 'manual'));
ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS recovery_destination TEXT NOT NULL DEFAULT 'recycling'
  CHECK (recovery_destination IN ('reuse', 'refurbishment', 'parts_recovery', 'recycling', 'composting', 'landfill_reject'));

-- 2. Trip Logs for Logistics & Fleet Efficiency (KPI 2)
CREATE TABLE IF NOT EXISTS trip_logs (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  pickup_id TEXT REFERENCES pickups(id) ON DELETE SET NULL,
  collector_id TEXT NOT NULL REFERENCES users(id),
  route_name TEXT NOT NULL,
  pickup_source TEXT NOT NULL DEFAULT 'smart_bin' CHECK (pickup_source IN ('manual', 'smart_bin')),
  distance_km NUMERIC(10, 3) NOT NULL DEFAULT 0 CHECK (distance_km >= 0),
  distance_source TEXT NOT NULL DEFAULT 'gps' CHECK (distance_source IN ('gps', 'odometer', 'estimated')),
  fuel_litres NUMERIC(10, 3) NOT NULL DEFAULT 0 CHECK (fuel_litres >= 0),
  fuel_source TEXT NOT NULL DEFAULT 'logged' CHECK (fuel_source IN ('logged', 'estimated', 'electric_zero')),
  trip_outcome TEXT NOT NULL CHECK (trip_outcome IN ('completed', 'missed_pickup', 'unnecessary_trip')),
  unnecessary_reason TEXT CHECK (
    unnecessary_reason IS NULL OR unnecessary_reason IN (
      'duplicate_dispatch',
      'bin_not_needing_service',
      'coordination_repeat'
    )
  ),
  notes TEXT,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trip_logs_campus_date ON trip_logs(campus_id, started_at DESC);

-- 3. Saved Comparable Baselines for Logistics & Fleet Efficiency (KPI 2)
CREATE TABLE IF NOT EXISTS logistics_baselines (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  routes_covered TEXT NOT NULL,
  completed_pickups INTEGER NOT NULL CHECK (completed_pickups >= 0),
  missed_pickups INTEGER NOT NULL CHECK (missed_pickups >= 0),
  unnecessary_trips INTEGER NOT NULL CHECK (unnecessary_trips >= 0),
  total_distance_km NUMERIC(10, 3) NOT NULL CHECK (total_distance_km >= 0),
  total_fuel_litres NUMERIC(10, 3) NOT NULL CHECK (total_fuel_litres >= 0),
  is_comparable BOOLEAN NOT NULL DEFAULT TRUE,
  comparability_notes TEXT,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Documented Emission Factors (KPI 3)
CREATE TABLE IF NOT EXISTS emission_factors (
  id TEXT PRIMARY KEY,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('recovery', 'fleet_fuel')),
  material_or_fuel TEXT NOT NULL UNIQUE,
  factor_kg_co2e_per_unit NUMERIC(10, 4) NOT NULL,
  factor_unit TEXT NOT NULL,
  baseline_description TEXT NOT NULL,
  calculation_method TEXT NOT NULL,
  source TEXT NOT NULL,
  version TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Auditable Emissions Calculation Ledger (prevents duplicate counting per batch/trip)
CREATE TABLE IF NOT EXISTS emissions_calculations (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  component TEXT NOT NULL CHECK (component IN ('recovery', 'fleet')),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('handover', 'trip_log')),
  entity_id TEXT NOT NULL,
  activity_value NUMERIC(10, 3) NOT NULL,
  activity_unit TEXT NOT NULL,
  baseline_description TEXT NOT NULL,
  calculation_method TEXT NOT NULL,
  emission_factor_id TEXT REFERENCES emission_factors(id),
  factor_value NUMERIC(10, 4),
  factor_unit TEXT,
  factor_source TEXT,
  factor_version TEXT,
  emissions_saved_kg_co2e NUMERIC(12, 4),
  status TEXT NOT NULL CHECK (status IN ('calculated', 'estimate_unavailable')),
  unavailable_reason TEXT,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (component, entity_type, entity_id)
);

-- Seed documented pilot emission factors (intentionally omitting 'mixed' and 'glass' to test 'Estimate unavailable')
INSERT INTO emission_factors (
  id, activity_type, material_or_fuel, factor_kg_co2e_per_unit, factor_unit,
  baseline_description, calculation_method, source, version, active
) VALUES
  ('ef-pet', 'recovery', 'PET', 1.5000, 'kg CO2e / kg recovered', 'Virgin PET resin production + landfill disposal baseline', 'final_received_weight_kg * factor', 'EPA WARM v16 / India CPCB Pilot Factor Sheet', 'v2026.1-pilot', TRUE),
  ('ef-cardboard', 'recovery', 'cardboard', 0.8500, 'kg CO2e / kg recovered', 'Landfilled corrugated fibre methane baseline', 'final_received_weight_kg * factor', 'EPA WARM v16 / India CPCB Pilot Factor Sheet', 'v2026.1-pilot', TRUE),
  ('ef-electronics', 'recovery', 'electronics', 3.2000, 'kg CO2e / kg recovered', 'Primary e-waste material extraction baseline', 'final_received_weight_kg * factor', 'ITU / India E-Waste Recovery Pilot Factor Sheet', 'v2026.1-pilot', TRUE),
  ('ef-metal', 'recovery', 'metal', 2.4000, 'kg CO2e / kg recovered', 'Primary metal smelting displacement baseline', 'final_received_weight_kg * factor', 'IPCC / India CPCB Pilot Factor Sheet', 'v2026.1-pilot', TRUE),
  ('ef-organic', 'recovery', 'organic', 0.4500, 'kg CO2e / kg recovered', 'Open landfill anaerobic decay methane avoidance', 'final_received_weight_kg * factor', 'IPCC Waste Sector Guidelines (India)', 'v2026.1-pilot', TRUE),
  ('ef-petrol', 'fleet_fuel', 'petrol', 2.3100, 'kg CO2e / litre', 'Baseline campus collection vehicle petrol combustion', '(baseline_fuel_litres - pilot_fuel_litres) * factor', 'DEFRA / India GHG Program Mobile Combustion', 'v2026.1-pilot', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Seed comparable pre-pilot baseline for GIT Guwahati (20 unnecessary trips)
INSERT INTO logistics_baselines (
  id, campus_id, label, period_start, period_end, routes_covered,
  completed_pickups, missed_pickups, unnecessary_trips,
  total_distance_km, total_fuel_litres, is_comparable, comparability_notes, is_simulated
) VALUES (
  'base-git-nov2026',
  'campus-git-guwahati',
  'Pre-Pilot Fixed Schedule Baseline (Nov 2026)',
  '2026-11-01',
  '2026-11-30',
  'Brahmaputra Hostel, Kamakhya Hostel, Central Canteen -> North Campus MRF',
  48,
  6,
  20,
  168.000,
  18.400,
  TRUE,
  'Same 3 campus collection routes and comparable hostel occupancy (~1,200 residents). Fixed twice-daily runs without smart-bin alerts.',
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- Seed pilot trip logs: 15 unnecessary trips (exact 25% reduction vs 20 baseline), 3 missed pickups, and 12 completed GPS trips
INSERT INTO trip_logs (
  id, campus_id, pickup_id, collector_id, route_name, pickup_source,
  distance_km, distance_source, fuel_litres, fuel_source,
  trip_outcome, unnecessary_reason, notes, is_simulated, started_at, completed_at
) VALUES
  -- 12 completed trips (GPS distance + mix of logged and estimated fuel)
  ('trp-c01', 'campus-git-guwahati', 'pickup-seed-2', 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 3.200, 'gps', 0.350, 'logged', 'completed', NULL, 'Morning canteen carton clearance', TRUE, NOW() - INTERVAL '5 days', NOW() - INTERVAL '5 days' + INTERVAL '25 minutes'),
  ('trp-c02', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'smart_bin', 2.800, 'gps', 0.300, 'logged', 'completed', NULL, 'Smart-bin PET run', TRUE, NOW() - INTERVAL '4 days', NOW() - INTERVAL '4 days' + INTERVAL '20 minutes'),
  ('trp-c03', 'campus-git-guwahati', NULL, 'user-collector-1', 'Kamakhya Hostel -> North MRF', 'smart_bin', 3.400, 'gps', 0.360, 'logged', 'completed', NULL, 'Smart-bin dry recyclables', TRUE, NOW() - INTERVAL '4 days', NOW() - INTERVAL '4 days' + INTERVAL '22 minutes'),
  ('trp-c04', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 3.100, 'gps', 0.340, 'estimated', 'completed', NULL, 'Afternoon packaging pickup (fuel estimated from km)', TRUE, NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days' + INTERVAL '18 minutes'),
  ('trp-c05', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'smart_bin', 2.750, 'gps', 0.290, 'logged', 'completed', NULL, 'Threshold-triggered PET collection', TRUE, NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days' + INTERVAL '19 minutes'),
  ('trp-c06', 'campus-git-guwahati', NULL, 'user-collector-2', 'Kamakhya Hostel -> North MRF', 'manual', 3.500, 'gps', 0.380, 'logged', 'completed', NULL, 'Weekly cardboard run', TRUE, NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days' + INTERVAL '24 minutes'),
  ('trp-c07', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'smart_bin', 2.900, 'gps', 0.310, 'logged', 'completed', NULL, 'Smart-bin PET pickup', TRUE, NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days' + INTERVAL '21 minutes'),
  ('trp-c08', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'smart_bin', 3.150, 'gps', 0.330, 'estimated', 'completed', NULL, 'Canteen bin threshold alert', TRUE, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '20 minutes'),
  ('trp-c09', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'smart_bin', 2.850, 'gps', 0.300, 'logged', 'completed', NULL, 'Hostel Block A smart-bin pickup', TRUE, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '18 minutes'),
  ('trp-c10', 'campus-git-guwahati', NULL, 'user-collector-2', 'Kamakhya Hostel -> North MRF', 'manual', 3.300, 'gps', 0.350, 'logged', 'completed', NULL, 'Hostel Block B request', TRUE, NOW() - INTERVAL '18 hours', NOW() - INTERVAL '17 hours'),
  ('trp-c11', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'smart_bin', 2.800, 'gps', 0.290, 'logged', 'completed', NULL, 'Evening PET clearance', TRUE, NOW() - INTERVAL '10 hours', NOW() - INTERVAL '9 hours'),
  ('trp-c12', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 3.100, 'gps', 0.340, 'logged', 'completed', NULL, 'Canteen cardboard clearance', TRUE, NOW() - INTERVAL '4 hours', NOW() - INTERVAL '3 hours'),

  -- 3 missed pickups (separate from unnecessary trips)
  ('trp-m01', 'campus-git-guwahati', NULL, 'user-collector-1', 'Kamakhya Hostel -> North MRF', 'manual', 2.200, 'gps', 0.220, 'logged', 'missed_pickup', NULL, 'Hostel gate locked during exam hours', TRUE, NOW() - INTERVAL '4 days', NOW() - INTERVAL '4 days' + INTERVAL '15 minutes'),
  ('trp-m02', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 2.000, 'gps', 0.200, 'logged', 'missed_pickup', NULL, 'Service alley blocked by delivery truck', TRUE, NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days' + INTERVAL '14 minutes'),
  ('trp-m03', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'manual', 1.900, 'gps', 0.190, 'estimated', 'missed_pickup', NULL, 'Warden unavailable at slot', TRUE, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '12 minutes'),

  -- Exactly 15 unnecessary trips with documented reason codes (20 baseline -> 15 pilot = 25% reduction)
  ('trp-u01', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'manual', 2.400, 'gps', 0.250, 'logged', 'unnecessary_trip', 'bin_not_needing_service', 'Manual check before smart-bin calibration; bin was < 25% full', TRUE, NOW() - INTERVAL '10 days', NOW() - INTERVAL '10 days' + INTERVAL '15 minutes'),
  ('trp-u02', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 2.600, 'gps', 0.270, 'logged', 'unnecessary_trip', 'duplicate_dispatch', 'Two phone requests submitted for same canteen pile', TRUE, NOW() - INTERVAL '9 days', NOW() - INTERVAL '9 days' + INTERVAL '16 minutes'),
  ('trp-u03', 'campus-git-guwahati', NULL, 'user-collector-1', 'Kamakhya Hostel -> North MRF', 'manual', 2.900, 'gps', 0.300, 'logged', 'unnecessary_trip', 'bin_not_needing_service', 'Scheduled sweep found nearly empty bin', TRUE, NOW() - INTERVAL '9 days', NOW() - INTERVAL '9 days' + INTERVAL '18 minutes'),
  ('trp-u04', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 2.500, 'gps', 0.260, 'logged', 'unnecessary_trip', 'coordination_repeat', 'Repeat trip after handoff miscommunication', TRUE, NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days' + INTERVAL '15 minutes'),
  ('trp-u05', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'manual', 2.300, 'gps', 0.240, 'logged', 'unnecessary_trip', 'bin_not_needing_service', 'Bin only held 4 kg during manual round', TRUE, NOW() - INTERVAL '8 days', NOW() - INTERVAL '8 days' + INTERVAL '14 minutes'),
  ('trp-u06', 'campus-git-guwahati', NULL, 'user-collector-2', 'Kamakhya Hostel -> North MRF', 'manual', 2.800, 'gps', 0.290, 'estimated', 'unnecessary_trip', 'duplicate_dispatch', 'Duplicate shift dispatch before dashboard rollout', TRUE, NOW() - INTERVAL '7 days', NOW() - INTERVAL '7 days' + INTERVAL '17 minutes'),
  ('trp-u07', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'manual', 2.400, 'gps', 0.250, 'logged', 'unnecessary_trip', 'coordination_repeat', 'Returned for keys not handed over at shift change', TRUE, NOW() - INTERVAL '7 days', NOW() - INTERVAL '7 days' + INTERVAL '15 minutes'),
  ('trp-u08', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 2.500, 'gps', 0.260, 'logged', 'unnecessary_trip', 'bin_not_needing_service', 'Canteen closed for holiday; bin empty', TRUE, NOW() - INTERVAL '6 days', NOW() - INTERVAL '6 days' + INTERVAL '14 minutes'),
  ('trp-u09', 'campus-git-guwahati', NULL, 'user-collector-1', 'Kamakhya Hostel -> North MRF', 'manual', 2.700, 'gps', 0.280, 'logged', 'unnecessary_trip', 'bin_not_needing_service', 'Routine sweep found 3 kg only', TRUE, NOW() - INTERVAL '6 days', NOW() - INTERVAL '6 days' + INTERVAL '16 minutes'),
  ('trp-u10', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 2.500, 'gps', 0.260, 'logged', 'unnecessary_trip', 'duplicate_dispatch', 'Manual request overlapped with earlier run', TRUE, NOW() - INTERVAL '5 days', NOW() - INTERVAL '5 days' + INTERVAL '15 minutes'),
  ('trp-u11', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'manual', 2.300, 'gps', 0.240, 'estimated', 'unnecessary_trip', 'coordination_repeat', 'Secondary cart sent without checking active assignment', TRUE, NOW() - INTERVAL '5 days', NOW() - INTERVAL '5 days' + INTERVAL '13 minutes'),
  ('trp-u12', 'campus-git-guwahati', NULL, 'user-collector-2', 'Kamakhya Hostel -> North MRF', 'manual', 2.800, 'gps', 0.290, 'logged', 'unnecessary_trip', 'bin_not_needing_service', 'Bin did not require service yet', TRUE, NOW() - INTERVAL '4 days', NOW() - INTERVAL '4 days' + INTERVAL '16 minutes'),
  ('trp-u13', 'campus-git-guwahati', NULL, 'user-collector-1', 'Brahmaputra Hostel -> North MRF', 'smart_bin', 2.400, 'gps', 0.250, 'logged', 'unnecessary_trip', 'coordination_repeat', 'Collector dispatched early before stability window tuning', TRUE, NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days' + INTERVAL '14 minutes'),
  ('trp-u14', 'campus-git-guwahati', NULL, 'user-collector-2', 'Central Canteen -> North MRF', 'manual', 2.500, 'gps', 0.260, 'logged', 'unnecessary_trip', 'bin_not_needing_service', 'Manual walk-in request for < 5 kg', TRUE, NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days' + INTERVAL '15 minutes'),
  ('trp-u15', 'campus-git-guwahati', NULL, 'user-collector-1', 'Kamakhya Hostel -> North MRF', 'manual', 2.700, 'gps', 0.280, 'logged', 'unnecessary_trip', 'duplicate_dispatch', 'Duplicate request from hostel committee', TRUE, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '16 minutes')
ON CONFLICT (id) DO NOTHING;
