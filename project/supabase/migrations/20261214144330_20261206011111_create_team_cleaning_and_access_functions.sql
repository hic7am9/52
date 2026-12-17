/*
# Team, cleaning, technicians tables + access/role/invite functions + cleaner view (retry)

Same logical migration as the previous attempt; that run failed because the
REVOKE/GRANT for consume_invite referenced the wrong argument type list
((text, uuid, uuid) instead of the actual (text, uuid, text)). Fixed here.

1. New tables: team_members, team_invites, cleaner_apartments, cleaning_logs,
   technicians.
2. New view: cleaner_apartments_view (security_invoker).
3. New functions: get_my_role(), get_my_owner_id(), my_access_state(),
   consume_invite(p_token text, p_user_id uuid, p_email text),
   mark_apartment_clean(p_apartment_id uuid, p_visit_count int,
   p_visit_from_date date, p_visit_to_date date).
4. Security: RLS on all tables, owner/member-scoped policies, EXECUTE
   revoked from PUBLIC/anon and granted to authenticated.
5. Idempotent: IF NOT EXISTS / drop-then-create policies and functions.
*/

-- ---------- team_members ----------
CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  role text NOT NULL CHECK (role IN ('owner','host','cleaner')),
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, email)
);

ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_members TO authenticated;

DROP POLICY IF EXISTS "select_own_team" ON public.team_members;
CREATE POLICY "select_own_team"
ON public.team_members FOR SELECT
TO authenticated
USING (auth.uid() = owner_id OR auth.uid() = member_user_id);

DROP POLICY IF EXISTS "insert_own_team" ON public.team_members;
CREATE POLICY "insert_own_team"
ON public.team_members FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "update_own_team" ON public.team_members;
CREATE POLICY "update_own_team"
ON public.team_members FOR UPDATE
TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "delete_own_team" ON public.team_members;
CREATE POLICY "delete_own_team"
ON public.team_members FOR DELETE
TO authenticated
USING (auth.uid() = owner_id);

-- ---------- team_invites ----------
CREATE TABLE IF NOT EXISTS public.team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('host','cleaner')),
  token text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','used','expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);

ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_invites TO authenticated;

DROP POLICY IF EXISTS "select_own_invites" ON public.team_invites;
CREATE POLICY "select_own_invites"
ON public.team_invites FOR SELECT
TO authenticated
USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "insert_own_invites" ON public.team_invites;
CREATE POLICY "insert_own_invites"
ON public.team_invites FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "update_own_invites" ON public.team_invites;
CREATE POLICY "update_own_invites"
ON public.team_invites FOR UPDATE
TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "delete_own_invites" ON public.team_invites;
CREATE POLICY "delete_own_invites"
ON public.team_invites FOR DELETE
TO authenticated
USING (auth.uid() = owner_id);

-- ---------- cleaner_apartments ----------
CREATE TABLE IF NOT EXISTS public.cleaner_apartments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cleaner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  apartment_id uuid NOT NULL REFERENCES public.apartments(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cleaner_user_id, apartment_id, owner_id)
);

ALTER TABLE public.cleaner_apartments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cleaner_apartments TO authenticated;

DROP POLICY IF EXISTS "select_cleaner_apartments" ON public.cleaner_apartments;
CREATE POLICY "select_cleaner_apartments"
ON public.cleaner_apartments FOR SELECT
TO authenticated
USING (auth.uid() = owner_id OR auth.uid() = cleaner_user_id);

DROP POLICY IF EXISTS "insert_cleaner_apartments" ON public.cleaner_apartments;
CREATE POLICY "insert_cleaner_apartments"
ON public.cleaner_apartments FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "update_cleaner_apartments" ON public.cleaner_apartments;
CREATE POLICY "update_cleaner_apartments"
ON public.cleaner_apartments FOR UPDATE
TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "delete_cleaner_apartments" ON public.cleaner_apartments;
CREATE POLICY "delete_cleaner_apartments"
ON public.cleaner_apartments FOR DELETE
TO authenticated
USING (auth.uid() = owner_id OR auth.uid() = cleaner_user_id);

-- ---------- cleaning_logs ----------
CREATE TABLE IF NOT EXISTS public.cleaning_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  apartment_id uuid NOT NULL REFERENCES public.apartments(id) ON DELETE CASCADE,
  cleaner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  cleaned_at timestamptz NOT NULL DEFAULT now(),
  visit_count integer NOT NULL DEFAULT 1,
  visit_from_date date,
  visit_to_date date
);

CREATE INDEX IF NOT EXISTS idx_cleaning_logs_owner ON public.cleaning_logs (owner_id, cleaned_at);

ALTER TABLE public.cleaning_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cleaning_logs TO authenticated;

DROP POLICY IF EXISTS "select_cleaning_logs" ON public.cleaning_logs;
CREATE POLICY "select_cleaning_logs"
ON public.cleaning_logs FOR SELECT
TO authenticated
USING (auth.uid() = owner_id OR auth.uid() = cleaner_user_id);

DROP POLICY IF EXISTS "insert_cleaning_logs" ON public.cleaning_logs;
CREATE POLICY "insert_cleaning_logs"
ON public.cleaning_logs FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = owner_id OR auth.uid() = cleaner_user_id);

DROP POLICY IF EXISTS "update_cleaning_logs" ON public.cleaning_logs;
CREATE POLICY "update_cleaning_logs"
ON public.cleaning_logs FOR UPDATE
TO authenticated
USING (auth.uid() = owner_id OR auth.uid() = cleaner_user_id)
WITH CHECK (auth.uid() = owner_id OR auth.uid() = cleaner_user_id);

DROP POLICY IF EXISTS "delete_cleaning_logs" ON public.cleaning_logs;
CREATE POLICY "delete_cleaning_logs"
ON public.cleaning_logs FOR DELETE
TO authenticated
USING (auth.uid() = owner_id OR auth.uid() = cleaner_user_id);

-- ---------- technicians ----------
CREATE TABLE IF NOT EXISTS public.technicians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.locations(id) ON DELETE SET NULL,
  name text NOT NULL,
  phone text NOT NULL,
  notes text,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.technicians ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.technicians TO authenticated;

DROP POLICY IF EXISTS "select_own_technicians" ON public.technicians;
CREATE POLICY "select_own_technicians"
ON public.technicians FOR SELECT
TO authenticated
USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "insert_own_technicians" ON public.technicians;
CREATE POLICY "insert_own_technicians"
ON public.technicians FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "update_own_technicians" ON public.technicians;
CREATE POLICY "update_own_technicians"
ON public.technicians FOR UPDATE
TO authenticated
USING (auth.uid() = owner_id)
WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "delete_own_technicians" ON public.technicians;
CREATE POLICY "delete_own_technicians"
ON public.technicians FOR DELETE
TO authenticated
USING (auth.uid() = owner_id);

-- ---------- helper: caller's team role + owner ----------
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tm.role
  FROM public.team_members tm
  WHERE tm.member_user_id = auth.uid()
  ORDER BY (tm.role = 'owner') DESC NULLS LAST
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_my_owner_id()
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tm.owner_id
  FROM public.team_members tm
  WHERE tm.member_user_id = auth.uid()
  ORDER BY (tm.role = 'owner') DESC NULLS LAST
  LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_my_owner_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_owner_id() TO authenticated;

-- ---------- my_access_state ----------
CREATE OR REPLACE FUNCTION public.my_access_state()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT jsonb_build_object(
    'state',
    CASE
      WHEN p.account_status = 'blocked' THEN 'blocked'
      WHEN p.account_status = 'suspended' THEN 'suspended'
      WHEN p.account_status = 'expired' THEN 'expired'
      WHEN p.account_status = 'pending' THEN 'pending'
      WHEN p.subscription_ends_at IS NOT NULL AND p.subscription_ends_at < now() THEN 'expired'
      ELSE 'active'
    END,
    'subscription_ends_at', p.subscription_ends_at,
    'blocked_reason', p.blocked_reason,
    'role', p.role
  )
  FROM public.profiles p
  WHERE p.id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.my_access_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_access_state() TO authenticated;

-- ---------- consume_invite ----------
CREATE OR REPLACE FUNCTION public.consume_invite(
  p_token text,
  p_user_id uuid,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv public.team_invites%ROWTYPE;
BEGIN
  SELECT * INTO inv
  FROM public.team_invites
  WHERE token = p_token
    AND lower(email) = lower(p_email)
    AND status = 'pending'
    AND expires_at > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'دعوة غير صالحة أو منتهية');
  END IF;

  UPDATE public.team_invites
  SET status = 'used', used_at = now()
  WHERE id = inv.id;

  UPDATE public.team_members
  SET member_user_id = p_user_id
  WHERE owner_id = inv.owner_id
    AND lower(email) = lower(p_email)
    AND member_user_id IS NULL;

  RETURN jsonb_build_object('success', true, 'message', 'تم الانضمام للفريق');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_invite(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_invite(text, uuid, text) TO authenticated;

-- ---------- mark_apartment_clean ----------
CREATE OR REPLACE FUNCTION public.mark_apartment_clean(
  p_apartment_id uuid,
  p_visit_count integer,
  p_visit_from_date date,
  p_visit_to_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  apt_owner uuid;
BEGIN
  SELECT owner_id INTO apt_owner
  FROM public.apartments
  WHERE id = p_apartment_id;

  IF apt_owner IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'الشقة غير موجودة');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.cleaner_apartments
    WHERE cleaner_user_id = auth.uid()
      AND apartment_id = p_apartment_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'غير مسموح');
  END IF;

  INSERT INTO public.cleaning_logs
    (apartment_id, cleaner_user_id, owner_id, visit_count, visit_from_date, visit_to_date)
  VALUES
    (p_apartment_id, auth.uid(), apt_owner,
     coalesce(p_visit_count, 1), p_visit_from_date, p_visit_to_date);

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mark_apartment_clean(uuid, integer, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_apartment_clean(uuid, integer, date, date) TO authenticated;

-- ---------- cleaner_apartments_view ----------
CREATE OR REPLACE VIEW public.cleaner_apartments_view
WITH (security_invoker = true) AS
SELECT
  a.id AS apartment_id,
  a.name AS apartment_name,
  a.apt_number,
  l.name AS location_name,
  a.status,
  (
    SELECT b.check_out
    FROM public.bookings b
    WHERE b.apartment_id = a.id
      AND b.archived = false
      AND b.check_out >= current_date
    ORDER BY b.check_out
    LIMIT 1
  ) AS next_check_out
FROM public.apartments a
JOIN public.cleaner_apartments ca ON ca.apartment_id = a.id
  AND ca.cleaner_user_id = auth.uid()
LEFT JOIN public.locations l ON l.id = a.location_id;

GRANT SELECT ON public.cleaner_apartments_view TO authenticated;