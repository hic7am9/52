/*
# In-app invite notifications with accept / decline (Airbnb-style)

1. Plain-English explanation
Today, inviting a host or cleaner only sends an email link. If the invited
person already has an account, no email is delivered (the platform refuses
to invite existing users) and they never learn about the invitation. This
migration adds an in-app notification: the invited person sees an invite
bell in the app with the inviter's email and the requested role, and can
ACCEPT or DECLINE it directly. The email link flow keeps working for
people who do not have an account yet.

2. New Tables
- `team_invite_notifications`
  - `id` (uuid, primary key)
  - `invite_id` (uuid, references team_invites, cascade delete)
  - `token` (text, the invite token this notification is about)
  - `recipient_user_id` (uuid, references profiles — who sees the notification)
  - `owner_id` (uuid, references profiles — who sent the invitation)
  - `email` (text, invited email, duplicated for display)
  - `role` (text, host or cleaner)
  - `status` (text: pending / accepted / declined, default pending)
  - `created_at` (timestamp)

3. New Functions
- `find_user_id_by_email(p_email text)` -> uuid: resolves an invited email to
  an existing account id (null if none). SECURITY DEFINER so the owner can
  look the recipient up without read access to all profiles.
- `get_my_invite_notifications()` -> jsonb: pending invitations for the
  signed-in user, with the inviter's email.
- `respond_to_invite(p_notification_id uuid, p_accept boolean)` -> jsonb:
  accept (links the user to the team_members row, marks the invite used) or
  decline (marks the notification declined). SECURITY DEFINER, authenticated
  only, ownership checked inside.

4. Security
- RLS enabled on the new table. SELECT: recipient or inviter. INSERT: only
  the inviter (owner_id = auth.uid()). DELETE: only the inviter.
- All three functions revoked from PUBLIC/anon, granted to authenticated.
- Grants: SELECT/INSERT/DELETE on the table to authenticated only.
*/

CREATE TABLE IF NOT EXISTS public.team_invite_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id uuid NOT NULL REFERENCES public.team_invites(id) ON DELETE CASCADE,
  token text NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('host','cleaner')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.team_invite_notifications ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON public.team_invite_notifications TO authenticated;

DROP POLICY IF EXISTS "select_invite_notifications" ON public.team_invite_notifications;
CREATE POLICY "select_invite_notifications"
ON public.team_invite_notifications FOR SELECT
TO authenticated
USING (auth.uid() = recipient_user_id OR auth.uid() = owner_id);

DROP POLICY IF EXISTS "insert_invite_notifications" ON public.team_invite_notifications;
CREATE POLICY "insert_invite_notifications"
ON public.team_invite_notifications FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = owner_id AND recipient_user_id <> auth.uid());

DROP POLICY IF EXISTS "delete_invite_notifications" ON public.team_invite_notifications;
CREATE POLICY "delete_invite_notifications"
ON public.team_invite_notifications FOR DELETE
TO authenticated
USING (auth.uid() = owner_id);

CREATE OR REPLACE FUNCTION public.find_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT id FROM public.profiles WHERE lower(email) = lower(trim(p_email)) LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_my_invite_notifications()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', n.id,
        'owner_id', n.owner_id,
        'owner_email', op.email,
        'email', n.email,
        'role', n.role,
        'token', n.token,
        'status', n.status,
        'created_at', n.created_at
      ) ORDER BY n.created_at DESC
    ),
    '[]'::jsonb
  )
  FROM public.team_invite_notifications n
  JOIN public.profiles op ON op.id = n.owner_id
  WHERE n.recipient_user_id = auth.uid()
    AND n.status = 'pending';
$$;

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
      AND expires_at > now()
    LIMIT 1;

    IF NOT FOUND THEN
      UPDATE public.team_invite_notifications SET status = 'declined' WHERE id = n.id;
      RETURN jsonb_build_object('success', false, 'message', 'انتهت صلاحية الدعوة');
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
    RETURN jsonb_build_object('success', true, 'message', 'تم قبول الدعوة والانضمام للفريق');
  ELSE
    UPDATE public.team_invite_notifications SET status = 'declined' WHERE id = n.id;
    RETURN jsonb_build_object('success', true, 'message', 'تم رفض الدعوة');
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.find_user_id_by_email(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_my_invite_notifications() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.respond_to_invite(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_user_id_by_email(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_invite_notifications() TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_invite(uuid, boolean) TO authenticated;
