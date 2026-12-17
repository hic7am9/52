/*
# Invite preview + accept invite while signed in

1. Plain-English explanation
Invited team members (hosts/cleaners) previously had two problems:
- Opening an invite link showed no information about the invitation before
  signing up.
- A user who ALREADY had an account had no way to accept an invite link at
  all: consume_invite was only callable right after sign-up. The invite was
  never linked, so the member saw no data.

2. New functions
- `get_invite_preview(p_token text)` -> jsonb: returns { email, role, valid }
  for a pending invite token, so the app can show "You were invited as host"
  on the auth screens. Returns valid=false for unknown/expired/used tokens.
  SECURITY DEFINER so it can read team_invites without exposing the table.
- `accept_my_invite(p_token text)` -> jsonb: lets a signed-in user accept a
  pending invite. Matches by token only (the owner sent the link directly),
  links the caller's auth.uid() to the matching team_members row, marks the
  invite used. SECURITY DEFINER, callable by authenticated only.

3. Security
- Both functions: REVOKE from PUBLIC/anon; EXECUTE granted to authenticated
  only. get_invite_preview leaks only the invite email + role for a valid
  token (the link itself was shared with that person).
- No table, column, or policy changes; RLS unchanged.
*/

CREATE OR REPLACE FUNCTION public.get_invite_preview(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  inv public.team_invites%ROWTYPE;
BEGIN
  IF p_token IS NULL OR length(trim(p_token)) = 0 THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  SELECT * INTO inv
  FROM public.team_invites
  WHERE token = trim(p_token)
    AND status = 'pending'
    AND expires_at > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false);
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'email', lower(inv.email),
    'role', inv.role
  );
END;
$$;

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
    AND expires_at > now()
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

REVOKE EXECUTE ON FUNCTION public.get_invite_preview(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_my_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_my_invite(text) TO authenticated;
