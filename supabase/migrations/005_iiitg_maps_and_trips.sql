-- SCRAP-LINK Migration 005: IIIT Guwahati (Bongora) Coordinates, Pin Metadata & Planned Route Fields

-- 1. Update campus metadata to IIIT Guwahati (Bongora, near Guwahati International Airport)
UPDATE campuses
SET
  name = 'IIIT Guwahati (Bongora Campus Pilot)',
  city = 'Guwahati (Bongora)',
  state = 'Assam',
  service_area = 'Guwahati Metro'
WHERE id = 'campus-git-guwahati';

-- 2. Add demo pin label & access instructions to campus_locations
ALTER TABLE campus_locations ADD COLUMN IF NOT EXISTS is_demo_pin BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE campus_locations ADD COLUMN IF NOT EXISTS access_instructions TEXT;

-- Update seeded campus locations to verified IIIT Guwahati Bongora coordinates (26.0812, 91.5619)
-- Proposed internal campus points are explicitly marked is_demo_pin = TRUE
UPDATE campus_locations
SET
  name = 'Hostel A (Boys Hostel)',
  address = 'IIIT Guwahati Campus, Bongora, Guwahati, Assam 781015',
  latitude = 26.080400,
  longitude = 91.561000,
  is_demo_pin = TRUE,
  access_instructions = 'Enter via IIITG Main Gate, turn left at Academic Block road, pull up to Hostel A rear service bay.'
WHERE id = 'loc-hostel-brahmaputra';

UPDATE campus_locations
SET
  name = 'Hostel B (Girls Hostel)',
  address = 'IIIT Guwahati Campus, Bongora, Guwahati, Assam 781015',
  latitude = 26.079600,
  longitude = 91.562400,
  is_demo_pin = TRUE,
  access_instructions = 'Follow East Hostel Lane past the central quadrangle; park beside Hostel B utility ramp.'
WHERE id = 'loc-hostel-kamakhya';

UPDATE campus_locations
SET
  name = 'Central Campus Canteen',
  address = 'Student Activity Area, IIIT Guwahati, Bongora, Assam 781015',
  latitude = 26.081500,
  longitude = 91.561800,
  is_demo_pin = TRUE,
  access_instructions = 'Use the rear canteen loading dock next to the kitchen service door.'
WHERE id = 'loc-canteen-central';

UPDATE campus_locations
SET
  name = 'Campus Sorting Point (MRF)',
  address = 'North Utility Bay, IIIT Guwahati, Bongora, Assam 781015',
  latitude = 26.082300,
  longitude = 91.560200,
  is_demo_pin = TRUE,
  access_instructions = 'Drive straight from Main Gate towards North Utility shed; weigh load at MRF intake bay.'
WHERE id = 'loc-mrf-north';

INSERT INTO campus_locations (id, campus_id, name, location_type, address, latitude, longitude, active, is_demo_pin, access_instructions)
VALUES (
  'loc-gate-iiitg',
  'campus-git-guwahati',
  'IIIT Guwahati Main Gate (Bongora)',
  'gate',
  'NH-17 Approach Road, Bongora, Guwahati, Assam 781015',
  26.083500,
  91.563200,
  TRUE,
  TRUE,
  'Check in with campus security gate before proceeding to hostel or canteen pickup bays.'
) ON CONFLICT (id) DO NOTHING;

-- 3. Store exact coordinates on smart_bins so automatic pickups use their bin's coordinates
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS latitude NUMERIC(9, 6);
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS longitude NUMERIC(9, 6);
ALTER TABLE smart_bins ADD COLUMN IF NOT EXISTS is_demo_placement BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE smart_bins
SET
  code = CASE id WHEN 'bin-01' THEN 'SB-01' ELSE code END,
  label = CASE id WHEN 'bin-01' THEN 'Hostel A Smart Bin (SB-01)' ELSE label END,
  latitude = CASE id
    WHEN 'bin-01' THEN 26.080420
    WHEN 'bin-02' THEN 26.080550
    WHEN 'bin-03' THEN 26.079620
    WHEN 'bin-04' THEN 26.081520
    WHEN 'bin-05' THEN 26.082320
    ELSE 26.081200
  END,
  longitude = CASE id
    WHEN 'bin-01' THEN 91.560980
    WHEN 'bin-02' THEN 91.561120
    WHEN 'bin-03' THEN 91.562420
    WHEN 'bin-04' THEN 91.561820
    WHEN 'bin-05' THEN 91.560220
    ELSE 91.561900
  END,
  is_demo_placement = TRUE
WHERE latitude IS NULL;

-- 4. Store destination coordinates and planned route metrics separately from live KPI actual GPS distance
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS destination_lat NUMERIC(9, 6);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS destination_lng NUMERIC(9, 6);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS planned_distance_km NUMERIC(10, 3);
ALTER TABLE pickups ADD COLUMN IF NOT EXISTS planned_duration_sec INTEGER;

UPDATE pickups p
SET
  destination_lat = COALESCE(
    (SELECT sb.latitude FROM smart_bins sb WHERE sb.id = p.source_bin_id),
    cl.latitude
  ),
  destination_lng = COALESCE(
    (SELECT sb.longitude FROM smart_bins sb WHERE sb.id = p.source_bin_id),
    cl.longitude
  )
FROM campus_locations cl
WHERE cl.id = p.location_id
  AND p.destination_lat IS NULL;

-- 5. Update seeded collector vehicle positions to IIIT Guwahati Bongora approach
UPDATE vehicle_locations
SET
  latitude = CASE id WHEN 'veh-01' THEN 26.091200 ELSE 26.083500 END,
  longitude = CASE id WHEN 'veh-01' THEN 91.571500 ELSE 91.563200 END,
  heading_label = CASE id
    WHEN 'veh-01' THEN 'Bongora Airport Road Approach (Demo Start)'
    ELSE 'IIIT Guwahati Main Gate'
  END
WHERE id IN ('veh-01', 'veh-02');
