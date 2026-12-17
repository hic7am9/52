import { useState, useRef } from 'react';
import { Plus, Loader2, User as UserIcon, Users, MessageCircle, ChevronsUpDown, Camera, Phone } from 'lucide-react';
import { useChat, ROLE_LABELS, type Conversation } from '@/lib/useChat';
import { useSharedChat } from '@/context/ChatStateContext';
import { ChatConversationView, AvatarBubble } from '@/components/ChatConversationView';
import { useChatOverlay } from '@/context/ChatOverlayContext';
import { useCall } from '@/context/CallContext';
import { useAuth } from '@/context/AuthContext';

export function ChatPage() {
  const chat = useSharedChat();
  const { profile } = useAuth();
  const { openChat } = useChatOverlay();
  const { startCall } = useCall();
  const [activeConv, setActiveConv] = useState<Parameters<typeof ChatConversationView>[0]['conv'] | null>(null);
  const [showContacts, setShowContacts] = useState(false);
  const [creating, setCreating] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const groups = chat.conversations.filter((c) => c.kind === 'group');
  const directs = chat.conversations.filter((c) => c.kind === 'direct');

  const ownerName = profile?.full_name?.trim() || 'أنا';
  const ownerInitials = ownerName.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || 'أ';

  const startDirect = async (userId: string) => {
    const c = await chat.startDirect(userId);
    setShowContacts(false);
    if (c) setActiveConv(c);
  };

  const createGroup = async () => {
    const name = window.prompt('اسم الجروب (اتركه فارغاً لاستخدام اسم حسابك):');
    if (name === null) return;
    setCreating(true);
    const c = await chat.createGroup(name);
    setCreating(false);
    if (c) setActiveConv(c);
  };

  const changeAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    setUploadingAvatar(true);
    await chat.updateAvatar(file);
    setUploadingAvatar(false);
  };

  // Group bubbles arranged in a circle around the owner avatar
  const ringPositions = (count: number) => {
    const positions: { top: string; left: string }[] = [];
    const radius = 38; // percent of container
    for (let i = 0; i < count; i++) {
      const angle = (360 / Math.max(count, 1)) * i - 90; // start at top
      const rad = (angle * Math.PI) / 180;
      positions.push({
        top: `${50 + radius * Math.sin(rad)}%`,
        left: `${50 + radius * Math.cos(rad)}%`,
      });
    }
    return positions;
  };

  if (activeConv) {
    return (
      <div className={`mx-auto max-w-2xl ${fullScreen ? 'fixed inset-0 z-[60] bg-white dark:bg-slate-950 p-4 overflow-hidden' : 'h-[calc(100dvh-10rem)] sm:h-[calc(100dvh-9rem)] flex flex-col'}`}>
        <button
          onClick={() => setFullScreen((v) => !v)}
          className="absolute top-1 left-1 p-1 text-slate-300 hover:text-slate-500"
          aria-label="تكبير"
          title={fullScreen ? 'تصغير' : 'تكبير'}
        >
          <ChevronsUpDown size={13} />
        </button>
        <ChatConversationView conv={activeConv} onBack={() => setActiveConv(null)} />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-2.5 rounded-xl bg-violet-50 dark:bg-violet-950/30">
            <MessageCircle size={20} className="text-violet-600" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">الرسائل</h2>
            <p className="text-xs text-slate-400">جروباتك ومحادثاتك مع فريقك</p>
          </div>
        </div>
        <button
          onClick={createGroup}
          disabled={creating}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors disabled:opacity-50"
        >
          {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
          جروب جديد
        </button>
      </div>

      {chat.error && <p className="text-xs text-red-500">{chat.error}</p>}

      {chat.loading && (
        <div className="flex justify-center py-12">
          <Loader2 size={24} className="animate-spin text-slate-400" />
        </div>
      )}

      {!chat.loading && (
        <>
          {/* Circular layout: owner avatar in the center, group bubbles orbiting around */}
          <div className="card p-4">
            <p className="text-[11px] font-bold text-slate-400 mb-2 text-center">جروباتك حولك</p>
            <div className="relative w-full aspect-square max-w-[340px] mx-auto">
              {/* orbit ring */}
              <div className="absolute inset-[12%] rounded-full border-2 border-dashed border-slate-200 dark:border-slate-700 pointer-events-none" />

              {/* center: the apartments owner, with a photo-change button */}
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
                <span className="relative">
                  {profile?.avatar_url ? (
                    <img src={profile.avatar_url} alt={ownerName} className="w-16 h-16 rounded-full object-cover shadow-lg ring-4 ring-white dark:ring-slate-900" />
                  ) : (
                    <span className="w-16 h-16 rounded-full bg-gradient-to-br from-slate-700 to-slate-900 dark:from-slate-600 dark:to-slate-800 text-white text-lg font-bold flex items-center justify-center shadow-lg ring-4 ring-white dark:ring-slate-900">
                      {ownerInitials}
                    </span>
                  )}
                  <button
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={uploadingAvatar}
                    className="absolute -bottom-1 -left-1 p-1.5 rounded-full bg-emerald-600 text-white shadow hover:bg-emerald-700 transition-colors disabled:opacity-50"
                    title="تغيير صورتي الشخصية"
                    aria-label="تغيير صورتي الشخصية"
                  >
                    {uploadingAvatar ? <Loader2 size={11} className="animate-spin" /> : <Camera size={11} />}
                  </button>
                </span>
                <span className="mt-1.5 text-[11px] font-bold text-slate-900 dark:text-slate-100 max-w-[90px] truncate text-center">{ownerName}</span>
                <span className="text-[9px] text-slate-400">صاحب الشقق</span>
              </div>

              {/* orbiting group bubbles */}
              {groups.map((c, i) => {
                const pos = ringPositions(groups.length)[i];
                const unread = chat.unreadByConv[c.id] ?? 0;
                return (
                  <button
                    key={c.id}
                    onClick={() => setActiveConv(c)}
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group"
                    style={{ top: pos.top, left: pos.left }}
                  >
                    <span className="relative">
                      <span className="w-12 h-12 rounded-full bg-violet-600 text-white flex items-center justify-center shadow-md ring-2 ring-white dark:ring-slate-900 group-hover:scale-110 transition-transform">
                        <Users size={18} />
                      </span>
                      {unread > 0 && (
                        <span className="absolute -top-1 -left-1 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-white dark:ring-slate-900">
                          {unread > 99 ? '99+' : unread}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 text-[9px] font-semibold text-slate-600 dark:text-slate-300 max-w-[70px] truncate text-center">
                      {chat.convTitle(c)}
                    </span>
                  </button>
                );
              })}

              {groups.length === 0 && (
                <p className="absolute inset-x-0 bottom-0 text-center text-[10px] text-slate-400">
                  لا توجد جروبات بعد — اضغط "جروب جديد" لإضافة جروب حولك
                </p>
              )}
            </div>
          </div>

          {/* direct chats — list below the circle */}
          <div className="card p-3 space-y-1.5">
            <p className="text-[11px] font-bold text-slate-400 px-1">المحادثات الخاصة</p>
            {directs.length === 0 && (
              <p className="text-center text-xs text-slate-400 py-6">لا توجد محادثات خاصة بعد</p>
            )}
            {directs.map((c) => {
              const unread = chat.unreadByConv[c.id] ?? 0;
              return (
                <button
                  key={c.id}
                  onClick={() => setActiveConv(c)}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-start hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <span className="relative shrink-0">
                    <AvatarBubble url={chat.convAvatar(c)} name={chat.convTitle(c)} sizeClass="w-10 h-10" />
                    {unread > 0 && (
                      <span className="absolute -top-1 -left-1 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center leading-none ring-2 ring-white dark:ring-slate-900">
                        {unread > 99 ? '99+' : unread}
                      </span>
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{chat.convTitle(c)}</span>
                    <span className="block text-[11px] text-slate-400">محادثة خاصة</span>
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      const otherId = c.created_by === profile?.id
                        ? chat.contacts.find((ct) => ct.owner_id === c.owner_id)?.user_id
                        : c.created_by;
                      if (otherId) startCall(otherId, chat.convTitle(c));
                    }}
                    className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900 transition-colors shrink-0"
                    aria-label="مكالمة صوتية"
                    title="مكالمة صوتية"
                  >
                    <Phone size={15} />
                  </button>
                </button>
              );
            })}
          </div>

          {/* start a direct chat */}
          <div className="card p-4">
            <button
              onClick={() => setShowContacts((v) => !v)}
              className="w-full flex items-center justify-between text-start"
            >
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">بدء محادثة خاصة</span>
              <span className="text-xs text-slate-400">{showContacts ? 'إخفاء' : `(${chat.contacts.length})`}</span>
            </button>
            {showContacts && (
              <div className="mt-3 space-y-1.5">
                {chat.contacts.length === 0 && (
                  <p className="text-[11px] text-slate-400">لا يوجد أعضاء للتواصل معهم بعد — يجب أن تكون مرتبطاً بفريق.</p>
                )}
                {chat.contacts.map((c) => (
                  <button
                    key={`${c.user_id}-${c.owner_id}`}
                    onClick={() => startDirect(c.user_id)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors text-start"
                  >
                    <AvatarBubble url={c.avatar_url ?? null} name={c.full_name?.trim() || c.email} sizeClass="w-8 h-8" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {c.full_name?.trim() || c.email}
                      </span>
                      <span className="block text-[10px] text-slate-400 truncate" dir="ltr">{c.email}</span>
                    </span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400 shrink-0">
                      {ROLE_LABELS[c.role] ?? c.role}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        startCall(c.user_id, c.full_name?.trim() || c.email);
                      }}
                      className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900 transition-colors shrink-0"
                      aria-label="مكالمة صوتية"
                      title="مكالمة صوتية"
                    >
                      <Phone size={14} />
                    </button>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* hidden avatar upload input */}
      <input ref={avatarInputRef} type="file" accept="image/*" className="hidden" onChange={changeAvatar} />

      {/* open the floating overlay anywhere */}
      <button
        onClick={() => openChat(null)}
        className="fixed bottom-20 sm:bottom-6 right-4 z-40 p-3 rounded-full bg-emerald-600 text-white shadow-lg hover:bg-emerald-700 hover:scale-105 transition-all"
        title="فتح الدردشة فوق أي شاشة"
        aria-label="فتح الدردشة"
      >
        <MessageCircle size={20} />
      </button>
    </div>
  );
}
export { ChatPage as Chat };
