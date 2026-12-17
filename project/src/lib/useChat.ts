import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

export interface Conversation {
  id: string;
  kind: 'group' | 'direct';
  owner_id: string;
  name: string | null;
  created_by: string;
  created_at: string;
}

export interface Contact {
  user_id: string;
  full_name: string | null;
  email: string;
  role: string;
  owner_id: string;
  is_owner?: boolean;
  avatar_url?: string | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  image_path: string | null;
  image_url: string | null;
  created_at: string;
}

export const ROLE_LABELS: Record<string, string> = {
  owner: 'مالك',
  host: 'مضيف',
  cleaner: 'عامل نظافة',
};

export function initialsOf(name: string | null, email: string): string {
  const source = name?.trim() || email || '؟';
  const parts = source.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '؟';
}

export function timeOf(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
}

export function useChat() {
  const { profile, refreshProfile } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unreadByConv, setUnreadByConv] = useState<Record<string, number>>({});
  const loadedRef = useRef(false);

  const loadConversations = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('chat_conversations')
      .select('*')
      .order('created_at', { ascending: true });
    if (err) setError(err.message);
    else setConversations((data as Conversation[]) ?? []);
    setLoading(false);
  }, []);

  const loadContacts = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('get_my_chat_contacts');
    if (err) {
      console.error('contacts failed:', err.message);
      setContacts([]);
    } else {
      setContacts((data as Contact[]) ?? []);
    }
  }, []);

  // Unread counts: last message time per conversation vs my last read time
  // Track the conversation the user currently has open; unread counting skips it
  // so the badge can never reappear for a conversation being read right now.
  const activeConvRef = useRef<string | null>(null);
  const setActiveConv = useCallback((convId: string | null) => {
    activeConvRef.current = convId;
  }, []);

  const loadUnread = useCallback(async (convs: Conversation[]) => {
    if (!profile || convs.length === 0) {
      setUnreadByConv({});
      return;
    }
    const openId = activeConvRef.current;
    const convIds = convs.map((c) => c.id);
    const [readsRes, msgsRes] = await Promise.all([
      supabase.from('chat_reads').select('conversation_id, last_read_at').eq('user_id', profile.id).in('conversation_id', convIds),
      // only what could still be unread: newer than the oldest read timestamp
      supabase.from('chat_messages').select('conversation_id, created_at, sender_id').in('conversation_id', convIds).order('created_at', { ascending: false }).limit(500),
    ]);
    const reads = new Map<string, string>();
    for (const r of (readsRes.data ?? []) as { conversation_id: string; last_read_at: string }[]) {
      reads.set(r.conversation_id, r.last_read_at);
    }
    const counts: Record<string, number> = {};
    for (const m of ((msgsRes.data ?? []) as { conversation_id: string; created_at: string; sender_id: string }[])) {
      if (m.sender_id === profile.id) continue;
      if (openId && m.conversation_id === openId) continue;
      const last = reads.get(m.conversation_id);
      if (!last || new Date(m.created_at) > new Date(last)) {
        counts[m.conversation_id] = (counts[m.conversation_id] ?? 0) + 1;
      }
    }
    setUnreadByConv((cur) => {
      if (openId) delete counts[openId];
      return counts;
    });
  }, [profile?.id]);

  const markRead = useCallback(async (convId: string) => {
    if (!profile) return;
    activeConvRef.current = convId;
    const now = new Date().toISOString();
    // Clear the badge immediately — the DB write happens in the background so
    // opening a conversation always zeroes its counter in the same tick.
    setUnreadByConv((cur) => {
      const next = { ...cur };
      delete next[convId];
      return next;
    });
    const { error: err } = await supabase
      .from('chat_reads')
      .upsert({ conversation_id: convId, user_id: profile.id, last_read_at: now });
    if (err) console.error('markRead failed:', err.message);
  }, [profile?.id]);

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    (async () => {
      const { data } = await supabase.from('chat_conversations').select('*').order('created_at', { ascending: true });
      const convs = (data as Conversation[]) ?? [];
      setConversations(convs);
      setLoading(false);
      await loadUnread(convs);
      await loadContacts();
    })();
  }, [loadUnread, loadContacts]);

  // Realtime: refresh unread counts when messages arrive in any conversation
  const conversationsRef = useRef<Conversation[]>([]);
  conversationsRef.current = conversations;
  useEffect(() => {
    const channel = supabase
      .channel('chat-unread-all')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
        const msg = payload.new as { conversation_id: string; sender_id: string };
        if (msg.sender_id === profile?.id) return;
        if (msg.conversation_id === activeConvRef.current) return;
        setUnreadByConv((cur) => ({
          ...cur,
          [msg.conversation_id]: (cur[msg.conversation_id] ?? 0) + 1,
        }));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_conversations' }, () => loadConversations())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id, loadConversations]);

  const loadMessages = useCallback(async (convId: string): Promise<Message[]> => {
    const { data, error: err } = await supabase
      .from('chat_messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true })
      .limit(200);
    if (err) {
      setError(err.message);
      return [];
    }
    return (data as Message[]) ?? [];
  }, []);

  const sendMessage = useCallback(async (convId: string, body: string, file?: File | null) => {
    let imagePath: string | null = null;
    let imageUrl: string | null = null;

    if (file && profile) {
      const safeName = file.name.replace(/[^\w.\-]+/g, '_');
      const path = `${profile.id}/${Date.now()}_${safeName}`;
      const { error: upErr } = await supabase.storage
        .from('chat-images')
        .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
      if (upErr) {
        setError('تعذر إرسال الصورة: ' + upErr.message);
        return false;
      }
      imagePath = path;
      imageUrl = supabase.storage.from('chat-images').getPublicUrl(path).data.publicUrl;
    }

    const trimmed = body.trim();
    if (!trimmed && !imagePath) return false;

    const { error: err } = await supabase.from('chat_messages').insert({
      conversation_id: convId,
      body: trimmed,
      image_path: imagePath,
      image_url: imageUrl,
    });
    if (err) {
      setError(err.message);
      return false;
    }
    // fire-and-forget: sending must feel instant
    void markRead(convId);
    return true;
  }, [profile?.id, markRead]);

  const startDirect = useCallback(async (userId: string): Promise<Conversation | null> => {
    setError(null);
    const { data, error: err } = await supabase.rpc('ensure_direct_conversation', { p_other: userId });
    if (err || !data) {
      setError(err?.message ?? 'تعذر بدء المحادثة');
      return null;
    }
    await loadConversations();
    const { data: fresh } = await supabase.from('chat_conversations').select('*').eq('id', data).maybeSingle();
    return (fresh as Conversation) ?? null;
  }, [loadConversations]);

  const createGroup = useCallback(async (name: string): Promise<Conversation | null> => {
    if (!profile) return null;
    const { data, error: err } = await supabase
      .from('chat_conversations')
      .insert({ kind: 'group', owner_id: profile.id, name: name.trim() || null, created_by: profile.id })
      .select('*')
      .single();
    if (err) {
      setError(err.message);
      return null;
    }
    await loadConversations();
    return (data as Conversation) ?? null;
  }, [profile?.id, loadConversations]);

  const contactName = useCallback((senderId: string) => {
    if (senderId === profile?.id) return 'أنت';
    const c = contacts.find((x) => x.user_id === senderId);
    return c?.full_name?.trim() || c?.email || 'مستخدم';
  }, [profile?.id, contacts]);

  const contactAvatar = useCallback((senderId: string): string | null => {
    if (senderId === profile?.id) return profile?.avatar_url ?? null;
    return contacts.find((x) => x.user_id === senderId)?.avatar_url ?? null;
  }, [profile?.id, profile?.avatar_url, contacts]);

  const convAvatar = useCallback((conv: Conversation): string | null => {
    if (conv.kind !== 'direct') return null;
    const otherId = conv.created_by === profile?.id
      ? contacts.find((c) => c.owner_id === conv.owner_id)?.user_id
      : conv.created_by;
    return contacts.find((c) => c.user_id === otherId)?.avatar_url ?? null;
  }, [profile?.id, contacts]);

  const updateAvatar = useCallback(async (file: File): Promise<string | null> => {
    if (!profile) return null;
    setError(null);
    const safeName = file.name.replace(/[^\w.\-]+/g, '_');
    const path = `${profile.id}/${Date.now()}_${safeName}`;
    const { error: upErr } = await supabase.storage
      .from('avatars')
      .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
    if (upErr) {
      setError('تعذر رفع الصورة: ' + upErr.message);
      return null;
    }
    const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    const { error: updErr } = await supabase
      .from('profiles')
      .update({ avatar_url: url })
      .eq('id', profile.id);
    if (updErr) {
      setError('تعذر حفظ الصورة: ' + updErr.message);
      return null;
    }
    await refreshProfile();
    return url;
  }, [profile?.id, refreshProfile]);

  const loadGroupMembers = useCallback(async (convId: string): Promise<Contact[]> => {
    const { data, error: err } = await supabase
      .from('chat_members')
      .select('user_id')
      .eq('conversation_id', convId);
    if (err) {
      setError(err.message);
      return [];
    }
    const ids = ((data as { user_id: string }[]) ?? []).map((m) => m.user_id);
    const members: Contact[] = [];
    for (const id of ids) {
      if (id === profile?.id) {
        members.push({
          user_id: id,
          full_name: profile?.full_name ?? null,
          email: profile?.email ?? '',
          role: 'owner',
          owner_id: id,
          is_owner: true,
          avatar_url: profile?.avatar_url ?? null,
        });
        continue;
      }
      const existing = contacts.find((c) => c.user_id === id);
      if (existing) {
        members.push(existing);
        continue;
      }
      const { data: p } = await supabase
        .from('profiles')
        .select('id, full_name, email, avatar_url')
        .eq('id', id)
        .maybeSingle();
      if (p) {
        members.push({
          user_id: p.id,
          full_name: p.full_name,
          email: p.email ?? '',
          role: '',
          owner_id: p.id,
          avatar_url: p.avatar_url,
        });
      }
    }
    return members;
  }, [profile?.id, profile?.full_name, profile?.email, profile?.avatar_url, contacts]);

  const renameGroup = useCallback(async (convId: string, name: string): Promise<boolean> => {
    setError(null);
    const { error: err } = await supabase
      .from('chat_conversations')
      .update({ name: name.trim() || null })
      .eq('id', convId);
    if (err) {
      setError('تعذر تغيير الاسم: ' + err.message);
      return false;
    }
    await loadConversations();
    return true;
  }, [loadConversations]);

  const addGroupMember = useCallback(async (convId: string, userId: string): Promise<boolean> => {
    setError(null);
    const { error: err } = await supabase
      .from('chat_members')
      .insert({ conversation_id: convId, user_id: userId });
    if (err) {
      setError('تعذر إضافة العضو: ' + err.message);
      return false;
    }
    return true;
  }, []);

  const removeGroupMember = useCallback(async (convId: string, userId: string): Promise<boolean> => {
    setError(null);
    const { error: err } = await supabase
      .from('chat_members')
      .delete()
      .eq('conversation_id', convId)
      .eq('user_id', userId);
    if (err) {
      setError('تعذر إزالة العضو: ' + err.message);
      return false;
    }
    return true;
  }, []);

  const convTitle = useCallback((conv: Conversation): string => {
    if (conv.kind === 'group') return conv.name?.trim() || 'جروب العمل';
    const otherId = conv.created_by === profile?.id
      ? contacts.find((c) => c.owner_id === conv.owner_id)?.user_id
      : conv.created_by;
    const other = contacts.find((c) => c.user_id === otherId);
    return other?.full_name?.trim() || other?.email || 'محادثة';
  }, [profile?.id, contacts]);

  return {
    profile, conversations, contacts, loading, error, setError,
    unreadByConv, markRead, loadMessages, sendMessage, setActiveConv,
    startDirect, createGroup, contactName, convTitle, loadConversations,
    contactAvatar, convAvatar, updateAvatar,
    loadGroupMembers, renameGroup, addGroupMember, removeGroupMember,
  };
}
