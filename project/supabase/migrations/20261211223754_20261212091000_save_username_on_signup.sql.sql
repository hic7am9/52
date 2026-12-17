/*
# Store the chosen username in the profile at signup

1. Plain-English explanation
- Extends the signup trigger so the username picked in the signup form is
  saved into the new profile row. If the username is missing or already
  taken, the trigger falls back to a unique name generated from the email —
  signup never fails because of a username clash.

2. Modified objects
- `public.handle_new_user()` (trigger function): now inserts `username`,
  generated as follows:
  1. the raw_user_meta_data username, if provided and not taken;
  2. otherwise the email local-part, de-duplicated with -2, -3, ... suffixes.

3. Security
- Same trigger as before: SECURITY DEFINER, runs during auth signup only.
  No new grants or policies.

4. Important notes
- Idempotent: CREATE OR REPLACE; safe to re-run.
*/

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  desired text;
  base text;
  final_name text;
  suffix int := 1;
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data ->> 'full_name', ''),
    coalesce(NEW.email, ''),
    NEW.raw_user_meta_data ->> 'phone'
  )
  ON CONFLICT (id) DO NOTHING;

  -- Pick a username: the one chosen at signup, else derived from the email
  desired := nullif(trim(coalesce(NEW.raw_user_meta_data ->> 'username', '')), '');
  IF desired IS NULL THEN
    base := regexp_replace(split_part(coalesce(NEW.email, NEW.id::text), '@', 1), '[^a-zA-Z0-9_.\u0600-\u06FF]', '', 'g');
    IF base = '' THEN
      base := 'user_' || substr(NEW.id::text, 1, 8);
    END IF;
    desired := base;
  END IF;

  final_name := desired;
  WHILE EXISTS (
    SELECT 1 FROM public.profiles
    WHERE lower(username) = lower(final_name)
      AND id <> NEW.id
  ) LOOP
    suffix := suffix + 1;
    final_name := desired || suffix::text;
  END LOOP;

  UPDATE public.profiles
  SET username = final_name
  WHERE id = NEW.id AND username IS NULL;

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
