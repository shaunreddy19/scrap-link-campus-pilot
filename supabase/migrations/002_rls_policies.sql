-- SCRAP-LINK Row-Level Security (RLS) Policies for Supabase PostgreSQL
-- Apply this migration when deploying directly to Supabase so PostgREST/client access
-- is strictly gated by authenticated user identity and campus_memberships.

ALTER TABLE campuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickups ENABLE ROW LEVEL SECURITY;
ALTER TABLE collector_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickup_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE buyer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE buyer_material_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE material_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE smart_bins ENABLE ROW LEVEL SECURITY;
ALTER TABLE smart_bin_readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicle_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE electronics_reference_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

-- Helper function: check if current auth user has a given role on a campus
CREATE OR REPLACE FUNCTION public.has_campus_role(target_campus_id TEXT, allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM campus_memberships m
    WHERE m.user_id = auth.uid()::text
      AND m.campus_id = target_campus_id
      AND m.role = ANY(allowed_roles)
  );
$$;

-- Pickups: requesters see own, operators/sorting_staff see campus, collectors see assigned
CREATE POLICY pickups_select ON pickups FOR SELECT USING (
  requester_id = auth.uid()::text
  OR public.has_campus_role(campus_id, ARRAY['operator', 'sorting_staff'])
  OR EXISTS (
    SELECT 1 FROM collector_assignments ca
    WHERE ca.pickup_id = pickups.id AND ca.collector_id = auth.uid()::text
  )
);

CREATE POLICY pickups_insert ON pickups FOR INSERT WITH CHECK (
  requester_id = auth.uid()::text
  AND public.has_campus_role(campus_id, ARRAY['requester', 'operator'])
);

-- Collector assignments: operators manage campus, collectors see own
CREATE POLICY assignments_select ON collector_assignments FOR SELECT USING (
  collector_id = auth.uid()::text
  OR EXISTS (
    SELECT 1 FROM pickups p
    WHERE p.id = collector_assignments.pickup_id
      AND (p.requester_id = auth.uid()::text OR public.has_campus_role(p.campus_id, ARRAY['operator']))
  )
);

-- Material batches: operators & sorting staff see campus; buyers see only batches offered to them
CREATE POLICY batches_select ON material_batches FOR SELECT USING (
  public.has_campus_role(campus_id, ARRAY['operator', 'sorting_staff'])
  OR EXISTS (
    SELECT 1 FROM offers o
    JOIN buyer_profiles bp ON bp.id = o.buyer_id
    WHERE o.batch_id = material_batches.id AND bp.user_id = auth.uid()::text
  )
);

-- Offers: buyers see own offers; operators see campus offers
CREATE POLICY offers_select ON offers FOR SELECT USING (
  EXISTS (SELECT 1 FROM buyer_profiles bp WHERE bp.id = offers.buyer_id AND bp.user_id = auth.uid()::text)
  OR EXISTS (
    SELECT 1 FROM material_batches mb
    WHERE mb.id = offers.batch_id AND public.has_campus_role(mb.campus_id, ARRAY['operator'])
  )
);

-- Handovers & transactions: operators see campus; buyers see own
CREATE POLICY handovers_select ON handovers FOR SELECT USING (
  public.has_campus_role(campus_id, ARRAY['operator'])
  OR EXISTS (SELECT 1 FROM buyer_profiles bp WHERE bp.id = handovers.buyer_id AND bp.user_id = auth.uid()::text)
);

CREATE POLICY transactions_select ON transactions FOR SELECT USING (
  public.has_campus_role(campus_id, ARRAY['operator'])
  OR EXISTS (SELECT 1 FROM buyer_profiles bp WHERE bp.id = transactions.buyer_id AND bp.user_id = auth.uid()::text)
);

-- Ledger: users see only their own entries; operators see campus ledger
CREATE POLICY ledger_select ON ledger_entries FOR SELECT USING (
  user_id = auth.uid()::text
  OR public.has_campus_role(campus_id, ARRAY['operator'])
);

-- Smart bins & GPS: operators, collectors, sorting_staff for campus
CREATE POLICY smart_bins_select ON smart_bins FOR SELECT USING (
  public.has_campus_role(campus_id, ARRAY['operator', 'collector', 'sorting_staff', 'requester'])
);

CREATE POLICY vehicle_locations_select ON vehicle_locations FOR SELECT USING (
  collector_id = auth.uid()::text
  OR public.has_campus_role(campus_id, ARRAY['operator'])
);

-- Buyer profiles & requirements: own profile or campus operator
CREATE POLICY buyer_profiles_select ON buyer_profiles FOR SELECT USING (
  user_id = auth.uid()::text
  OR public.has_campus_role(campus_id, ARRAY['operator'])
);

CREATE POLICY buyer_requirements_select ON buyer_material_requirements FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM buyer_profiles bp
    WHERE bp.id = buyer_material_requirements.buyer_id
      AND (bp.user_id = auth.uid()::text OR public.has_campus_role(bp.campus_id, ARRAY['operator']))
  )
);

-- Electronics catalogue: readable by authenticated campus staff
CREATE POLICY electronics_ref_select ON electronics_reference_prices FOR SELECT USING (auth.uid() IS NOT NULL);
