-- SCRAP-LINK Campus Pilot — Initial PostgreSQL Schema
-- Money stored in integer paise (1 INR = 100 paise)
-- Weights stored in kilograms with NUMERIC(10,3)
-- Timestamps stored in UTC (TIMESTAMPTZ), displayed in IST on frontend

CREATE TABLE IF NOT EXISTS campuses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  service_area TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campus_memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('requester', 'operator', 'collector', 'sorting_staff', 'buyer')),
  department TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, campus_id, role)
);

CREATE TABLE IF NOT EXISTS campus_locations (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL CHECK (location_type IN ('hostel', 'canteen', 'academic', 'sorting_center', 'gate')),
  address TEXT NOT NULL,
  latitude NUMERIC(9, 6) NOT NULL,
  longitude NUMERIC(9, 6) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pickups (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES campus_locations(id),
  requester_id TEXT NOT NULL REFERENCES users(id),
  waste_type TEXT NOT NULL CHECK (waste_type IN ('PET', 'cardboard', 'electronics', 'metal', 'glass', 'organic', 'mixed')),
  estimated_weight_kg NUMERIC(10, 3) NOT NULL CHECK (estimated_weight_kg > 0),
  collected_weight_kg NUMERIC(10, 3) CHECK (collected_weight_kg IS NULL OR collected_weight_kg > 0),
  preferred_slot TEXT NOT NULL,
  scheduled_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_scheduled BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'assigned', 'en_route', 'collected', 'cancelled', 'skipped', 'failed')),
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collector_assignments (
  id TEXT PRIMARY KEY,
  pickup_id TEXT NOT NULL REFERENCES pickups(id) ON DELETE CASCADE,
  collector_id TEXT NOT NULL REFERENCES users(id),
  assigned_by TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reassigned', 'completed', 'failed', 'cancelled')),
  notes TEXT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

-- Enforce at most one active collector assignment per pickup
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_assignment_per_pickup
  ON collector_assignments (pickup_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS pickup_status_history (
  id TEXT PRIMARY KEY,
  pickup_id TEXT NOT NULL REFERENCES pickups(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT NOT NULL REFERENCES users(id),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS buyer_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  organization_name TEXT NOT NULL,
  buyer_type TEXT NOT NULL CHECK (buyer_type IN ('recycler', 'refurbisher', 'buyer')),
  service_area TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS buyer_material_requirements (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES buyer_profiles(id) ON DELETE CASCADE,
  material_category TEXT NOT NULL CHECK (material_category IN ('PET', 'cardboard', 'electronics', 'metal', 'glass', 'mixed')),
  min_weight_kg NUMERIC(10, 3) NOT NULL CHECK (min_weight_kg >= 0),
  max_contamination_pct NUMERIC(5, 2) NOT NULL CHECK (max_contamination_pct >= 0 AND max_contamination_pct <= 100),
  indicative_rate_paise_per_kg INTEGER NOT NULL CHECK (indicative_rate_paise_per_kg >= 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (buyer_id, material_category)
);

CREATE TABLE IF NOT EXISTS material_batches (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  pickup_id TEXT NOT NULL REFERENCES pickups(id) ON DELETE CASCADE,
  sorted_by TEXT NOT NULL REFERENCES users(id),
  batch_type TEXT NOT NULL DEFAULT 'sellable' CHECK (batch_type IN ('sellable', 'reject')),
  material_category TEXT NOT NULL CHECK (material_category IN ('PET', 'cardboard', 'electronics', 'metal', 'glass', 'mixed', 'reject')),
  ai_suggested_category TEXT,
  ai_confidence NUMERIC(4, 3),
  ai_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  ai_corrected BOOLEAN NOT NULL DEFAULT FALSE,
  net_weight_kg NUMERIC(10, 3) NOT NULL CHECK (net_weight_kg > 0),
  quality_grade TEXT NOT NULL CHECK (quality_grade IN ('A', 'B', 'C', 'reject')),
  contamination_pct NUMERIC(5, 2) NOT NULL CHECK (contamination_pct >= 0 AND contamination_pct <= 100),
  sorting_location TEXT NOT NULL,
  sorted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'handed_over', 'sold', 'reject_logged')),
  reserved_by_buyer_id TEXT REFERENCES buyer_profiles(id),
  reserved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES material_batches(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES buyer_profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'declined', 'accepted', 'closed')),
  match_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  proposed_amount_paise INTEGER NOT NULL CHECK (proposed_amount_paise >= 0),
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (batch_id, buyer_id)
);

-- Enforce at most one accepted offer (reservation) per batch
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_accepted_offer_per_batch
  ON offers (batch_id)
  WHERE status = 'accepted';

CREATE TABLE IF NOT EXISTS handovers (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL UNIQUE REFERENCES material_batches(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES offers(id),
  sender_operator_id TEXT REFERENCES users(id),
  buyer_id TEXT NOT NULL REFERENCES buyer_profiles(id),
  measured_weight_kg NUMERIC(10, 3) NOT NULL CHECK (measured_weight_kg > 0),
  final_weight_kg NUMERIC(10, 3) NOT NULL CHECK (final_weight_kg > 0),
  agreed_amount_paise INTEGER NOT NULL CHECK (agreed_amount_paise >= 0),
  operator_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  operator_confirmed_at TIMESTAMPTZ,
  operator_confirmed_by TEXT REFERENCES users(id),
  buyer_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  buyer_confirmed_at TIMESTAMPTZ,
  buyer_confirmed_by TEXT REFERENCES users(id),
  details_version INTEGER NOT NULL DEFAULT 1,
  handover_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending_confirmation' CHECK (status IN ('pending_confirmation', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  handover_id TEXT NOT NULL UNIQUE REFERENCES handovers(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL UNIQUE REFERENCES material_batches(id),
  buyer_id TEXT NOT NULL REFERENCES buyer_profiles(id),
  final_weight_kg NUMERIC(10, 3) NOT NULL CHECK (final_weight_kg > 0),
  agreed_amount_paise INTEGER NOT NULL CHECK (agreed_amount_paise >= 0),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'settled')),
  settled_by TEXT REFERENCES users(id),
  settled_at TIMESTAMPTZ,
  settlement_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  transaction_id TEXT REFERENCES transactions(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('requester_credit', 'collector_earning', 'buyer_payable', 'campus_revenue')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS smart_bins (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES campus_locations(id),
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  waste_stream TEXT NOT NULL,
  capacity_kg NUMERIC(10, 3) NOT NULL CHECK (capacity_kg > 0),
  current_fill_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (current_fill_pct >= 0 AND current_fill_pct <= 100),
  alert_active BOOLEAN NOT NULL DEFAULT FALSE,
  last_reading_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS smart_bin_readings (
  id TEXT PRIMARY KEY,
  bin_id TEXT NOT NULL REFERENCES smart_bins(id) ON DELETE CASCADE,
  fill_pct NUMERIC(5, 2) NOT NULL CHECK (fill_pct >= 0 AND fill_pct <= 100),
  alert_triggered BOOLEAN NOT NULL DEFAULT FALSE,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicle_locations (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  collector_id TEXT NOT NULL REFERENCES users(id),
  vehicle_code TEXT NOT NULL,
  latitude NUMERIC(9, 6) NOT NULL,
  longitude NUMERIC(9, 6) NOT NULL,
  speed_kmh NUMERIC(5, 2) NOT NULL DEFAULT 0,
  heading_label TEXT NOT NULL,
  route_step INTEGER NOT NULL DEFAULT 0,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS electronics_reference_prices (
  id TEXT PRIMARY KEY,
  device_model TEXT NOT NULL,
  normalized_model TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  base_min_paise INTEGER NOT NULL CHECK (base_min_paise >= 0),
  base_max_paise INTEGER NOT NULL CHECK (base_max_paise >= base_min_paise),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id),
  actor_role TEXT,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for common query paths
CREATE INDEX IF NOT EXISTS idx_pickups_campus_status ON pickups(campus_id, status);
CREATE INDEX IF NOT EXISTS idx_pickups_requester ON pickups(requester_id);
CREATE INDEX IF NOT EXISTS idx_assignments_collector ON collector_assignments(collector_id, status);
CREATE INDEX IF NOT EXISTS idx_batches_pickup ON material_batches(pickup_id);
CREATE INDEX IF NOT EXISTS idx_batches_status ON material_batches(campus_id, status);
CREATE INDEX IF NOT EXISTS idx_offers_buyer ON offers(buyer_id, status);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger_entries(user_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_locations_collector ON vehicle_locations(collector_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_events_campus ON audit_events(campus_id, created_at DESC);
