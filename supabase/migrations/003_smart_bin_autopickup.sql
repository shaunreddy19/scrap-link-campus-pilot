-- SCRAP-LINK Migration 003: Automatic Smart-Bin Weight, Camera Scan, Auto-Pickup & Notifications

-- 1. Extend smart_bins with device identity, load-cell weight, configurable thresholds, stability & arm state
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS device_id TEXT;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS device_api_key TEXT;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS pickup_threshold_kg NUMERIC(10, 3) NOT NULL DEFAULT 20.000;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS reset_threshold_kg NUMERIC(10, 3) NOT NULL DEFAULT 5.000;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS stability_window_readings INTEGER NOT NULL DEFAULT 2;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS current_weight_kg NUMERIC(10, 3) NOT NULL DEFAULT 0.000;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS consecutive_above_threshold INTEGER NOT NULL DEFAULT 0;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS consecutive_below_reset INTEGER NOT NULL DEFAULT 0;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS device_status TEXT NOT NULL DEFAULT 'online';
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS scanner_status TEXT NOT NULL DEFAULT 'online';
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS arm_state TEXT NOT NULL DEFAULT 'armed';
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS last_collected_at TIMESTAMPTZ;
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS preferred_collector_id TEXT REFERENCES users(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_smart_bins_device_id ON smart_bins(device_id) WHERE device_id IS NOT NULL;

-- 2. Extend smart_bin_readings for event idempotency, out-of-order protection, and separate weight vs optional fill %
ALTER TABLE smart_bin_readings ADD COLUMN IF NOT EXISTS event_id TEXT;
ALTER TABLE smart_bin_readings ADD COLUMN IF NOT EXISTS net_weight_kg NUMERIC(10, 3);
ALTER TABLE smart_bin_readings ADD COLUMN IF NOT EXISTS reading_timestamp TIMESTAMPTZ;
ALTER TABLE smart_bin_readings ALTER COLUMN fill_pct DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_smart_bin_readings_event_id ON smart_bin_readings(event_id) WHERE event_id IS NOT NULL;

-- 3. Smart bin camera scan events
CREATE TABLE IF NOT EXISTS smart_bin_scans (
  id TEXT PRIMARY KEY,
  bin_id TEXT NOT NULL REFERENCES smart_bins(id) ON DELETE CASCADE,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  event_id TEXT UNIQUE,
  predicted_category TEXT NOT NULL CHECK (predicted_category IN ('PET', 'cardboard', 'electronics', 'metal', 'glass', 'mixed', 'unknown')),
  confidence NUMERIC(4, 3),
  image_ref TEXT,
  status TEXT NOT NULL DEFAULT 'classified' CHECK (status IN ('classified', 'unknown', 'pending')),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_smart_bin_scans_bin_time ON smart_bin_scans(bin_id, scanned_at DESC);

-- 4. Extend pickups to distinguish Manual Request vs Smart Bin automatic pickups
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS source_bin_id TEXT REFERENCES smart_bins(id);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS detected_weight_kg NUMERIC(10, 3);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS threshold_kg NUMERIC(10, 3);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS scan_summary TEXT;
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS scan_status TEXT;
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS alert_triggered_at TIMESTAMPTZ;

-- Enforce at most ONE open automatic pickup per smart bin in the database
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_autopickup_per_bin
  ON pickups (source_bin_id)
  WHERE source = 'smart_bin' AND status IN ('requested', 'assigned', 'en_route');

-- 5. In-app notifications for collectors and operators
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pickup_id TEXT REFERENCES pickups(id) ON DELETE CASCADE,
  bin_id TEXT REFERENCES smart_bins(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read, created_at DESC);

-- 6. Backfill seeded Guwahati smart bins with device IDs, demo API keys, and route collectors
UPDATE smart_bins
SET
  device_id = CASE id
    WHEN 'bin-01' THEN 'ESP32-SB-01'
    WHEN 'bin-02' THEN 'ESP32-SB-02'
    WHEN 'bin-03' THEN 'ESP32-SB-03'
    WHEN 'bin-04' THEN 'ESP32-SB-04'
    WHEN 'bin-05' THEN 'ESP32-SB-05'
    ELSE 'ESP32-' || UPPER(id)
  END,
  device_api_key = CASE id
    WHEN 'bin-01' THEN 'demo-key-sb-01'
    WHEN 'bin-02' THEN 'demo-key-sb-02'
    WHEN 'bin-03' THEN 'demo-key-sb-03'
    WHEN 'bin-04' THEN 'demo-key-sb-04'
    WHEN 'bin-05' THEN 'demo-key-sb-05'
    ELSE 'demo-key-' || id
  END,
  current_weight_kg = CASE id
    WHEN 'bin-01' THEN 18.000
    WHEN 'bin-02' THEN 9.500
    WHEN 'bin-03' THEN 12.200
    WHEN 'bin-04' THEN 14.800
    WHEN 'bin-05' THEN 6.400
    ELSE current_weight_kg
  END,
  pickup_threshold_kg = 20.000,
  reset_threshold_kg = 5.000,
  stability_window_readings = 2,
  preferred_collector_id = CASE id
    WHEN 'bin-01' THEN 'user-collector-1'
    WHEN 'bin-02' THEN 'user-collector-1'
    WHEN 'bin-03' THEN 'user-collector-1'
    WHEN 'bin-04' THEN 'user-collector-2'
    WHEN 'bin-05' THEN 'user-collector-2'
    ELSE 'user-collector-1'
  END
WHERE device_id IS NULL;
