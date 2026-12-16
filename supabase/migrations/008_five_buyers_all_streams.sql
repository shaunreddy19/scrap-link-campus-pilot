-- SCRAP-LINK Migration 008: Multi-Buyer Matching for Recyclables & Dedicated Bio-Processing Plant Routing
-- - Dry/recyclable batches (PET, cardboard, electronics, metal, glass, mixed) go to all 4 general recyclers/buyers.
-- - Bio/organic batches (organic) go ONLY to bio-processing plants (Kamrup CBG & Bioenergy Plant).
-- - Bio-processing plants ONLY receive organic/bio feedstock batches.

-- 1. Seed 5th Demo Buyer (Guwahati Circular Recovery Hub)
INSERT INTO users (id, email, full_name, phone, password_hash, is_demo)
VALUES (
  'user-buyer-5',
  'buyer.guwahaticircular@scraplink.in',
  'Siddharth Barman',
  '+91-98640-22005',
  '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f',
  TRUE
) ON CONFLICT (id) DO NOTHING;

INSERT INTO campus_memberships (id, user_id, campus_id, role, department)
VALUES (
  'mem-10',
  'user-buyer-5',
  'campus-git-guwahati',
  'buyer',
  'Guwahati Circular Recovery Hub (Demo)'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO buyer_profiles (
  id, user_id, campus_id, organization_name, buyer_type, service_area, contact_email, active,
  accepted_feedstocks, prohibited_contaminants, receiving_capacity_kg_per_day, is_simulated
) VALUES (
  'buyer-guwahati-circular',
  'user-buyer-5',
  'campus-git-guwahati',
  'Guwahati Circular Recovery Hub (Simulated)',
  'recycler',
  'Guwahati Metro',
  'intake@guwahaticircular-demo.in',
  TRUE,
  'Multi-stream campus dry recyclables: PET, cardboard, e-waste, metal, and glass',
  'Wet food waste, hazardous chemicals, medical waste',
  400.000,
  TRUE
) ON CONFLICT (id) DO NOTHING;

-- 2. Clean up any cross-stream mismatch if migration was previously run
DELETE FROM buyer_material_requirements
WHERE buyer_id = 'buyer-kamrup-cbg' AND material_category <> 'organic';

DELETE FROM buyer_material_requirements
WHERE buyer_id IN ('buyer-assam-poly', 'buyer-brahmaputra-green', 'buyer-ne-ewaste', 'buyer-guwahati-circular')
  AND material_category = 'organic';

-- 3. Enable all 4 non-bio buyers across all dry/recyclable streams; keep bioenergy processor strictly on organic
INSERT INTO buyer_material_requirements (
  id, buyer_id, material_category, min_weight_kg, max_contamination_pct, indicative_rate_paise_per_kg, active
) VALUES
  -- Buyer 1: Assam PolyCycle Pvt Ltd
  ('req-b1-pet',         'buyer-assam-poly',        'PET',         1.000, 15.00, 2800, TRUE),
  ('req-b1-cardboard',   'buyer-assam-poly',        'cardboard',   1.000, 15.00, 1400, TRUE),
  ('req-b1-electronics', 'buyer-assam-poly',        'electronics', 1.000, 20.00, 11000, TRUE),
  ('req-b1-metal',       'buyer-assam-poly',        'metal',       1.000, 15.00, 4200, TRUE),
  ('req-b1-glass',       'buyer-assam-poly',        'glass',       1.000, 15.00, 900, TRUE),
  ('req-b1-mixed',       'buyer-assam-poly',        'mixed',       1.000, 20.00, 800, TRUE),

  -- Buyer 2: Brahmaputra Green Recyclers
  ('req-b2-pet',         'buyer-brahmaputra-green', 'PET',         1.000, 15.00, 2600, TRUE),
  ('req-b2-cardboard',   'buyer-brahmaputra-green', 'cardboard',   1.000, 15.00, 1350, TRUE),
  ('req-b2-electronics', 'buyer-brahmaputra-green', 'electronics', 1.000, 20.00, 10800, TRUE),
  ('req-b2-metal',       'buyer-brahmaputra-green', 'metal',       1.000, 15.00, 4500, TRUE),
  ('req-b2-glass',       'buyer-brahmaputra-green', 'glass',       1.000, 15.00, 950, TRUE),
  ('req-b2-mixed',       'buyer-brahmaputra-green', 'mixed',       1.000, 20.00, 750, TRUE),

  -- Buyer 3: Northeast E-Waste & Refurbishers
  ('req-b3-pet',         'buyer-ne-ewaste',         'PET',         1.000, 15.00, 2500, TRUE),
  ('req-b3-cardboard',   'buyer-ne-ewaste',         'cardboard',   1.000, 15.00, 1300, TRUE),
  ('req-b3-electronics', 'buyer-ne-ewaste',         'electronics', 1.000, 20.00, 12000, TRUE),
  ('req-b3-metal',       'buyer-ne-ewaste',         'metal',       1.000, 15.00, 4400, TRUE),
  ('req-b3-glass',       'buyer-ne-ewaste',         'glass',       1.000, 15.00, 850, TRUE),
  ('req-b3-mixed',       'buyer-ne-ewaste',         'mixed',       1.000, 20.00, 700, TRUE),

  -- Buyer 4: Kamrup CBG & Bioenergy Plant (Bio-processing plant — ONLY organic/bio feedstock)
  ('req-b4-organic',     'buyer-kamrup-cbg',        'organic',     1.000, 5.00,  400, TRUE),

  -- Buyer 5: Guwahati Circular Recovery Hub (Simulated)
  ('req-b5-pet',         'buyer-guwahati-circular', 'PET',         1.000, 15.00, 2700, TRUE),
  ('req-b5-cardboard',   'buyer-guwahati-circular', 'cardboard',   1.000, 15.00, 1450, TRUE),
  ('req-b5-electronics', 'buyer-guwahati-circular', 'electronics', 1.000, 20.00, 11500, TRUE),
  ('req-b5-metal',       'buyer-guwahati-circular', 'metal',       1.000, 15.00, 4300, TRUE),
  ('req-b5-glass',       'buyer-guwahati-circular', 'glass',       1.000, 15.00, 920, TRUE),
  ('req-b5-mixed',       'buyer-guwahati-circular', 'mixed',       1.000, 20.00, 780, TRUE)
ON CONFLICT (buyer_id, material_category) DO UPDATE SET
  min_weight_kg = LEAST(buyer_material_requirements.min_weight_kg, EXCLUDED.min_weight_kg),
  max_contamination_pct = CASE
    WHEN EXCLUDED.material_category = 'organic' THEN 5.00
    ELSE GREATEST(buyer_material_requirements.max_contamination_pct, EXCLUDED.max_contamination_pct)
  END,
  active = TRUE;
