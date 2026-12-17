/*
# Team-scoped write access for core tables

1. Plain-English explanation
Team members (hosts and cleaners) invited by an apartment owner can READ the
owner's data (read access was widened in an earlier migration) but every
attempt to ADD or EDIT apartments, locations, bookings or guest-archive rows
fails with a row-level-security error: the write policies still require
auth.uid() = user_id, i.e. the owner themselves. The owner reported that a
host account used to be able to edit and can no longer do so. This migration
widens the write (INSERT / UPDATE / DELETE) policies so that a member of the
owner's team (any role: host or cleaner) may also write the owner's rows.
Ownership stays intact: members still can only touch rows that belong to an
owner they are a member of, never rows of other owners.

2. Modified tables (policies only, no columns or data changed)
- `locations`: INSERT / UPDATE / DELETE now allow the owner OR any team member.
- `apartments`: same.
- `bookings`: same.
- `guests_archive`: same.

3. Security
- RLS stays ENABLED on all tables; policies remain scoped TO authenticated.
- The membership check uses the existing SECURITY DEFINER helper
  `is_team_member_of(p_owner uuid)` (added by migration
  20261207150310, EXECUTE restricted to authenticated), so policy evaluation
  cannot recurse through team_members policies.
- INSERT policies default `user_id` to `auth.uid()` for the owner's own
  inserts; a member inserting on behalf of an owner passes that owner's id,
  which is accepted only when the member belongs to that owner's team.
- UPDATE policies check the existing row (USING) and the new row
  (WITH CHECK) against the same predicate, so a member cannot re-point a row
  to an owner they do not belong to.
- DELETE policies check the existing row only.
- No anon access is introduced: anon never had and still has no write grants
  on these tables.

4. Important notes
- Cleaners keep their existing cleaning-flow abilities unchanged.
- Any member of a team can now modify any row of that owner (host AND
  cleaner). If cleaner writes should be limited later, split the predicate by
  role from team_members.
- Safe to re-run: every policy is dropped first with IF EXISTS.
*/

-- ---------- locations: widen INSERT / UPDATE / DELETE ----------
DROP POLICY IF EXISTS "insert_own_locations" ON public.locations;
CREATE POLICY "insert_own_locations"
ON public.locations FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "update_own_locations" ON public.locations;
CREATE POLICY "update_own_locations"
ON public.locations FOR UPDATE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
)
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "delete_own_locations" ON public.locations;
CREATE POLICY "delete_own_locations"
ON public.locations FOR DELETE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

-- ---------- apartments: widen INSERT / UPDATE / DELETE ----------
DROP POLICY IF EXISTS "insert_own_apartments" ON public.apartments;
CREATE POLICY "insert_own_apartments"
ON public.apartments FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "update_own_apartments" ON public.apartments;
CREATE POLICY "update_own_apartments"
ON public.apartments FOR UPDATE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
)
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "delete_own_apartments" ON public.apartments;
CREATE POLICY "delete_own_apartments"
ON public.apartments FOR DELETE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

-- ---------- bookings: widen INSERT / UPDATE / DELETE ----------
DROP POLICY IF EXISTS "insert_own_bookings" ON public.bookings;
CREATE POLICY "insert_own_bookings"
ON public.bookings FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "update_own_bookings" ON public.bookings;
CREATE POLICY "update_own_bookings"
ON public.bookings FOR UPDATE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
)
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "delete_own_bookings" ON public.bookings;
CREATE POLICY "delete_own_bookings"
ON public.bookings FOR DELETE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

-- ---------- guests_archive: widen INSERT / UPDATE / DELETE ----------
DROP POLICY IF EXISTS "insert_own_archive" ON public.guests_archive;
CREATE POLICY "insert_own_archive"
ON public.guests_archive FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "update_own_archive" ON public.guests_archive;
CREATE POLICY "update_own_archive"
ON public.guests_archive FOR UPDATE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
)
WITH CHECK (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);

DROP POLICY IF EXISTS "delete_own_archive" ON public.guests_archive;
CREATE POLICY "delete_own_archive"
ON public.guests_archive FOR DELETE
TO authenticated
USING (
  auth.uid() = user_id
  OR public.is_team_member_of(user_id)
);
