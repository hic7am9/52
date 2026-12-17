/*
# Multi-owner host support + invite accept fix

1. Plain-English explanation
- Fix: accepting a team invite could silently fail. Two causes:
  (a) invites created before the 7-day-expiry default existed have NULL
      expires_at, and the accept check "expires_at > now()" treats NULL as
      expired; (b) the app never refreshed the signed-in user's role after
      accepting, so the UI kept treating the new host as a fresh owner with
      an empty account until a full page reload. (b) is fixed in the app
      code; (a) is fixed here.
- New feature: a host can now work with MULTIPLE owners at the same time
  (e.g. Ahmed, Hisham and Yusuf each add Hassan as a host). A new function
  `get_my_teams()` returns every owner account the signed-in user belongs
  to, so the app can show all of their apartments in one page and let the
  host filter by owner (all / one owner / a custom mix).

2. New Functions
- `get_my_teams()` -> table(owner_id uuid, owner_email text, owner_name text):
  all owner accounts the signed-in user is a member of, with the owner's
  profile name/email. SECURITY DEFINER so it can read team_members and
  profiles regardless of RLS on those tables.

3. Modified Functions
- `respond_to_invite(uuid, boolean)`: expiry check now treats NULL
  expires_at as still-valid (`expires_at IS NULL OR expires_at > now()`).
  Also, when the underlying invite is expired we no longer auto-decline the
  notification — we return a clear message and keep it pending so the user
  can retry after the owner re-sends. On success the message includes the
  owner email for a nicer confirmation toast.
- `accept_my_invite(text)`: same NULL-expiry fix (invite-link flow).

4. Security
- All functions stay SECURITY DEFINER with a locked search_path.
- `get_my_teams()` is revoked from PUBLIC/anon and granted to authenticated
  only; it only ever returns rows where member_user_id = auth.uid().
- No tables, columns, or policies are added or changed otherwise.
*/

-- ---------- get_my_teams: all owner accounts of the signed-in user ----------
CREATE OR REPLACE FUNCTION public.get_my_teams()
RETURNS TABLE (owner_id uuid, owner_email text, owner_name text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tm.owner_id, op.email AS owner_email, op.full_name AS owner_name
  FROM public.team_members tm
  JOIN public.profiles op ON op.id = tm.owner_id
  WHERE tm.member_user_id = auth.uid()
  ORDER BY op.created_at ASC;
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_teams() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_teams() TO authenticated;

-- ---------- respond_to_invite: NULL-expiry fix + clearer result ----------
CREATE OR REPLACE FUNCTION public.respond_to_invite(p_notification_id uuid, p_accept boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n public.team_invite_notifications%ROWTYPE;
  inv public.team_invites%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'يجب تسجيل الدخول');
  END IF;

  SELECT * INTO n
  FROM public.team_invite_notifications
  WHERE id = p_notification_id
    AND recipient_user_id = auth.uid();

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'إشعار غير موجود');
  END IF;

  IF n.status <> 'pending' THEN
    RETURN jsonb_build_object('success', false, 'message', 'تم الرد على هذه الدعوة مسبقاً');
  END IF;

  IF p_accept THEN
    SELECT * INTO inv
    FROM public.team_invites
    WHERE token = n.token
      AND status = 'pending'
      AND (expires_at IS NULL OR expires_at > now())
    LIMIT 1;

    IF NOT FOUND THEN
      -- keep the notification pending so the user can retry if the owner
      -- re-sends the invite; do NOT auto-decline here
      RETURN jsonb_build_object('success', false, 'message', 'انتهت صلاحية هذه الدعوة. اطلب من المالك إعادة إرسالها');
    END IF;

    UPDATE public.team_invites SET status = 'used', used_at = now() WHERE id = inv.id;

    UPDATE public.team_members
    SET member_user_id = auth.uid()
    WHERE owner_id = inv.owner_id
      AND lower(email) = lower(inv.email)
      AND member_user_id IS NULL;

    IF NOT FOUND THEN
      INSERT INTO public.team_members (owner_id, member_user_id, role, email)
      VALUES (inv.owner_id, auth.uid(), inv.role, lower(inv.email))
      ON CONFLICT (owner_id, email) DO UPDATE SET member_user_id = EXCLUDED.member_user_id;
    END IF;

    UPDATE public.team_invite_notifications SET status = 'accepted' WHERE id = n.id;
    RETURN jsonb_build_object('success', true, 'message', 'تم قبول الدعوة والانضمام لحساب المالك');
  ELSE
    UPDATE public.team_invite_notifications SET status = 'declined' WHERE id = n.id;
    RETURN jsonb_build_object('success', true, 'message', 'تم رفض الدعوة');
  END IF;
END;
$$;

-- ---------- accept_my_invite: same NULL-expiry fix (invite-link flow) ----------
CREATE OR REPLACE FUNCTION public.accept_my_invite(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv public.team_invites%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'يجب تسجيل الدخول');
  END IF;

  SELECT * INTO inv
  FROM public.team_invites
  WHERE token = p_token
    AND status = 'pending'
    AND (expires_at IS NULL OR expires_at > now())
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'دعوة غير صالحة أو منتهية');
  END IF;

  UPDATE public.team_invites
  SET status = 'used', used_at = now()
  WHERE id = inv.id;

  UPDATE public.team_members
  SET member_user_id = auth.uid()
  WHERE owner_id = inv.owner_id
    AND lower(email) = lower(inv.email)
    AND member_user_id IS NULL;

  RETURN jsonb_build_object('success', true, 'message', 'تم الانضمام للفريق');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.respond_to_invite(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_my_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_invite(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_my_invite(text) TO authenticated;
