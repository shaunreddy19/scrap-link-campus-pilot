-- SCRAP-LINK Campus Pilot — Seed Data (Guwahati, Assam)
-- Demo password for all seeded accounts: scraplink2026

INSERT INTO campuses (id, name, city, state, service_area, timezone)
VALUES (
  'campus-git-guwahati',
  'Guwahati Institute of Technology (Pilot Campus)',
  'Guwahati',
  'Assam',
  'Guwahati Metro',
  'Asia/Kolkata'
) ON CONFLICT (id) DO NOTHING;

-- Demo users (password_hash is sha256('scraplink-salt:scraplink2026'))
INSERT INTO users (id, email, full_name, phone, password_hash, is_demo) VALUES
  ('user-requester-1', 'hostel.requester@git-guwahati.edu.in', 'Ananya Sharma', '+91-98640-11001', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE),
  ('user-operator-1', 'ops.admin@git-guwahati.edu.in', 'Rajesh Borah', '+91-98640-11002', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE),
  ('user-collector-1', 'collector.bikram@git-guwahati.edu.in', 'Bikram Das', '+91-98640-11003', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE),
  ('user-collector-2', 'collector.ravi@git-guwahati.edu.in', 'Ravi Kalita', '+91-98640-11004', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE),
  ('user-sorter-1', 'sorter.meera@git-guwahati.edu.in', 'Meera Gogoi', '+91-98640-11005', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE),
  ('user-buyer-1', 'buyer.assamplastic@scraplink.in', 'Pranab Saikia', '+91-98640-22001', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE),
  ('user-buyer-2', 'buyer.brahmaputrarecyclers@scraplink.in', 'Dipankar Hazarika', '+91-98640-22002', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE),
  ('user-buyer-3', 'buyer.neewaste@scraplink.in', 'Niharika Baruah', '+91-98640-22003', '7a4c9f8e8c3f6f7f164c7d6e66d4a0214596f3d0b55753d280954596c064015f', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO campus_memberships (id, user_id, campus_id, role, department) VALUES
  ('mem-1', 'user-requester-1', 'campus-git-guwahati', 'requester', 'Brahmaputra Hostel'),
  ('mem-2', 'user-operator-1', 'campus-git-guwahati', 'operator', 'Campus Sustainability Office'),
  ('mem-3', 'user-collector-1', 'campus-git-guwahati', 'collector', 'Fleet E-Cart 01'),
  ('mem-4', 'user-collector-2', 'campus-git-guwahati', 'collector', 'Fleet E-Cart 02'),
  ('mem-5', 'user-sorter-1', 'campus-git-guwahati', 'sorting_staff', 'North Campus MRF'),
  ('mem-6', 'user-buyer-1', 'campus-git-guwahati', 'buyer', 'Assam PolyCycle Pvt Ltd'),
  ('mem-7', 'user-buyer-2', 'campus-git-guwahati', 'buyer', 'Brahmaputra Green Recyclers'),
  ('mem-8', 'user-buyer-3', 'campus-git-guwahati', 'buyer', 'Northeast E-Waste & Refurbishers')
ON CONFLICT (id) DO NOTHING;

-- Campus locations (2 hostels, 1 canteen, 1 MRF sorting center)
INSERT INTO campus_locations (id, campus_id, name, location_type, address, latitude, longitude, active) VALUES
  ('loc-hostel-brahmaputra', 'campus-git-guwahati', 'Brahmaputra Hostel (Block A)', 'hostel', 'Hostel Road North, Sector 1, GIT Guwahati', 26.188200, 91.691500, TRUE),
  ('loc-hostel-kamakhya', 'campus-git-guwahati', 'Kamakhya Hostel (Block B)', 'hostel', 'Hostel Road East, Sector 2, GIT Guwahati', 26.189400, 91.693800, TRUE),
  ('loc-canteen-central', 'campus-git-guwahati', 'Central Campus Canteen', 'canteen', 'Student Activity Plaza, GIT Guwahati', 26.187100, 91.692600, TRUE),
  ('loc-mrf-north', 'campus-git-guwahati', 'North Campus Material Recovery Facility', 'sorting_center', 'Utility Gate 2, North Ring Road, GIT Guwahati', 26.190500, 91.690200, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Buyer profiles (3 buyers covering PET, cardboard, and electronics; 2 buyers eligible for PET)
INSERT INTO buyer_profiles (id, user_id, campus_id, organization_name, buyer_type, service_area, contact_email, active) VALUES
  ('buyer-assam-poly', 'user-buyer-1', 'campus-git-guwahati', 'Assam PolyCycle Pvt Ltd', 'recycler', 'Guwahati Metro', 'procurement@assampolycycle.in', TRUE),
  ('buyer-brahmaputra-green', 'user-buyer-2', 'campus-git-guwahati', 'Brahmaputra Green Recyclers', 'recycler', 'Guwahati Metro', 'desk@brahmaputragreen.in', TRUE),
  ('buyer-ne-ewaste', 'user-buyer-3', 'campus-git-guwahati', 'Northeast E-Waste & Refurbishers', 'refurbisher', 'Guwahati Metro', 'intake@neewaste.in', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO buyer_material_requirements (id, buyer_id, material_category, min_weight_kg, max_contamination_pct, indicative_rate_paise_per_kg, active) VALUES
  ('req-1', 'buyer-assam-poly', 'PET', 10.000, 10.00, 2800, TRUE),
  ('req-2', 'buyer-assam-poly', 'cardboard', 15.000, 12.00, 1400, TRUE),
  ('req-3', 'buyer-brahmaputra-green', 'PET', 5.000, 15.00, 2600, TRUE),
  ('req-4', 'buyer-brahmaputra-green', 'metal', 5.000, 15.00, 4500, TRUE),
  ('req-5', 'buyer-ne-ewaste', 'electronics', 2.000, 20.00, 12000, TRUE)
ON CONFLICT (id) DO NOTHING;

-- 5 Smart Bins (including 1 >= 80% full alert and 1 stale reading > 2 hours old)
INSERT INTO smart_bins (id, campus_id, location_id, code, label, waste_stream, capacity_kg, current_fill_pct, alert_active, last_reading_at, is_simulated) VALUES
  ('bin-01', 'campus-git-guwahati', 'loc-hostel-brahmaputra', 'BIN-BRH-01', 'Brahmaputra Hostel PET Bin', 'PET', 50.000, 86.00, TRUE, NOW() - INTERVAL '8 minutes', TRUE),
  ('bin-02', 'campus-git-guwahati', 'loc-hostel-brahmaputra', 'BIN-BRH-02', 'Brahmaputra Hostel Paper & Cardboard', 'cardboard', 60.000, 48.00, FALSE, NOW() - INTERVAL '12 minutes', TRUE),
  ('bin-03', 'campus-git-guwahati', 'loc-hostel-kamakhya', 'BIN-KMK-01', 'Kamakhya Hostel Dry Recyclables', 'PET', 50.000, 62.00, FALSE, NOW() - INTERVAL '15 minutes', TRUE),
  ('bin-04', 'campus-git-guwahati', 'loc-canteen-central', 'BIN-CNT-01', 'Central Canteen Packaging Bin', 'cardboard', 80.000, 74.00, FALSE, NOW() - INTERVAL '6 minutes', TRUE),
  ('bin-05', 'campus-git-guwahati', 'loc-mrf-north', 'BIN-MRF-01', 'MRF E-Waste Drop Bin', 'electronics', 40.000, 35.00, FALSE, NOW() - INTERVAL '3 hours', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO smart_bin_readings (id, bin_id, fill_pct, alert_triggered, is_simulated, recorded_at) VALUES
  ('read-01', 'bin-01', 86.00, TRUE, TRUE, NOW() - INTERVAL '8 minutes'),
  ('read-02', 'bin-02', 48.00, FALSE, TRUE, NOW() - INTERVAL '12 minutes'),
  ('read-03', 'bin-03', 62.00, FALSE, TRUE, NOW() - INTERVAL '15 minutes'),
  ('read-04', 'bin-04', 74.00, FALSE, TRUE, NOW() - INTERVAL '6 minutes'),
  ('read-05', 'bin-05', 35.00, FALSE, TRUE, NOW() - INTERVAL '3 hours')
ON CONFLICT (id) DO NOTHING;

-- Initial GPS positions for both collectors (simulated Guwahati campus route)
INSERT INTO vehicle_locations (id, campus_id, collector_id, vehicle_code, latitude, longitude, speed_kmh, heading_label, route_step, is_simulated, recorded_at) VALUES
  ('veh-01', 'campus-git-guwahati', 'user-collector-1', 'ECART-GHY-01', 26.188200, 91.691500, 14.50, 'Near Brahmaputra Hostel', 1, TRUE, NOW() - INTERVAL '3 minutes'),
  ('veh-02', 'campus-git-guwahati', 'user-collector-2', 'ECART-GHY-02', 26.187100, 91.692600, 0.00, 'Parked at Central Canteen', 2, TRUE, NOW() - INTERVAL '9 minutes')
ON CONFLICT (id) DO NOTHING;

-- Electronics Reference Price Catalogue (indicative values in integer paise)
INSERT INTO electronics_reference_prices (id, device_model, normalized_model, category, base_min_paise, base_max_paise, notes) VALUES
  ('eref-1', 'Dell Latitude 5420', 'dell latitude 5420', 'laptop', 1200000, 1850000, '11th Gen i5 enterprise laptop; strong campus refurbishment demand'),
  ('eref-2', 'HP ProBook 450 G8', 'hp probook 450 g8', 'laptop', 1100000, 1700000, 'Standard academic lab laptop'),
  ('eref-3', 'Lenovo ThinkPad T14', 'lenovo thinkpad t14', 'laptop', 1350000, 2100000, 'High parts and refurbishment value'),
  ('eref-4', 'Dell 24-inch LED Monitor', 'dell 24-inch led monitor', 'monitor', 220000, 380000, 'FHD IPS display; reuse if panel intact'),
  ('eref-5', 'Cisco Catalyst 2960 Switch', 'cisco catalyst 2960 switch', 'networking', 300000, 550000, 'Managed lab switch; refurbish or recover components'),
  ('eref-6', 'APC Back-UPS 600VA', 'apc back-ups 600va', 'power', 45000, 95000, 'Requires battery inspection before reuse'),
  ('eref-7', 'Epson EcoTank L3250 Printer', 'epson ecotank l3250 printer', 'printer', 250000, 420000, 'Check printhead nozzle health'),
  ('eref-8', 'Android Smartphone (Mid-Range)', 'android smartphone', 'mobile', 180000, 350000, 'Wipe data and verify battery health')
ON CONFLICT (id) DO NOTHING;

-- Seeded sample pickups to populate queues right away
INSERT INTO pickups (id, campus_id, location_id, requester_id, waste_type, estimated_weight_kg, collected_weight_kg, preferred_slot, scheduled_date, is_scheduled, notes, status) VALUES
  ('pickup-seed-1', 'campus-git-guwahati', 'loc-hostel-kamakhya', 'user-requester-1', 'cardboard', 18.000, NULL, '10:00 - 11:30 IST', CURRENT_DATE + 1, TRUE, 'Weekly scheduled dry cardboard collection from Block B storeroom', 'requested'),
  ('pickup-seed-2', 'campus-git-guwahati', 'loc-canteen-central', 'user-requester-1', 'cardboard', 25.000, 24.500, '08:30 - 10:00 IST', CURRENT_DATE, FALSE, 'Flattened supply cartons near Canteen service gate', 'collected')
ON CONFLICT (id) DO NOTHING;

INSERT INTO collector_assignments (id, pickup_id, collector_id, assigned_by, status, notes, assigned_at, ended_at) VALUES
  ('assign-seed-2', 'pickup-seed-2', 'user-collector-2', 'user-operator-1', 'completed', 'Morning canteen clearance', NOW() - INTERVAL '2 hours', NOW() - INTERVAL '45 minutes')
ON CONFLICT (id) DO NOTHING;

INSERT INTO pickup_status_history (id, pickup_id, from_status, to_status, changed_by, reason, created_at) VALUES
  ('psh-1', 'pickup-seed-1', NULL, 'requested', 'user-requester-1', 'Scheduled weekly pickup created', NOW() - INTERVAL '4 hours'),
  ('psh-2', 'pickup-seed-2', NULL, 'requested', 'user-requester-1', 'Canteen carton pickup requested', NOW() - INTERVAL '3 hours'),
  ('psh-3', 'pickup-seed-2', 'requested', 'assigned', 'user-operator-1', 'Assigned to Ravi Kalita', NOW() - INTERVAL '2 hours'),
  ('psh-4', 'pickup-seed-2', 'assigned', 'en_route', 'user-collector-2', 'Collector started trip', NOW() - INTERVAL '90 minutes'),
  ('psh-5', 'pickup-seed-2', 'en_route', 'collected', 'user-collector-2', 'Collected 24.5 kg cardboard', NOW() - INTERVAL '45 minutes')
ON CONFLICT (id) DO NOTHING;

-- Seeded initial collector earning for completed pickup-seed-2
INSERT INTO ledger_entries (id, campus_id, user_id, transaction_id, entry_type, amount_paise, description, status) VALUES
  ('led-seed-1', 'campus-git-guwahati', 'user-collector-2', NULL, 'collector_earning', 12250, 'Collection payout for pickup-seed-2 (24.5 kg cardboard)', 'settled')
ON CONFLICT (id) DO NOTHING;
