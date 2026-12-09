-- DukaFlow Production PostgreSQL / Supabase Migration Reference
-- Mirrors the live SQLite schema with PostgreSQL UUIDs, NUMERIC(14,2) monetary types, and Row Level Security (RLS).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper function: checks whether the authenticated Supabase user belongs to a business
-- CREATE OR REPLACE FUNCTION public.is_business_member(target_business_id UUID)
-- RETURNS BOOLEAN AS $$
--   SELECT EXISTS (
--     SELECT 1 FROM business_members
--     WHERE business_id = target_business_id
--       AND user_id = auth.uid()
--       AND status = 'active'
--   );
-- $$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Example RLS Policies for multi-tenant isolation:
-- ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY businesses_member_select ON businesses FOR SELECT USING (public.is_business_member(id));
-- CREATE POLICY businesses_owner_update ON businesses FOR UPDATE USING (owner_user_id = auth.uid());

-- ALTER TABLE products ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY products_isolation ON products FOR ALL USING (public.is_business_member(business_id));

-- ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY sales_isolation ON sales FOR ALL USING (public.is_business_member(business_id));

-- ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY customers_isolation ON customers FOR ALL USING (public.is_business_member(business_id));

-- ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY expenses_isolation ON expenses FOR ALL USING (public.is_business_member(business_id));
