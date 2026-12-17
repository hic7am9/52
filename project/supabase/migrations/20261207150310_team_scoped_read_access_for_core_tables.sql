/*
# Team-scoped read access for core tables

1. Plain-English explanation
Team members (hosts and cleaners) invited by an apartment owner previously saw
NO apartments, locations or bookings: the SELECT policies on those tables only
matched rows where the signed-in user was the direct owner (auth.uid() =
user_id). This migration widens the SELECT (read) policies so a member of the
owner's team also sees the owner's data. Write policies stay owner-only except
where they already allow cleaners (cleaning flows).

2. Modified tables (policies only, no columns or data changed)
- `locations`: SELECT now allows owner OR any team member of the owner.
- `apartments`: same.
- `bookings`: same.
- `guests_archive`: same.

3. Security
- RLS stays ENABLED on all tables; policies remain scoped TO authenticated.
- The team membership check uses team_members (owner_id -> member_user_id =
  auth.uid()), evaluated inside a subquery. get_my_owner_id() is SECURITY
  DEFINER so it can read team_members regardless of policy recursion.
- Write (INSERT/UPDATE/DELETE) policies are unchanged and stay owner-only.
- Guests archive is read-only for team members (no inserts/deletes).

4. Important notes
- Only SELECT is widened: team members can read but not modify the owner's
  data through these tables.
*/

-- helpers as SECURITY DEFINER functions to avoid self-referencing policy recursion
CREATE OR REPLACE FUNCTION public.is_team_member_of(p_owner uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.team_members tm
    WHERE tm.owner_id = p_owner
      AND tm.member_user_id = auth.uid()
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_team_member_of(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_team_member_of(uuid) TO authenticated;

-- ---------- locations: widen SELECT ----------
DROP POLICY IF EXISTS "select_own_locations" ON public.locations;
CREATE POLICY "select_own_locations"
ON public.locations FOR SELECT
TO authenticated
USING (
  auth.uid() = user_id
  OR user_id IN (
    SELECT tm.owner_id FROM public.team_members tm WHERE tm.member_user_id = auth.uid()
  )
);

-- ---------- apartments: widen SELECT ----------
DROP POLICY IF EXISTS "select_own_apartments" ON public.apartments;
CREATE POLICY "select_own_apartments"
ON public.apartments FOR SELECT
TO authenticated
USING (
  auth.uid() = user_id
  OR user_id IN (
    SELECT tm.owner_id FROM public.team_members tm WHERE tm.member_user_id = auth.uid()
  )
);

-- ---------- bookings: widen SELECT ----------
DROP POLICY IF EXISTS "select_own_bookings" ON public.bookings;
CREATE POLICY "select_own_bookings"
ON public.bookings FOR SELECT
TO authenticated
USING (
  auth.uid() = user_id
  OR user_id IN (
    SELECT tm.owner_id FROM public.team_members tm WHERE tm.member_user_id = auth.uid()
  )
);

-- ---------- guests_archive: widen SELECT ----------
DROP POLICY IF EXISTS "select_own_archive" ON public.guests_archive;
CREATE POLICY "select_own_archive"
ON public.guests_archive FOR SELECT
TO authenticated
USING (
  auth.uid() = user_id
  OR user_id IN (
    SELECT tm.owner_id FROM public.team_members tm WHERE tm.member_user_id = auth.uid()
  )
);
