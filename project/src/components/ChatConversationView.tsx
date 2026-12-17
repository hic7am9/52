import { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowRight, Send, Users, User as UserIcon, Loader2, Paperclip, X, ImageIcon, Camera, Settings, Phone, UserPlus, UserMinus, Check, FileText } from 'lucide-react';
import { ROLE_LABELS, type Conversation, type Message, type Contact, timeOf } from '@/lib/useChat';
import { useSharedChat } from '@/context/ChatStateContext';
import { useCall } from '@/context/CallContext';
import { useApp } from '@/context/AppContext';
import { supabase } from '@/lib/supabase';
import type { ApartmentStatus } from '@/types';

interface ChatConversationViewProps {
  conv: Conversation;
  onBack: () => void;
}

export function AvatarBubble({ url, name, sizeClass = 'w-9 h-9' }: { url: string | null; name: string; sizeClass?: string }) {
  if (url) {
    return <img src={url} alt={name} className={`${sizeClass} rounded-full object-cover shrink-0`} />;
  }
  return (
    <span className={`${sizeClass} rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0`}>
      <UserIcon size={15} />
    </span>
  );
}

const STATUS_AR: Record<ApartmentStatus, string> = {
  occupied: 'مشغولة',
  ready: 'جاهزة',
  not_ready: 'غير جاهزة',
  maintenance: 'صيانة',
};

function buildDailyReportText(apartments: ReturnType<typeof useApp>['data']['apartments'], bookings: ReturnType<typeof useApp>['data']['bookings']): string {
  const byStatus: Record<ApartmentStatus, number> = { occupied: 0, ready: 0, not_ready: 0, maintenance: 0 };
  const todayStr = new Date().toISOString().slice(0, 10);
  const arrivals: string[] = [];
  for (const apt of apartments) {
    byStatus[apt.status]++;
    for (const b of bookings) {
      if (b.apartment_id === apt.id && !b.archived && b.check_in === todayStr) {
        arrivals.push(`• ${apt.apt_number ?? apt.name} — ${b.guest_name ?? ''}`.trim());
      }
    }
  }
  const total = apartments.length;
  const rate = total > 0 ? ((byStatus.occupied / total) * 100).toFixed(1) : '0.0';
  const dayName = new Intl.DateTimeFormat('ar', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const lines = [
    `📋 التقرير اليومي — ${dayName}`,
    `إجمالي الشقق: ${total}`,
    `مشغولة: ${byStatus.occupied} | جاهزة: ${byStatus.ready} | غير جاهزة: ${byStatus.not_ready} | صيانة: ${byStatus.maintenance}`,
    `نسبة الإشغال: ${rate}%`,
  ];
  if (arrivals.length > 0) {
    lines.push('', 'وصول اليوم:', ...arrivals);
  }
  return lines.join('\n');
}

export function ChatConversationView({ conv, onBack }: ChatConversationViewProps) {
  const { profile, contacts, loadMessages, sendMessage, contactName, contactAvatar, convAvatar, convTitle, markRead, setActiveConv, error, setError, loadGroupMembers, renameGroup, addGroupMember, removeGroupMember } = useSharedChat();
  const { startCall } = useCall();
  const { data } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [viewingImage, setViewingImage] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const otherUserId = conv.kind === 'direct'
    ? (conv.created_by === profile?.id
      ? contacts.find((c) => c.owner_id === conv.owner_id)?.user_id
      : conv.created_by)
    : null;
  const otherName = conv.kind === 'direct' ? convTitle(conv) : '';
  const canManageGroup = conv.kind === 'group' && (conv.owner_id === profile?.id || conv.created_by === profile?.id);

  useEffect(() => {
    setActiveConv(conv.id);
    let cancelled = false;
    (async () => {
      const msgs = await loadMessages(conv.id);
      if (!cancelled) setMessages(msgs);
      await markRead(conv.id);
    })();
    return () => {
      cancelled = true;
      setActiveConv(null);
    };
  }, [conv.id, loadMessages, markRead, setActiveConv]);

  useEffect(() => {
    const channel = supabase
      .channel(`chat-conv-${conv.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${conv.id}` },
        (payload) => {
          const msg = payload.new as Message;
          setMessages((cur) => (cur.some((m) => m.id === msg.id) ? cur : [...cur, msg]));
          if (msg.sender_id !== profile?.id) markRead(conv.id);
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [conv.id, profile?.id, markRead]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!pendingImage) {
      setImagePreview(null);
      return;
    }
    const url = URL.createObjectURL(pendingImage);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingImage]);

  const pickImage = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && file.type.startsWith('image/')) setPendingImage(file);
    e.target.value = '';
  }, []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!draft.trim() && !pendingImage) return;
    setSending(true);
    const ok = await sendMessage(conv.id, draft, pendingImage);
    if (ok) {
      setDraft('');
      setPendingImage(null);
    }
    setSending(false);
  };

  const sendDailyReport = async () => {
    if (sendingReport) return;
    setSendingReport(true);
    setError(null);
    const text = buildDailyReportText(data.apartments, data.bookings);
    const ok = await sendMessage(conv.id, text, null);
    if (!ok) setError('تعذر إرسال التقرير');
    setSendingReport(false);
  };

  const isImageMessage = (m: Message) => Boolean(m.image_url || m.image_path);

  const imageUrlOf = (m: Message): string | null => {
    if (m.image_url) return m.image_url;
    if (m.image_path) return supabase.storage.from('chat-images').getPublicUrl(m.image_path).data.publicUrl;
    return null;
  };

  return (
    <div className="flex flex-col h-full max-w-2xl mx-auto w-full">
      <div className="flex items-center gap-3 pb-3 shrink-0">
        <button
          onClick={onBack}
          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          aria-label="رجوع"
        >
          <ArrowRight size={18} className="rotate-180" />
        </button>
        <div className="flex items-center gap-2 min-w-0">
          {conv.kind === 'group' ? (
            <span className="w-9 h-9 rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0">
              <Users size={15} />
            </span>
          ) : (
            <AvatarBubble url={convAvatar(conv)} name={convTitle(conv)} />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{convTitle(conv)}</p>
            <p className="text-[10px] text-slate-400">{conv.kind === 'group' ? 'جروب عمل' : 'محادثة خاصة'}</p>
          </div>
          {conv.kind === 'group' && (
            <button
              onClick={sendDailyReport}
              disabled={sendingReport}
              className="p-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 hover:bg-sky-100 dark:hover:bg-sky-900 transition-colors shrink-0 disabled:opacity-50"
              aria-label="إرسال التقرير اليومي"
              title="إرسال التقرير اليومي في الجروب"
            >
              {sendingReport ? <Loader2 size={17} className="animate-spin" /> : <FileText size={17} />}
            </button>
          )}
          {conv.kind === 'direct' && otherUserId && (
            <button
              onClick={() => startCall(otherUserId, otherName)}
              className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900 transition-colors shrink-0"
              aria-label="مكالمة صوتية"
              title="مكالمة صوتية"
            >
              <Phone size={17} />
            </button>
          )}
          {canManageGroup && (
            <button
              onClick={() => setSettingsOpen(true)}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
              aria-label="إعدادات الجروب"
              title="إعدادات الجروب"
            >
              <Settings size={17} />
            </button>
          )}
        </div>
      </div>

      {settingsOpen && canManageGroup && (
        <GroupSettingsModal
          conv={conv}
          onClose={() => setSettingsOpen(false)}
          loadGroupMembers={loadGroupMembers}
          renameGroup={renameGroup}
          addGroupMember={addGroupMember}
          removeGroupMember={removeGroupMember}
        />
      )}

      <div className="flex-1 overflow-y-auto card p-4 space-y-2.5 min-h-0">
        {messages.length === 0 && (
          <p className="text-center text-xs text-slate-400 py-8">لا توجد رسائل بعد — ابدأ المحادثة</p>
        )}
        {messages.map((m) => {
          const mine = m.sender_id === profile?.id;
          const url = imageUrlOf(m);
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-start' : 'justify-end'}`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${
                mine
                  ? 'bg-emerald-600 text-white rounded-br-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'
              }`}>
                {!mine && (
                  <p className="text-[10px] font-bold text-sky-600 dark:text-sky-400 mb-0.5 flex items-center gap-1">
                    {contactAvatar(m.sender_id) && (
                      <img src={contactAvatar(m.sender_id)!} alt="" className="w-4 h-4 rounded-full object-cover" />
                    )}
                    {contactName(m.sender_id)}
                  </p>
                )}
                {url && (
                  <button
                    type="button"
                    onClick={() => setViewingImage(url)}
                    className="block mb-1 rounded-xl overflow-hidden hover:opacity-90 transition-opacity"
                  >
                    <img src={url} alt="صورة" className="max-h-56 max-w-full object-cover" loading="lazy" />
                  </button>
                )}
                {m.body && (
                  <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>
                )}
                <p className={`text-[9px] mt-1 flex items-center gap-1 ${mine ? 'text-emerald-100/80' : 'text-slate-400'}`}>
                  {isImageMessage(m) && <ImageIcon size={9} />}
                  {timeOf(m.created_at)}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {viewingImage && (
        <div className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4 animate-fade-in" onClick={() => setViewingImage(null)}>
          <button className="absolute top-4 left-4 p-2 rounded-full bg-white/10 text-white" aria-label="إغلاق">
            <X size={22} />
          </button>
          <img src={viewingImage} alt="صورة" className="max-h-[85vh] max-w-full object-contain rounded-xl" onClick={(e) => e.stopPropagation()} />
        </div>
      )}

      {error && (
        <p className="text-[11px] text-red-500 py-1.5 flex items-center justify-between gap-2">
          <span className="truncate">{error}</span>
          <button onClick={() => setError(null)} className="shrink-0 text-slate-400 hover:text-slate-600" aria-label="إخفاء">
            <X size={12} />
          </button>
        </p>
      )}

      {imagePreview && (
        <div className="px-1 pt-2 shrink-0">
          <div className="relative inline-block">
            <img src={imagePreview} alt="مرفق" className="h-16 w-16 object-cover rounded-xl border border-slate-200 dark:border-slate-700" />
            <button
              type="button"
              onClick={() => setPendingImage(null)}
              className="absolute -top-1.5 -left-1.5 p-0.5 rounded-full bg-red-500 text-white"
              aria-label="إزالة الصورة"
            >
              <X size={11} />
            </button>
          </div>
        </div>
      )}

      <form onSubmit={send} className="flex items-center gap-2 pt-3 shrink-0">
        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={pickImage} />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors shrink-0"
          aria-label="إرفاق صورة"
          title="إرسال صورة"
        >
          <Paperclip size={18} />
        </button>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="اكتب رسالة..."
          className="flex-1 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
        />
        <button
          type="submit"
          disabled={(!draft.trim() && !pendingImage) || sending}
          className="p-2.5 rounded-xl bg-emerald-600 text-white disabled:opacity-40 hover:bg-emerald-700 transition-colors shrink-0"
          aria-label="إرسال"
        >
          {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} className="-scale-x-100" />}
        </button>
      </form>
    </div>
  );
}

function GroupSettingsModal({
  conv,
  onClose,
  loadGroupMembers,
  renameGroup,
  addGroupMember,
  removeGroupMember,
}: {
  conv: Conversation;
  onClose: () => void;
  loadGroupMembers: (convId: string) => Promise<Contact[]>;
  renameGroup: (convId: string, name: string) => Promise<boolean>;
  addGroupMember: (convId: string, userId: string) => Promise<boolean>;
  removeGroupMember: (convId: string, userId: string) => Promise<boolean>;
}) {
  const { contacts, contactAvatar } = useSharedChat();
  const [members, setMembers] = useState<Contact[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [name, setName] = useState(conv.name?.trim() || '');
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await loadGroupMembers(conv.id);
      if (!cancelled) {
        setMembers(list);
        setLoadingMembers(false);
      }
    })();
    return () => { cancelled = true; };
  }, [conv.id, loadGroupMembers]);

  const memberIds = new Set(members.map((m) => m.user_id));
  const candidates = contacts.filter((c) => !memberIds.has(c.user_id));

  const handleSaveName = async () => {
    setSavingName(true);
    const ok = await renameGroup(conv.id, name);
    setSavingName(false);
    if (ok) {
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 2000);
    }
  };

  const handleAdd = async (userId: string) => {
    setAdding(userId);
    if (await addGroupMember(conv.id, userId)) {
      const c = contacts.find((x) => x.user_id === userId);
      if (c) setMembers((cur) => [...cur, c]);
    }
    setAdding(null);
  };

  const handleRemove = async (userId: string) => {
    setRemoving(userId);
    if (await removeGroupMember(conv.id, userId)) {
      setMembers((cur) => cur.filter((m) => m.user_id !== userId));
    }
    setRemoving(null);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 animate-fade-in">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative w-full max-w-md max-h-[85vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-5 animate-slide-up">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">إعدادات الجروب</h2>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">اسم الجروب</label>
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم الجروب"
            className="input flex-1"
          />
          <button
            onClick={handleSaveName}
            disabled={savingName || !name.trim()}
            className="p-2.5 rounded-xl bg-emerald-600 text-white disabled:opacity-40 hover:bg-emerald-700 transition-colors shrink-0"
            aria-label="حفظ الاسم"
            title="حفظ الاسم"
          >
            {savingName ? <Loader2 size={16} className="animate-spin" /> : nameSaved ? <Check size={16} /> : <Check size={16} />}
          </button>
        </div>

        <div className="mt-5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              الأعضاء <span className="text-slate-400">({members.length})</span>
            </p>
            <button
              onClick={() => setShowAdd((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:text-emerald-700"
            >
              <UserPlus size={13} />
              إضافة عضو
            </button>
          </div>

          {loadingMembers ? (
            <div className="flex justify-center py-6">
              <Loader2 size={20} className="animate-spin text-slate-400" />
            </div>
          ) : (
            <div className="space-y-1.5">
              {members.map((m) => (
                <div
                  key={m.user_id}
                  className="flex items-center gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800"
                >
                  <AvatarBubble url={contactAvatar(m.user_id) ?? m.avatar_url ?? null} name={m.full_name?.trim() || m.email} sizeClass="w-8 h-8" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {m.full_name?.trim() || m.email} {m.user_id === conv.created_by && <span className="text-[9px] text-slate-400">(منشئ الجروب)</span>}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate" dir="ltr">{m.email}</p>
                  </div>
                  {m.user_id !== conv.created_by && (
                    <button
                      onClick={() => handleRemove(m.user_id)}
                      disabled={removing === m.user_id}
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
                      aria-label="إزالة العضو"
                      title="إزالة"
                    >
                      {removing === m.user_id ? <Loader2 size={14} className="animate-spin" /> : <UserMinus size={14} />}
                    </button>
                  )}
                </div>
              ))}
              {members.length === 0 && (
                <p className="text-[11px] text-slate-400 text-center py-4">لا يوجد أعضاء بعد</p>
              )}
            </div>
          )}

          {showAdd && (
            <div className="mt-3 space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
              <p className="text-[11px] font-bold text-slate-400">أضف من فريقك</p>
              {candidates.length === 0 && (
                <p className="text-[11px] text-slate-400 py-2">كل أعضاء الفريق موجودون في الجروب بالفعل</p>
              )}
              {candidates.map((c) => (
                <div
                  key={`${c.user_id}-${c.owner_id}`}
                  className="flex items-center gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800"
                >
                  <AvatarBubble url={c.avatar_url ?? null} name={c.full_name?.trim() || c.email} sizeClass="w-8 h-8" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {c.full_name?.trim() || c.email}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate" dir="ltr">{c.email}</p>
                  </div>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400 shrink-0">
                    {ROLE_LABELS[c.role] ?? c.role}
                  </span>
                  <button
                    onClick={() => handleAdd(c.user_id)}
                    disabled={adding === c.user_id}
                    className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors shrink-0"
                    aria-label="إضافة إلى الجروب"
                    title="إضافة"
                  >
                    {adding === c.user_id ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
