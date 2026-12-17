-- SCRAP-LINK Migration 009: Resident Service Address, Collection Calendar Schedules/Skips,
-- Demo Phone/OTP Support, Resident Wallet Credits, and Per-User AI Segregation Access Control

-- 1. Per-user AI Segregation access flag & resident service address
ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_segregation_access BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS service_location_id TEXT REFERENCES campus_locations(id);

-- Grant default AI Segregation access to campus admin (operator) and intake staff
UPDATE users
SET ai_segregation_access = TRUE
WHERE id IN ('user-operator-1', 'user-sorter-1');

-- Default resident service address
UPDATE users
SET service_location_id = 'loc-hostel-brahmaputra'
WHERE id = 'user-requester-1' AND service_location_id IS NULL;

-- 2. Location-based recurring collection schedule (0=Sunday .. 6=Saturday)
CREATE TABLE IF NOT EXISTS collection_schedules (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES campus_locations(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week >= 0 AND day_of_week <= 6),
  time_window TEXT,
  waste_stream TEXT NOT NULL DEFAULT 'Mixed Dry & Organics',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (location_id, day_of_week)
);

-- Seed IIIT Guwahati collection zone schedules
-- Hostel A: Mon, Wed, Fri (08:30 - 10:00 IST) and Sat (NULL -> "Time to be confirmed.")
-- Hostel B: Tue, Thu (09:00 - 10:30 IST) and Sat (10:00 - 11:30 IST)
-- Central Canteen: Mon-Sat (07:30 - 09:00 IST)
INSERT INTO collection_schedules (id, campus_id, location_id, day_of_week, time_window, waste_stream, active) VALUES
  ('sched-h1-mon', 'campus-git-guwahati', 'loc-hostel-brahmaputra', 1, '08:30 - 10:00 IST', 'Dry Recyclables & Mess Organics', TRUE),
  ('sched-h1-wed', 'campus-git-guwahati', 'loc-hostel-brahmaputra', 3, '08:30 - 10:00 IST', 'Dry Recyclables & Mess Organics', TRUE),
  ('sched-h1-fri', 'campus-git-guwahati', 'loc-hostel-brahmaputra', 5, '08:30 - 10:00 IST', 'Dry Recyclables & Mess Organics', TRUE),
  ('sched-h1-sat', 'campus-git-guwahati', 'loc-hostel-brahmaputra', 6, NULL,                'Weekend Campus Sweep', TRUE),

  ('sched-h2-tue', 'campus-git-guwahati', 'loc-hostel-kamakhya',    2, '09:00 - 10:30 IST', 'Dry Recyclables & Cardboard', TRUE),
  ('sched-h2-thu', 'campus-git-guwahati', 'loc-hostel-kamakhya',    4, '09:00 - 10:30 IST', 'Dry Recyclables & Cardboard', TRUE),
  ('sched-h2-sat', 'campus-git-guwahati', 'loc-hostel-kamakhya',    6, '10:00 - 11:30 IST', 'Weekend Campus Sweep', TRUE),

  ('sched-cnt-mon', 'campus-git-guwahati', 'loc-canteen-central',   1, '07:30 - 09:00 IST', 'Canteen Organics & Packaging', TRUE),
  ('sched-cnt-tue', 'campus-git-guwahati', 'loc-canteen-central',   2, '07:30 - 09:00 IST', 'Canteen Organics & Packaging', TRUE),
  ('sched-cnt-wed', 'campus-git-guwahati', 'loc-canteen-central',   3, '07:30 - 09:00 IST', 'Canteen Organics & Packaging', TRUE),
  ('sched-cnt-thu', 'campus-git-guwahati', 'loc-canteen-central',   4, '07:30 - 09:00 IST', 'Canteen Organics & Packaging', TRUE),
  ('sched-cnt-fri', 'campus-git-guwahati', 'loc-canteen-central',   5, '07:30 - 09:00 IST', 'Canteen Organics & Packaging', TRUE),
  ('sched-cnt-sat', 'campus-git-guwahati', 'loc-canteen-central',   6, NULL,                'Weekend Canteen Clearance', TRUE)
ON CONFLICT (location_id, day_of_week) DO NOTHING;

-- 3. Resident skipped collection occurrences (leaves future scheduled dates intact)
CREATE TABLE IF NOT EXISTS resident_collection_skips (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES campus_locations(id) ON DELETE CASCADE,
  scheduled_date DATE NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, location_id, scheduled_date)
);

CREATE INDEX IF NOT EXISTS idx_resident_skips_lookup
  ON resident_collection_skips (user_id, location_id, scheduled_date);

-- 4. Link ledger entries optionally to pickup_id for Wallet traceability
ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS pickup_id TEXT REFERENCES pickups(id) ON DELETE SET NULL;

-- Seed demo resident recovery credits for Ananya Sharma (user-requester-1) so Wallet has linked records
INSERT INTO ledger_entries (id, campus_id, user_id, transaction_id, pickup_id, entry_type, amount_paise, description, status) VALUES
  ('led-res-demo-1', 'campus-git-guwahati', 'user-requester-1', NULL, 'pickup-seed-2', 'requester_credit', 14700, 'Demo scrap recovery credit — 24.5 kg flattened cardboard (Canteen)', 'settled'),
  ('led-res-demo-2', 'campus-git-guwahati', 'user-requester-1', NULL, 'pickup-seed-1', 'requester_credit', 8500,  'Pending demo credit — scheduled cardboard collection (Hostel B)', 'pending')
ON CONFLICT (id) DO NOTHING;
