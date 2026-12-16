-- SCRAP-LINK Migration 006: Per-Collector Guwahati Demo Start Points & Persisted Demo Trip Playback

-- 1. Configurable routable-road starting point near IIIT Guwahati (Bongora) for each collector
ALTER TABLE campus_memberships ADD COLUMN IF NOT EXISTS demo_start_lat NUMERIC(9, 6);
ALTER TABLE campus_memberships ADD COLUMN IF NOT EXISTS demo_start_lng NUMERIC(9, 6);
ALTER TABLE campus_memberships ADD COLUMN IF NOT EXISTS demo_start_label TEXT;

UPDATE campus_memberships
SET
  demo_start_lat = CASE user_id
    WHEN 'user-collector-1' THEN 26.091200
    WHEN 'user-collector-2' THEN 26.088400
    ELSE 26.091200
  END,
  demo_start_lng = CASE user_id
    WHEN 'user-collector-1' THEN 91.571500
    WHEN 'user-collector-2' THEN 91.552500
    ELSE 91.571500
  END,
  demo_start_label = CASE user_id
    WHEN 'user-collector-1' THEN 'Bongora NH-17 Airport Approach Road (~1.9 km to IIITG Hostel A)'
    WHEN 'user-collector-2' THEN 'Azara–Bongora Link Road Approach (~1.5 km to IIITG Campus)'
    ELSE 'Bongora NH-17 Approach Road, Guwahati'
  END
WHERE role = 'collector' AND demo_start_lat IS NULL;

-- 2. Persisted demo playback progress on pickups so refreshing/resuming continues from last saved point
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS demo_progress_m NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS demo_current_lat NUMERIC(9, 6);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS demo_current_lng NUMERIC(9, 6);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS demo_speed_kmh NUMERIC(5, 2) NOT NULL DEFAULT 20.00;
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS demo_arrived BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS demo_updated_at TIMESTAMPTZ;
