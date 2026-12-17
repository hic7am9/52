/*
# Deliver pending invite notifications when the invited person's account is created

1. Summary
- Previously, an in-app invite notification was only created at invite time,
  and ONLY if the invited person already had an account. If they signed up
  AFTER the invite was sent, they never saw any notification — the invite
  row existed in `team_invites` but nothing surfaced it in their account.
- This migration closes that gap: the moment a new auth user is created
  (signup), a trigger now checks for PENDING invites addressed to that
  email and creates the matching `team_invite_notifications` rows, so the
  invite bell shows the invitation on first login.

2. Modified objects
- `public.handle_new_user()` (trigger function): extended to, after the
  profile insert, insert `team_invite_notifications` for every
  `team_invites` row where email matches (case-insensitive), status is
  'pending', not expired, and no notification exists yet for that
  (invite, recipient) pair. Deduplicated with a unique index.
- New unique index `uniq_invite_notification_per_recipient` on
  `team_invite_notifications (invite_id, recipient_user_id)` — makes the
  backfill idempotent and prevents duplicate notifications.

3. Security
- No new tables. No policy changes: the trigger runs as SECURITY DEFINER
  (invited recipient <> inviter is enforced at invite time by the existing
  INSERT policy; trigger-created rows are written by the definer during
  signup, same trust boundary as `handle_new_user` creating profiles).
- The backfill only exposes data the invited user is already entitled to
  see via `get_my_invite_notifications()` (their own pending invites).

4. Important notes
- Fully idempotent: safe to re-run; uses IF NOT EXISTS and ON CONFLICT.
- Also backfills invites for existing accounts with no notification yet.
*/

-- Unique constraint to prevent duplicate notifications per invite+recipient
CREATE UNIQUE INDEX IF NOT EXISTS uniq_invite_notification_per_recipient
  ON public.team_invite_notifications (invite_id, recipient_user_id);

-- Re-create the signup trigger function with invite delivery added
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data ->> 'full_name', ''),
    coalesce(NEW.email, ''),
    NEW.raw_user_meta_data ->> 'phone'
  )
  ON CONFLICT (id) DO NOTHING;

  -- Deliver any pending team invites addressed to this email: the invited
  -- person now has an account, so create the in-app notification rows.
  INSERT INTO public.team_invite_notifications
    (invite_id, token, recipient_user_id, owner_id, email, role)
  SELECT
    ti.id,
    ti.token,
    NEW.id,
    ti.owner_id,
    lower(ti.email),
    ti.role
  FROM public.team_invites ti
  WHERE lower(ti.email) = lower(NEW.email)
    AND ti.status = 'pending'
    AND ti.expires_at > now()
  ON CONFLICT (invite_id, recipient_user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Backfill: accounts that already exist but have a pending invite with no
-- notification row yet (e.g. invited before their account was created).
INSERT INTO public.team_invite_notifications
  (invite_id, token, recipient_user_id, owner_id, email, role)
SELECT
  ti.id,
  ti.token,
  p.id,
  ti.owner_id,
  lower(ti.email),
  ti.role
FROM public.team_invites ti
JOIN public.profiles p ON lower(p.email) = lower(ti.email)
WHERE ti.status = 'pending'
  AND ti.expires_at > now()
ON CONFLICT (invite_id, recipient_user_id) DO NOTHING;
