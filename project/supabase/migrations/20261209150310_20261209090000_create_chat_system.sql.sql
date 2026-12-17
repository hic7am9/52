/*
# Create chat system (conversations, members, messages with image support, read receipts)

1. Plain-English explanation
- Adds a full messaging system for team communication:
  - Conversations: group chats and direct 1-to-1 chats.
  - Conversation members: who can read/write in each conversation.
  - Messages: text messages AND image messages (image stored in Supabase Storage,
    message stores the storage path). Optional caption text on image messages.
  - Read receipts: per-user "last read" timestamp so the UI can show a badge with
    the number of unread messages on the top navigation icon.
- Membership is derived from team relationships: an owner (or host) can create
  conversations owned by their owner account; team members (hosts, cleaners) can
  see conversations belonging to owners they work with.

2. New Tables
- `chat_conversations`
  - `id` (uuid, primary key)
  - `kind` (text: 'group' or 'direct', not null)
  - `owner_id` (uuid, references profiles: the owner account this chat belongs to)
  - `name` (text, nullable: group name; null for direct chats)
  - `created_by` (uuid, references profiles: who created the conversation)
  - `created_at` (timestamp)
- `chat_members`
  - `id` (uuid, primary key)
  - `conversation_id` (uuid, references chat_conversations, on delete cascade)
  - `user_id` (uuid, references profiles)
  - `joined_at` (timestamp)
  - unique(conversation_id, user_id)
- `chat_messages`
  - `id` (uuid, primary key)
  - `conversation_id` (uuid, references chat_conversations, on delete cascade)
  - `sender_id` (uuid, references profiles, defaults to the authenticated user)
  - `body` (text, not null, default '')
  - `image_path` (text, nullable: path inside the chat-images storage bucket)
  - `image_url` (text, nullable: cached public URL for quick rendering)
  - `created_at` (timestamp)
- `chat_reads`
  - `conversation_id` (uuid, references chat_conversations, on delete cascade)
  - `user_id` (uuid, references profiles)
  - `last_read_at` (timestamp, default now())
  - primary key (conversation_id, user_id)

3. Security
- RLS enabled on all four tables.
- Grants to `authenticated` only (the app requires sign-in).
- Policies:
  - Conversations readable/writable by their owner account (owner_id = auth.uid())
    OR by team members who work for that owner (host/cleaner linked in
    team_members) OR by cleaners linked via cleaner_apartments.
  - Members rows visible to anyone who can see the conversation; a user may
    insert their own membership when creating a conversation.
  - Messages: readable by conversation members; insertable by members only;
    deletable by the message sender or the conversation owner.
  - Reads: each user upserts their own read state, readable by conversation
    members (needed to compute unread badges).
- Storage: a public `chat-images` bucket for message images, with upload policy
  restricted to authenticated users and read open (public bucket).

4. Important notes
- No destructive operations; safe to re-run (IF NOT EXISTS / DROP POLICY first).
- The sender_id column defaults to auth.uid() so the client can insert without
  threading the id through.
*/

CREATE TABLE IF NOT EXISTS public.chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('group','direct')),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL DEFAULT '',
  image_path text,
  image_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_reads (
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_members_user ON public.chat_members(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_members_conv ON public.chat_members(conversation_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_conv_time ON public.chat_messages(conversation_id, created_at);

ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reads ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_conversations TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_members TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.chat_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_reads TO authenticated;

-- Helper: owners this user works for/with (as owner themselves, or as team member)
CREATE OR REPLACE FUNCTION public.my_chat_owner_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid()
  UNION
  SELECT owner_id FROM public.team_members WHERE member_user_id = auth.uid()
  UNION
  SELECT owner_id FROM public.cleaner_apartments WHERE cleaner_user_id = auth.uid()
$$;

REVOKE EXECUTE ON FUNCTION public.my_chat_owner_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_chat_owner_ids() TO authenticated;

-- Helper: membership check
CREATE OR REPLACE FUNCTION public.is_chat_member(p_conversation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_members
    WHERE conversation_id = p_conversation AND user_id = auth.uid()
  )
$$;

REVOKE EXECUTE ON FUNCTION public.is_chat_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_chat_member(uuid) TO authenticated;

DROP POLICY IF EXISTS "conv_select_my_scope" ON public.chat_conversations;
CREATE POLICY "conv_select_my_scope" ON public.chat_conversations
FOR SELECT TO authenticated
USING (owner_id IN (SELECT public.my_chat_owner_ids()));

DROP POLICY IF EXISTS "conv_insert_my_scope" ON public.chat_conversations;
CREATE POLICY "conv_insert_my_scope" ON public.chat_conversations
FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid() AND owner_id IN (SELECT public.my_chat_owner_ids()));

DROP POLICY IF EXISTS "conv_delete_by_owner" ON public.chat_conversations;
CREATE POLICY "conv_delete_by_owner" ON public.chat_conversations
FOR DELETE TO authenticated
USING (owner_id = auth.uid() OR created_by = auth.uid());

DROP POLICY IF EXISTS "member_select_conv_scope" ON public.chat_members;
CREATE POLICY "member_select_conv_scope" ON public.chat_members
FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.chat_conversations c
  WHERE c.id = conversation_id AND c.owner_id IN (SELECT public.my_chat_owner_ids())
));

DROP POLICY IF EXISTS "member_insert_self" ON public.chat_members;
CREATE POLICY "member_insert_self" ON public.chat_members
FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.chat_conversations c
    WHERE c.id = conversation_id AND c.owner_id IN (SELECT public.my_chat_owner_ids())
  )
);

DROP POLICY IF EXISTS "member_delete_self_or_owner" ON public.chat_members;
CREATE POLICY "member_delete_self_or_owner" ON public.chat_members
FOR DELETE TO authenticated
USING (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.chat_conversations c
    WHERE c.id = conversation_id AND (c.owner_id = auth.uid() OR c.created_by = auth.uid())
  )
);

DROP POLICY IF EXISTS "msg_select_members" ON public.chat_messages;
CREATE POLICY "msg_select_members" ON public.chat_messages
FOR SELECT TO authenticated
USING (public.is_chat_member(conversation_id));

DROP POLICY IF EXISTS "msg_insert_members" ON public.chat_messages;
CREATE POLICY "msg_insert_members" ON public.chat_messages
FOR INSERT TO authenticated
WITH CHECK (sender_id = auth.uid() AND public.is_chat_member(conversation_id));

DROP POLICY IF EXISTS "msg_delete_sender_or_owner" ON public.chat_messages;
CREATE POLICY "msg_delete_sender_or_owner" ON public.chat_messages
FOR DELETE TO authenticated
USING (
  sender_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.chat_conversations c
    WHERE c.id = conversation_id AND (c.owner_id = auth.uid() OR c.created_by = auth.uid())
  )
);

DROP POLICY IF EXISTS "reads_select_conv_scope" ON public.chat_reads;
CREATE POLICY "reads_select_conv_scope" ON public.chat_reads
FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.chat_conversations c
  WHERE c.id = conversation_id AND c.owner_id IN (SELECT public.my_chat_owner_ids())
));

DROP POLICY IF EXISTS "reads_insert_own" ON public.chat_reads;
CREATE POLICY "reads_insert_own" ON public.chat_reads
FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "reads_update_own" ON public.chat_reads;
CREATE POLICY "reads_update_own" ON public.chat_reads
FOR UPDATE TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "reads_delete_own" ON public.chat_reads;
CREATE POLICY "reads_delete_own" ON public.chat_reads
FOR DELETE TO authenticated
USING (user_id = auth.uid());

-- Storage bucket for chat images
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-images', 'chat-images', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "chat_images_public_read" ON storage.objects;
CREATE POLICY "chat_images_public_read" ON storage.objects
FOR SELECT TO anon, authenticated
USING (bucket_id = 'chat-images');

DROP POLICY IF EXISTS "chat_images_auth_upload" ON storage.objects;
CREATE POLICY "chat_images_auth_upload" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'chat-images' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "chat_images_owner_delete" ON storage.objects;
CREATE POLICY "chat_images_owner_delete" ON storage.objects
FOR DELETE TO authenticated
USING (bucket_id = 'chat-images' AND (storage.foldername(name))[1] = auth.uid()::text);
