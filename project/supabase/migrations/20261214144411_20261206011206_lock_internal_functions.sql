/*
# Lock down trigger/helper functions (security advisor cleanup)

1. Plain-English explanation
The auth trigger functions and the small helpers are internal-only; they
should not be callable through the public API. This revokes their EXECUTE
right from anon/authenticated/PUBLIC. Trigger functions still run normally
because triggers execute with the function owner's rights, not via EXECUTE.

2. Functions restricted
- handle_new_user(), handle_user_signin(): auth triggers only.
- touch_updated_at(): column touch trigger; also pins its search_path.

3. Security
- No client-facing behavior changes; closes advisory warnings.
*/

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_user_signin() FROM PUBLIC, anon, authenticated;

ALTER FUNCTION public.touch_updated_at() SECURITY INVOKER
SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon, authenticated;