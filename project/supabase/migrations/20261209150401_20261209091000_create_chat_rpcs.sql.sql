/*
# Add chat helper RPCs (direct conversation + team contacts)

1. Plain-English explanation
- `ensure_direct_conversation(p_other uuid)`: finds or creates the private
  1-to-1 chat between the caller and another team user. Direct conversations
  are deduplicated by a deterministic name key ("direct:<smallerId>:<largerId>")
  stored in the `name` column so repeat calls return the same conversation.
  Both users are added as members.
- `get_my_chat_contacts()`: returns the people this user can chat with —
  everyone sharing a team relationship: for owners/hosts, the owner account(s)
  they work for plus all of that owner's team members and linked cleaners;
  for cleaners, their owner(s). Excludes the caller.

2. Security
- Both functions are SECURITY DEFINER (they must read team_members /
  cleaner_apartments rows the caller cannot always see) and are locked to
  `authenticated` — EXECUTE revoked from PUBLIC and anon.
- `search_path` pinned to public to avoid hijacking.
- The caller can never create a direct chat with someone outside their team:
  the contact must share an owner relationship, verified inside the function.

3. Important notes
- Idempotent: CREATE OR REPLACE; safe to re-run.
- Uses min(owner_id) over an int8 cast workaround not needed: fixed by using
  a LOOP over unnest instead of min(uuid) (uuid has no min aggregate in this
  Postgres configuration).
*/

CREATE OR REPLACE FUNCTION public.ensure_direct_conversation(p_other uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  my_owners uuid[];
  other_owners uuid[];
  shared uuid;
  x uuid;
  key text;
  conv_id uuid;
BEGIN
  IF me IS NULL OR p_other IS NULL OR p_other = me THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT o), '{}') INTO my_owners FROM (
    SELECT me AS o
    UNION SELECT owner_id FROM public.team_members WHERE member_user_id = me
    UNION SELECT owner_id FROM public.cleaner_apartments WHERE cleaner_user_id = me
  ) t;

  SELECT COALESCE(array_agg(DISTINCT o), '{}') INTO other_owners FROM (
    SELECT p_other AS o
    UNION SELECT owner_id FROM public.team_members WHERE member_user_id = p_other
    UNION SELECT owner_id FROM public.cleaner_apartments WHERE cleaner_user_id = p_other
  ) t2;

  shared := NULL;
  FOREACH x IN ARRAY my_owners LOOP
    IF x = ANY (other_owners) THEN
      shared := x;
      EXIT;
    END IF;
  END LOOP;

  IF shared IS NULL THEN
    RAISE EXCEPTION 'الطرف الآخر ليس ضمن فريقك';
  END IF;

  IF me < p_other THEN
    key := 'direct:' || me::text || ':' || p_other::text;
  ELSE
    key := 'direct:' || p_other::text || ':' || me::text;
  END IF;

  SELECT id INTO conv_id FROM public.chat_conversations
  WHERE kind = 'direct' AND name = key AND owner_id = shared
  LIMIT 1;

  IF conv_id IS NULL THEN
    INSERT INTO public.chat_conversations (kind, owner_id, name, created_by)
    VALUES ('direct', shared, key, me)
    RETURNING id INTO conv_id;

    INSERT INTO public.chat_members (conversation_id, user_id)
    VALUES (conv_id, me), (conv_id, p_other)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN conv_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_chat_contacts()
RETURNS TABLE (user_id uuid, full_name text, email text, role text, owner_id uuid, is_owner boolean)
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
  SELECT p.id, p.full_name, p.email, tr.role, tr.owner_id, false
  FROM team_rows tr
  JOIN public.profiles p ON p.id = tr.member_user_id
  WHERE p.id <> auth.uid()
  UNION
  SELECT p.id, p.full_name, p.email, 'owner'::text, p.id, true
  FROM my_owners mo
  JOIN public.profiles p ON p.id = mo.o
  WHERE p.id <> auth.uid()
$$;

REVOKE EXECUTE ON FUNCTION public.ensure_direct_conversation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_direct_conversation(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_my_chat_contacts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_chat_contacts() TO authenticated;
