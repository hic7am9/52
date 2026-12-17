/*
# Activation codes, admin tables, and subscription/admin RPC functions

1. Plain-English explanation
Creates the subscription/activation-code system and the admin functions the
control panel calls. Owners buy activation codes to extend their
subscription; platform admins manage users and codes.

2. New tables
- `activation_codes`: codes with prefix, duration, status
  ('unused'|'used'|'revoked'|'expired'), used_by_email, expiry, note.
- `subscription_audit`: audit log of admin/activation actions
  (action, target_email, details jsonb, created_by_email).

3. New functions (all SECURITY DEFINER, EXECUTE granted to authenticated)
- `activate_account(p_code text)` -> {success, message}: apply an unused
  code to the caller's profile; extends subscription_ends_at.
- admin functions gated on caller's profiles.role = 'admin':
  admin_subscription_stats, admin_list_activation_codes,
  admin_list_users_subscription, admin_subscription_audit,
  generate_activation_codes(p_count, p_duration_days, p_valid_days, p_note),
  admin_revoke_code(p_code_id), admin_set_user_status(p_user_id, p_status,
  p_reason), admin_extend_subscription(p_user_id, p_days),
  admin_reactivate_user(p_user_id), get_admin_dashboard_stats,
  get_admin_user_stats, get_admin_user_teams.
- `is_platform_admin()` helper used for the admin gate.

4. Security
- RLS enabled on both new tables; no direct client access (only via RPCs).
- Non-admin callers get 'غير مصرح' error from admin functions.

5. Important notes
- Idempotent: IF NOT EXISTS / drop-then-create.
- Codes are random 16-hex-char grouped XXXX-XXXX-XXXX-XXXX, stored in full.
*/

-- ---------- tables ----------
CREATE TABLE IF NOT EXISTS public.activation_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  code_prefix text NOT NULL,
  duration_days integer NOT NULL,
  status text NOT NULL DEFAULT 'unused' CHECK (status IN ('unused','used','revoked','expired')),
  used_by_email text,
  used_by_user_id uuid,
  used_at timestamptz,
  expires_at timestamptz,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscription_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL,
  target_email text,
  details jsonb,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.activation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_audit ENABLE ROW LEVEL SECURITY;

-- No direct table grants: access only through SECURITY DEFINER RPCs.

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

-- ---------- activate_account ----------
CREATE OR REPLACE FUNCTION public.activate_account(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.activation_codes%ROWTYPE;
  me public.profiles%ROWTYPE;
  new_end timestamptz;
BEGIN
  SELECT * INTO me FROM public.profiles WHERE id = auth.uid();
  IF me.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'غير مسجل الدخول');
  END IF;

  SELECT * INTO c
  FROM public.activation_codes
  WHERE replace(upper(code), ' ', '') = replace(upper(trim(p_code)), ' ', '')
  LIMIT 1;

  IF c.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'كود غير صالح');
  END IF;
  IF c.status = 'used' THEN
    RETURN jsonb_build_object('success', false, 'message', 'تم استخدام هذا الكود مسبقاً');
  END IF;
  IF c.status = 'revoked' THEN
    RETURN jsonb_build_object('success', false, 'message', 'تم إلغاء هذا الكود');
  END IF;
  IF c.expires_at IS NOT NULL AND c.expires_at < now() THEN
    UPDATE public.activation_codes SET status = 'expired' WHERE id = c.id;
    RETURN jsonb_build_object('success', false, 'message', 'انتهت صلاحية هذا الكود');
  END IF;

  new_end := greatest(
    coalesce(me.subscription_ends_at, now()), now()
  ) + make_interval(days => c.duration_days);

  UPDATE public.profiles
  SET subscription_ends_at = new_end,
      account_status = 'active',
      blocked_reason = NULL
  WHERE id = me.id;

  UPDATE public.activation_codes
  SET status = 'used',
      used_by_email = me.email,
      used_by_user_id = me.id,
      used_at = now()
  WHERE id = c.id;

  INSERT INTO public.subscription_audit (action, target_email, details, created_by_email)
  VALUES ('account_activated', me.email,
          jsonb_build_object('code_prefix', c.code_prefix, 'duration_days', c.duration_days),
          me.email);

  RETURN jsonb_build_object('success', true, 'message', 'تم تفعيل الحساب بنجاح');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.activate_account(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_account(text) TO authenticated;

-- ---------- generate_activation_codes ----------
CREATE OR REPLACE FUNCTION public.generate_activation_codes(
  p_count integer,
  p_duration_days integer,
  p_valid_days integer,
  p_note text
)
RETURNS setof public.activation_codes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  i integer;
  new_id uuid;
  created record;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'غير مصرح';
  END IF;

  FOR i IN 1..greatest(p_count, 1) LOOP
    INSERT INTO public.activation_codes
      (code, code_prefix, duration_days, expires_at, note, created_by)
    VALUES (
      concat(
        substr(md5(random()::text || clock_timestamp()::text || i), 1, 4), '-',
        substr(md5(random()::text || clock_timestamp()::text || i), 5, 4), '-',
        substr(md5(random()::text || clock_timestamp()::text || i), 9, 4), '-',
        substr(md5(random()::text || clock_timestamp()::text || i), 13, 4)
      ),
      substr(md5(random()::text || clock_timestamp()::text || i), 1, 4),
      p_duration_days,
      CASE WHEN p_valid_days IS NOT NULL THEN now() + make_interval(days => p_valid_days) END,
      p_note,
      auth.uid()
    )
    RETURNING id INTO new_id;

    SELECT * INTO created FROM public.activation_codes WHERE id = new_id;
    RETURN NEXT created;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.generate_activation_codes(integer, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_activation_codes(integer, integer, integer, text) TO authenticated;

-- ---------- admin listing functions ----------
CREATE OR REPLACE FUNCTION public.admin_subscription_stats()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT CASE WHEN NOT public.is_platform_admin() THEN NULL
  ELSE jsonb_build_object(
    'total_users', (SELECT count(*) FROM public.profiles),
    'active_users', (SELECT count(*) FROM public.profiles WHERE account_status = 'active'),
    'pending_users', (SELECT count(*) FROM public.profiles WHERE account_status = 'pending'),
    'blocked_users', (SELECT count(*) FROM public.profiles WHERE account_status = 'blocked'),
    'expired_users', (SELECT count(*) FROM public.profiles
                      WHERE account_status = 'expired'
                         OR (subscription_ends_at IS NOT NULL AND subscription_ends_at < now())),
    'expiring_7d', (SELECT count(*) FROM public.profiles
                    WHERE subscription_ends_at BETWEEN now() AND now() + interval '7 days'),
    'codes_used', (SELECT count(*) FROM public.activation_codes WHERE status = 'used'),
    'codes_unused', (SELECT count(*) FROM public.activation_codes WHERE status = 'unused'),
    'codes_revoked', (SELECT count(*) FROM public.activation_codes WHERE status = 'revoked'),
    'codes_expired', (SELECT count(*) FROM public.activation_codes WHERE status = 'expired')
  ) END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_activation_codes()
RETURNS table (
  id uuid,
  code_prefix text,
  duration_days integer,
  status text,
  used_by_email text,
  used_at timestamptz,
  expires_at timestamptz,
  note text,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT * FROM (SELECT id, code_prefix, duration_days, status, used_by_email,
    used_at, expires_at, note, created_at
    FROM public.activation_codes ORDER BY created_at DESC) t
  WHERE public.is_platform_admin();
$$;

CREATE OR REPLACE FUNCTION public.admin_list_users_subscription()
RETURNS table (
  user_id uuid,
  email text,
  full_name text,
  account_status text,
  subscription_ends_at timestamptz,
  blocked_reason text,
  access_state text,
  is_team_member boolean,
  owner_email text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT * FROM (
    SELECT p.id AS user_id,
      p.email,
      p.full_name,
      p.account_status,
      p.subscription_ends_at,
      p.blocked_reason,
      CASE
        WHEN p.account_status = 'blocked' THEN 'blocked'
        WHEN p.account_status = 'suspended' THEN 'suspended'
        WHEN p.account_status = 'expired' THEN 'expired'
        WHEN p.account_status = 'pending' THEN 'pending'
        WHEN p.subscription_ends_at IS NOT NULL AND p.subscription_ends_at < now() THEN 'expired'
        ELSE 'active'
      END AS access_state,
      EXISTS (SELECT 1 FROM public.team_members tm WHERE tm.member_user_id = p.id AND tm.role <> 'owner') AS is_team_member,
      (SELECT op.email FROM public.team_members tm JOIN public.profiles op ON op.id = tm.owner_id
       WHERE tm.member_user_id = p.id AND tm.role <> 'owner' LIMIT 1) AS owner_email
    FROM public.profiles p
    ORDER BY p.created_at DESC
  ) t
  WHERE public.is_platform_admin();
$$;

CREATE OR REPLACE FUNCTION public.admin_subscription_audit()
RETURNS table (
  id bigint,
  action text,
  target_email text,
  details jsonb,
  created_by_email text,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT * FROM (SELECT id, action, target_email, details, created_by_email, created_at
    FROM public.subscription_audit ORDER BY created_at DESC LIMIT 200) t
  WHERE public.is_platform_admin();
$$;

-- ---------- admin mutation functions ----------
CREATE OR REPLACE FUNCTION public.admin_revoke_code(p_code_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'غير مصرح'; END IF;
  UPDATE public.activation_codes SET status = 'revoked' WHERE id = p_code_id AND status = 'unused';
  IF NOT FOUND THEN
    RETURN jsonb_build_object('message', 'لا يمكن إلغاء هذا الكود');
  END IF;
  INSERT INTO public.subscription_audit (action, created_by_email)
  VALUES ('code_revoked', (SELECT email FROM public.profiles WHERE id = auth.uid()));
  RETURN jsonb_build_object('message', 'تم إلغاء الكود');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_user_status(
  p_user_id uuid,
  p_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'غير مصرح'; END IF;
  IF p_status NOT IN ('active','suspended','blocked') THEN
    RAISE EXCEPTION 'حالة غير صالحة';
  END IF;
  UPDATE public.profiles
  SET account_status = p_status,
      blocked_reason = CASE WHEN p_status = 'active' THEN NULL ELSE p_reason END
  WHERE id = p_user_id;
  INSERT INTO public.subscription_audit (action, target_email, details, created_by_email)
  VALUES ('status_changed_' || p_status,
          (SELECT email FROM public.profiles WHERE id = p_user_id),
          to_jsonb(p_reason),
          (SELECT email FROM public.profiles WHERE id = auth.uid()));
  RETURN jsonb_build_object('message', 'تم تحديث حالة الحساب');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_extend_subscription(
  p_user_id uuid,
  p_days integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_end timestamptz;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'غير مصرح'; END IF;
  SELECT greatest(coalesce(subscription_ends_at, now()), now()) + make_interval(days => p_days)
    INTO new_end
  FROM public.profiles WHERE id = p_user_id;
  UPDATE public.profiles
  SET subscription_ends_at = new_end, account_status = 'active', blocked_reason = NULL
  WHERE id = p_user_id;
  INSERT INTO public.subscription_audit (action, target_email, details, created_by_email)
  VALUES ('subscription_extended',
          (SELECT email FROM public.profiles WHERE id = p_user_id),
          jsonb_build_object('days', p_days),
          (SELECT email FROM public.profiles WHERE id = auth.uid()));
  RETURN jsonb_build_object('message', 'تم تمديد الاشتراك');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reactivate_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'غير مصرح'; END IF;
  UPDATE public.profiles
  SET account_status = 'active', blocked_reason = NULL
  WHERE id = p_user_id;
  INSERT INTO public.subscription_audit (action, target_email, created_by_email)
  VALUES ('user_reactivated',
          (SELECT email FROM public.profiles WHERE id = p_user_id),
          (SELECT email FROM public.profiles WHERE id = auth.uid()));
  RETURN jsonb_build_object('message', 'تم إعادة تنشيط الحساب');
END;
$$;

-- ---------- admin panel stats ----------
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_stats()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT CASE WHEN NOT public.is_platform_admin() THEN NULL
  ELSE jsonb_build_object(
    'total_users', (SELECT count(*) FROM public.profiles),
    'new_today', (SELECT count(*) FROM public.profiles WHERE created_at >= current_date),
    'new_7d', (SELECT count(*) FROM public.profiles WHERE created_at >= now() - interval '7 days'),
    'new_30d', (SELECT count(*) FROM public.profiles WHERE created_at >= now() - interval '30 days')
  ) END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_user_stats()
RETURNS table (
  id uuid,
  full_name text,
  email text,
  phone text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  apartment_count bigint
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT * FROM (
    SELECT p.id, p.full_name, p.email, p.phone, p.created_at, p.last_sign_in_at,
      (SELECT count(*) FROM public.apartments a WHERE a.user_id = p.id) AS apartment_count
    FROM public.profiles p
    ORDER BY p.created_at DESC
  ) t
  WHERE public.is_platform_admin();
$$;

CREATE OR REPLACE FUNCTION public.get_admin_user_teams()
RETURNS table (
  owner_id uuid,
  owner_name text,
  owner_email text,
  member_email text,
  member_role text,
  member_joined boolean
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT * FROM (
    SELECT tm.owner_id,
      op.full_name AS owner_name,
      op.email AS owner_email,
      tm.email AS member_email,
      tm.role AS member_role,
      tm.member_user_id IS NOT NULL AS member_joined
    FROM public.team_members tm
    JOIN public.profiles op ON op.id = tm.owner_id
    WHERE tm.role <> 'owner'
    ORDER BY tm.created_at DESC
  ) t
  WHERE public.is_platform_admin();
$$;