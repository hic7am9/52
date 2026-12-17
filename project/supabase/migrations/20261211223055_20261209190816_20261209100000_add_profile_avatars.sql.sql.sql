/*
# Add profile pictures (avatar_url) for all members

1. Plain-English explanation
- Every member (owner, host, cleaner) can now have a personal profile picture.
- The picture is uploaded to a storage bucket `avatars` keyed by the user's id,
  and the profile stores the public URL in a new `avatar_url` column.
- The chat contacts RPC now returns each contact's `avatar_url` so chat lists,
  the floating chat, and the messages page can show real photos instead of
  initials.

2. Modified tables
- `profiles`: new nullable column `avatar_url text` — the URL of the member's
  profile picture. NULL means no picture (UI shows initials).

3. Storage
- New `avatars` bucket (public read so teammates can see each other's photo).
- Write policies: a user can only write inside their own folder
  `avatars/<auth.uid()>/...` — users cannot replace each other's pictures.

4. Functions
- `get_my_chat_contacts()` recreated with an `avatar_url` column (dropped and
  re-created because Postgres cannot change a function's return type in place).

5. Security
- Column added with ADD COLUMN IF NOT EXISTS (no data loss, idempotent).
- Policies use drop-if-exists then create, safe to re-run.
*/

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;

INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read" ON storage.objects
FOR SELECT TO anon, authenticated
USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_owner_upload" ON storage.objects;
CREATE POLICY "avatars_owner_upload" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars_owner_update" ON storage.objects;
CREATE POLICY "avatars_owner_update" ON storage.objects
FOR UPDATE TO authenticated
USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars_owner_delete" ON storage.objects;
CREATE POLICY "avatars_owner_delete" ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP FUNCTION IF EXISTS public.get_my_chat_contacts();

CREATE FUNCTION public.get_my_chat_contacts()
RETURNS TABLE (user_id uuid, full_name text, email text, role text, owner_id uuid, is_owner boolean, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH my_owners AS (
    SELECT auth.uid() AS o
    UNION SELECT owner_id FROM public.team_members WHERE member_user_id = auth.uid()
    UNION SELECT owner_id FROM public.cleaner_apartments WHERE cleaner_user_id = auth.uid()
  ),
  team_rows AS (
    SELECT tm.owner_id, tm.member_user_id, tm.role
    FROM public.team_members tm
    WHERE tm.owner_id IN (SELECT o FROM my_owners) AND tm.member_user_id IS NOT NULL
    UNION
    SELECT ca.owner_id, ca.cleaner_user_id, 'cleaner'::text
    FROM public.cleaner_apartments ca
    WHERE ca.owner_id IN (SELECT o FROM my_owners)
  )
  SELECT p.id, p.full_name, p.email, tr.role, tr.owner_id, false, p.avatar_url
  FROM team_rows tr
  JOIN public.profiles p ON p.id = tr.member_user_id
  WHERE p.id <> auth.uid()
  UNION
  SELECT p.id, p.full_name, p.email, 'owner'::text, p.id, true, p.avatar_url
  FROM my_owners mo
  JOIN public.profiles p ON p.id = mo.o
  WHERE p.id <> auth.uid()
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_chat_contacts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_chat_contacts() TO authenticated;
