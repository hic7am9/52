/*
# Group management (rename, members) + voice calls signaling

1. Plain-English explanation
- Groups become fully manageable:
  - The group creator (or the owner account) can RENAME a group.
  - They can also ADD members (hosts, cleaners, other owners they know) and
    REMOVE members from the group.
- Adds voice-only calls between two people:
  - A `chat_calls` table records each call (who called whom, status).
  - WebRTC connection details (the "handshake" needed to connect two browsers
    for a live voice call) are exchanged through a `chat_call_signals` table.
  - Only people who can already chat with each other (same team relationship)
    can call each other.

2. New Tables
- `chat_calls`
  - `id` (uuid, primary key)
  - `caller_id` (uuid, references profiles: the person starting the call)
  - `callee_id` (uuid, references profiles: the person receiving the call)
  - `status` (text: 'ringing' | 'accepted' | 'declined' | 'ended' | 'missed')
  - `created_at`, `answered_at`, `ended_at` (timestamps)
- `chat_call_signals`
  - `id` (uuid, primary key)
  - `call_id` (uuid, references chat_calls, on delete cascade)
  - `sender_id` (uuid, references profiles)
  - `kind` (text: 'offer' | 'answer' | 'ice')
  - `payload` (jsonb: the WebRTC connection data)
  - `created_at` (timestamp)

3. Security
- RLS enabled on both tables.
- Grants to `authenticated` only (the app requires sign-in).
- Policies:
  - A call row is visible to the caller and the callee only.
  - The caller inserts a call; the callee updates its status (accept/decline/
    end); both can mark it ended.
  - Signals are visible to the two call participants only; each participant
    inserts their own signaling messages; participants can delete signals after
    the call to keep the table small.
- Helper `can_i_call(p_other uuid)`: SECURITY DEFINER, verifies the other user
  shares a team relationship (same owner / team member / cleaner link), the
  same rule as direct chats. Used by call policies.
- `my_calls_cleanup()` not added; old signals are deleted client-side.

4. Important notes
- No destructive operations; safe to re-run (IF NOT EXISTS / DROP POLICY first).
- The `name` update on `chat_conversations` was already granted (UPDATE grant
  exists from the chat system migration); the new policy narrows WHO can rename.
*/

-- ============== Calls table ==============
CREATE TABLE IF NOT EXISTS public.chat_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing','accepted','declined','ended','missed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_chat_calls_callee ON public.chat_calls(callee_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_calls_caller ON public.chat_calls(caller_id, created_at);

-- ============== WebRTC signaling table ==============
CREATE TABLE IF NOT EXISTS public.chat_call_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id uuid NOT NULL REFERENCES public.chat_calls(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('offer','answer','ice')),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_call_signals_call ON public.chat_call_signals(call_id, created_at);

ALTER TABLE public.chat_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_call_signals ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_calls TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_call_signals TO authenticated;

-- Helper: can I call this person? Same eligibility as direct chats.
CREATE OR REPLACE FUNCTION public.can_i_call(p_other uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p_other <> auth.uid() AND EXISTS (
    WITH my_owners AS (
      SELECT auth.uid() AS o
      UNION SELECT owner_id FROM public.team_members WHERE member_user_id = auth.uid()
      UNION SELECT owner_id FROM public.cleaner_apartments WHERE cleaner_user_id = auth.uid()
    ),
    other_owners AS (
      SELECT p_other AS o
      UNION SELECT owner_id FROM public.team_members WHERE member_user_id = p_other
      UNION SELECT owner_id FROM public.cleaner_apartments WHERE cleaner_user_id = p_other
    )
    SELECT 1 FROM my_owners mo JOIN other_owners oo ON mo.o = oo.o
  )
$$;

REVOKE EXECUTE ON FUNCTION public.can_i_call(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_i_call(uuid) TO authenticated;

-- ============== Policies: chat_calls ==============
DROP POLICY IF EXISTS "calls_select_participants" ON public.chat_calls;
CREATE POLICY "calls_select_participants" ON public.chat_calls
FOR SELECT TO authenticated
USING (caller_id = auth.uid() OR callee_id = auth.uid());

DROP POLICY IF EXISTS "calls_insert_caller" ON public.chat_calls;
CREATE POLICY "calls_insert_caller" ON public.chat_calls
FOR INSERT TO authenticated
WITH CHECK (
  caller_id = auth.uid()
  AND public.can_i_call(callee_id)
);

DROP POLICY IF EXISTS "calls_update_participants" ON public.chat_calls;
CREATE POLICY "calls_update_participants" ON public.chat_calls
FOR UPDATE TO authenticated
USING (caller_id = auth.uid() OR callee_id = auth.uid())
WITH CHECK (caller_id = auth.uid() OR callee_id = auth.uid());

DROP POLICY IF EXISTS "calls_delete_participants" ON public.chat_calls;
CREATE POLICY "calls_delete_participants" ON public.chat_calls
FOR DELETE TO authenticated
USING (caller_id = auth.uid() OR callee_id = auth.uid());

-- ============== Policies: chat_call_signals ==============
DROP POLICY IF EXISTS "signals_select_participants" ON public.chat_call_signals;
CREATE POLICY "signals_select_participants" ON public.chat_call_signals
FOR SELECT TO authenticated
USING (sender_id <> auth.uid() AND EXISTS (
  SELECT 1 FROM public.chat_calls c
  WHERE c.id = call_id AND (c.caller_id = auth.uid() OR c.callee_id = auth.uid())
));

DROP POLICY IF EXISTS "signals_insert_participants" ON public.chat_call_signals;
CREATE POLICY "signals_insert_participants" ON public.chat_call_signals
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND sender_id <> '00000000-0000-0000-0000-000000000000'::uuid
  AND EXISTS (
    SELECT 1 FROM public.chat_calls c
    WHERE c.id = call_id AND (c.caller_id = auth.uid() OR c.callee_id = auth.uid())
  )
);

DROP POLICY IF EXISTS "signals_delete_participants" ON public.chat_call_signals;
CREATE POLICY "signals_delete_participants" ON public.chat_call_signals
FOR DELETE TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.chat_calls c
  WHERE c.id = call_id AND (c.caller_id = auth.uid() OR c.callee_id = auth.uid())
));

-- ============== Group management helper ==============
-- Can I manage this group (rename / add / remove members)?
CREATE OR REPLACE FUNCTION public.can_manage_group(p_conversation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_conversations c
    WHERE c.id = p_conversation
      AND c.kind = 'group'
      AND (c.owner_id = auth.uid() OR c.created_by = auth.uid())
  )
$$;

REVOKE EXECUTE ON FUNCTION public.can_manage_group(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_group(uuid) TO authenticated;

-- Allow group managers to add other people as members
DROP POLICY IF EXISTS "member_insert_manager_adds" ON public.chat_members;
CREATE POLICY "member_insert_manager_adds" ON public.chat_members
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.chat_conversations c
    WHERE c.id = conversation_id AND c.kind = 'group'
      AND (c.owner_id = auth.uid() OR c.created_by = auth.uid())
  )
);

-- Widen conversation UPDATE to group managers only (rename) while keeping
-- the previous behavior intact for other columns via the same predicate.
DROP POLICY IF EXISTS "conv_update_group_manager" ON public.chat_conversations;
CREATE POLICY "conv_update_group_manager" ON public.chat_conversations
FOR UPDATE TO authenticated
USING (public.can_manage_group(id))
WITH CHECK (public.can_manage_group(id));
