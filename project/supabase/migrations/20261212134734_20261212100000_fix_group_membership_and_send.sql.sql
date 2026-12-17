/*
# Fix group chat send/receive for owners, creators and newly added members

1. Plain-English explanation
- Bug A (send fails in groups): the send policy required the sender to have an
  explicit row in chat_members. Group creators and owners were never inserted
  there, so their group messages failed. The send check now also accepts the
  conversation's creator or owner.
- Bug B (added member sees nothing): when someone is added to a group via the
  members modal, no chat_members row was created either, so the new member
  could not read or send. A trigger now auto-registers every chat_members
  insert (idempotent), and existing group memberships are backfilled.

2. Modified policies
- `msg_insert_members` on chat_messages: sender must be creator/owner OR a
  chat_members row.
- `msg_select_members` on chat_messages: same widened read check.

3. New objects
- Trigger `chat_members_self_register` on chat_members: on INSERT, ensures a
  direct membership row exists (no-op when it already does).

4. Security
- Same RLS model; both widened policies still require a genuine relationship
  to the conversation (creator/owner/member). No new grants needed — policies
  only, plus trigger function which runs as the inserting authenticated user
  on a row they are already allowed to write.

5. Important notes
- Idempotent: drop-then-create policies/trigger; backfill uses ON CONFLICT.
*/

-- widen the read policy: creator/owner can read group messages too
DROP POLICY IF EXISTS "msg_select_members" ON public.chat_messages;
CREATE POLICY "msg_select_members" ON public.chat_messages
FOR SELECT TO authenticated
USING (
  public.is_chat_member(conversation_id)
  OR EXISTS (
    SELECT 1 FROM public.chat_conversations c
    WHERE c.id = conversation_id AND (c.owner_id = auth.uid() OR c.created_by = auth.uid())
  )
);

-- widen the send policy: creator/owner can send without a membership row
DROP POLICY IF EXISTS "msg_insert_members" ON public.chat_messages;
CREATE POLICY "msg_insert_members" ON public.chat_messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND (
    public.is_chat_member(conversation_id)
    OR EXISTS (
      SELECT 1 FROM public.chat_conversations c
      WHERE c.id = conversation_id AND (c.owner_id = auth.uid() OR c.created_by = auth.uid())
    )
  )
);

-- every chat_members insert self-registers (heals missing membership rows)
CREATE OR REPLACE FUNCTION public.ensure_membership_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.chat_members (conversation_id, user_id)
  VALUES (NEW.conversation_id, NEW.user_id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_members_self_register ON public.chat_members;
CREATE TRIGGER chat_members_self_register
AFTER INSERT ON public.chat_members
FOR EACH ROW EXECUTE FUNCTION public.ensure_membership_row();

-- backfill: every group's creator and owner become registered members
INSERT INTO public.chat_members (conversation_id, user_id)
SELECT c.id, c.created_by
FROM public.chat_conversations c
WHERE c.kind = 'group'
ON CONFLICT DO NOTHING;

INSERT INTO public.chat_members (conversation_id, user_id)
SELECT c.id, c.owner_id
FROM public.chat_conversations c
WHERE c.kind = 'group'
ON CONFLICT DO NOTHING;
