-- SCRAP-LINK Migration 007: Organics Material Stream, Bioenergy Processor Profile & Rejected-Batch Resolution

-- 1. Extend buyer_profiles for Bioenergy / CBG Processors
ALTER TABLE buyer_profiles DROP CONSTRAINT IF EXISTS buyer_profiles_buyer_type_check;
ALTER TABLE buyer_profiles ADD CONSTRAINT buyer_profiles_buyer_type_check
  CHECK (buyer_type IN ('recycler', 'refurbisher', 'buyer', 'bioenergy_processor'));

ALTER TABLE buyer_profiles ADD COLUMN IF NOT EXISTS accepted_feedstocks TEXT;
ALTER TABLE buyer_profiles ADD COLUMN IF NOT EXISTS prohibited_contaminants TEXT;
ALTER TABLE buyer_profiles ADD COLUMN IF NOT EXISTS receiving_capacity_kg_per_day NUMERIC(10, 3);
ALTER TABLE buyer_profiles ADD COLUMN IF NOT EXISTS is_simulated BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Allow 'organic' in buyer_material_requirements
ALTER TABLE buyer_material_requirements DROP CONSTRAINT IF EXISTS buyer_material_requirements_material_category_check;
ALTER TABLE buyer_material_requirements ADD CONSTRAINT buyer_material_requirements_material_category_check
  CHECK (material_category IN ('PET', 'cardboard', 'electronics', 'metal', 'glass', 'organic', 'mixed'));

-- 3. Allow 'organic' in smart_bin_scans
ALTER TABLE smart_bin_scans DROP CONSTRAINT IF EXISTS smart_bin_scans_predicted_category_check;
ALTER TABLE smart_bin_scans ADD CONSTRAINT smart_bin_scans_predicted_category_check
  CHECK (predicted_category IN ('PET', 'cardboard', 'electronics', 'metal', 'glass', 'organic', 'mixed', 'unknown'));

-- 4. Extend material_batches with biogas_cbg/re_sorting destinations, rejection resolution, and processor-reported energy
ALTER TABLE material_batches DROP CONSTRAINT IF EXISTS material_batches_recovery_destination_check;
ALTER TABLE material_batches ADD CONSTRAINT material_batches_recovery_destination_check
  CHECK (recovery_destination IN ('reuse', 'refurbishment', 'parts_recovery', 'recycling', 'composting', 'biogas_cbg', 're_sorting', 'landfill_reject'));

ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS alternative_destination TEXT;
ALTER TABLE material_batches ADD COLUMN IF NOT EXISTS processor_energy_kwh NUMERIC(10, 2);

-- 5. Seed Demo Bioenergy Processor (Simulated CBG Processor in Guwahati Metro)
INSERT INTO users (id, email, full_name, phone, password_hash, is_demo)
VALUES (
  'user-buyer-4',
  'processor.kamrupbiogas@scraplink.in',
  'Dr. Hemanta Kalita',
  '+91-98640-22004',
  '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f',
  TRUE
) ON CONFLICT (id) DO NOTHING;

INSERT INTO campus_memberships (id, user_id, campus_id, role, department)
VALUES (
  'mem-9',
  'user-buyer-4',
  'campus-git-guwahati',
  'buyer',
  'Kamrup CBG & Bioenergy Plant (Demo)'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO buyer_profiles (
  id, user_id, campus_id, organization_name, buyer_type, service_area, contact_email, active,
  accepted_feedstocks, prohibited_contaminants, receiving_capacity_kg_per_day, is_simulated
) VALUES (
  'buyer-kamrup-cbg',
  'user-buyer-4',
  'campus-git-guwahati',
  'Kamrup CBG & Bioenergy Plant (Simulated)',
  'bioenergy_processor',
  'Guwahati Metro',
  'intake@kamrupcbg-demo.in',
  TRUE,
  'Source-separated hostel mess & canteen wet food scraps, vegetable peels, cooked food residue',
  'Plastic wrappers, cutlery, aluminium foil, glass, batteries, chemical cleaners',
  500.000,
  TRUE
) ON CONFLICT (id) DO NOTHING;

INSERT INTO buyer_material_requirements (
  id, buyer_id, material_category, min_weight_kg, max_contamination_pct, indicative_rate_paise_per_kg, active
) VALUES (
  'req-6',
  'buyer-kamrup-cbg',
  'organic',
  10.000,
  5.00,
  400,
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- 6. Seed Hostel A Mess Organics Smart Bin (SB-ORG-01) starting at 18 kg
INSERT INTO smart_bins (
  id, campus_id, location_id, code, label, waste_stream, capacity_kg,
  current_fill_pct, alert_active, last_reading_at, is_simulated,
  device_id, device_api_key, pickup_threshold_kg, reset_threshold_kg,
  stability_window_readings, current_weight_kg, preferred_collector_id,
  latitude, longitude, is_demo_placement
) VALUES (
  'bin-06',
  'campus-git-guwahati',
  'loc-hostel-brahmaputra',
  'SB-ORG-01',
  'Hostel A Mess Organics Smart Bin (SB-ORG-01)',
  'organic',
  45.000,
  72.00,
  FALSE,
  NOW() - INTERVAL '5 minutes',
  TRUE,
  'ESP32-SB-ORG-01',
  'demo-key-sb-org-01',
  20.000,
  5.000,
  2,
  18.000,
  'user-collector-1',
  26.080650,
  91.561350,
  TRUE
) ON CONFLICT (id) DO NOTHING;
