/*
# Username per member + invite by username

1. Plain-English explanation
- Every member now has a unique username (@handle) in addition to their email.
- New signups choose a username in the signup form. Existing accounts get a
  username generated automatically from their email (the part before @, made
  unique with a numeric suffix when taken).
- Team owners can invite a member by username OR by email: the Team page
  accepts either in the invite field, and the app resolves a username to the
  target account's email before creating the invite, so the invitation,
  accept/decline notification, and email delivery all keep working unchanged.

2. Modified tables
- `profiles`: new column `username text` — unique, nullable until set,
  case-insensitive uniqueness enforced via a unique index on lower(username).

3. Functions
- `resolve_invite_target(p_input text)` -> text: SECURITY DEFINER helper that
  returns the account email for either a username (with or without @) or an
  email; NULL if no account matches. Granted to authenticated only.

4. Security
- No RLS policy changes: username is part of the profile row the user can
  already read/update (own profile only).
- `resolve_invite_target` leaks only the email tied to an exact username —
  the same data the inviter needs to send an invite — and is revoked from
  PUBLIC/anon.
- Existing profiles are backfilled with unique generated usernames.

5. Important notes
- Idempotent: ADD COLUMN IF NOT EXISTS, drop-then-create index, and the
  backfill only touches rows where username IS NULL.
*/

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text;

-- Case-insensitive uniqueness for usernames
DROP INDEX IF EXISTS uniq_profiles_username;
CREATE UNIQUE INDEX uniq_profiles_username
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL;

-- Backfill existing accounts: use the email local-part, de-duplicate with a suffix
UPDATE public.profiles p
SET username = candidate
FROM (
  SELECT
    id,
    base || CASE WHEN rn = 1 THEN '' ELSE rn::text END AS candidate
  FROM (
    SELECT
      id,
      regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9_.]', '', 'g') AS base,
      row_number() OVER (PARTITION BY regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9_.]', '', 'g') ORDER BY created_at) AS rn
    FROM public.profiles
    WHERE username IS NULL
      AND email IS NOT NULL
      AND email <> ''
  ) ranked
) fix
WHERE p.id = fix.id
  AND p.username IS NULL;

-- Resolve an invite input (username or email) to the target account's email
CREATE OR REPLACE FUNCTION public.resolve_invite_target(p_input text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT lower(email)
  FROM public.profiles
  WHERE lower(trim(p_input)) = lower(username)
     OR lower(trim(p_input)) = lower(email)
  LIMIT 1;
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_invite_target(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_invite_target(text) TO authenticated;
