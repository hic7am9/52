/*
# Allow anon to call get_invite_preview

1. Plain-English explanation
The invite link is opened BEFORE sign-in/sign-up (the visitor is not
authenticated yet). get_invite_preview must be callable by anon so the auth
screens can show who was invited and as what role. It returns only
{ email, role, valid } for a still-pending token — no other data. Row-level
security on team_invites is unchanged.

2. Security
- anon gets EXECUTE on get_invite_preview(text) only.
- accept_my_invite stays authenticated-only.
*/

REVOKE EXECUTE ON FUNCTION public.get_invite_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO anon, authenticated;
