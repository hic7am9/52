/*
# Set a 7-day default for team invite expiry

1. Summary
- `team_invites.expires_at` is NOT NULL but had no default, so any insert
  from the app that omits it (the invite-member and invite-link forms)
  failed with "null value in column expires_at ... violates not-null
  constraint" and the invite was never created.
- This migration gives the column a server default of 7 days ahead
  (the UI already promises links "valid for 7 days") and backfills any
  existing pending rows that somehow have no expiry.

2. Modified tables
- `team_invites`: ALTER COLUMN expires_at SET DEFAULT now() + interval '7 days'.

3. Security
- No policy or grant changes.

4. Important notes
- Idempotent: re-running is safe (plain ALTER SET DEFAULT).
*/

ALTER TABLE public.team_invites
  ALTER COLUMN expires_at SET DEFAULT now() + interval '7 days';

UPDATE public.team_invites
SET expires_at = now() + interval '7 days'
WHERE expires_at IS NULL;
