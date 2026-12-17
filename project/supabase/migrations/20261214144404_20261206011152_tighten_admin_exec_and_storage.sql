/*
# Tighten admin function execute rights + create user-files storage bucket

1. Plain-English explanation
Ensures subscription-admin functions can only be called by signed-in users
(removes anonymous access), and creates the private file storage used for
booking attachments with owner-only access rules.

2. Changes
- REVOKE EXECUTE from anon/PUBLIC on all admin_* / get_admin_* functions.
  They remain SECURITY DEFINER and internally check that the caller is a
  platform admin.
- Create storage bucket `user-files` (private) if missing.
- Storage policies: authenticated users read/write/delete only inside their
  own folder prefix `{user_id}/...`.

3. Security
- No data is exposed: bucket stays private; policies enforce the owner
  prefix, so users cannot read other users' attachments.
*/

REVOKE EXECUTE ON FUNCTION public.admin_subscription_stats() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_activation_codes() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_users_subscription() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_subscription_audit() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_revoke_code(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_user_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_extend_subscription(uuid, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_reactivate_user(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_admin_dashboard_stats() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_admin_user_stats() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_admin_user_teams() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_subscription_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_activation_codes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_users_subscription() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_subscription_audit() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_extend_subscription(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reactivate_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_user_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_user_teams() TO authenticated;

INSERT INTO storage.buckets (id, name, public)
VALUES ('user-files', 'user-files', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "own folder read" ON storage.objects;
CREATE POLICY "own folder read"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'user-files'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "own folder insert" ON storage.objects;
CREATE POLICY "own folder insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'user-files'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "own folder delete" ON storage.objects;
CREATE POLICY "own folder delete"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'user-files'
  AND (storage.foldername(name))[1] = auth.uid()::text
);