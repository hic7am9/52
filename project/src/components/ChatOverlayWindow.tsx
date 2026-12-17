import { useState } from 'react';
import { X, Plus, Loader2, User as UserIcon, Users, MessageCircle } from 'lucide-react';
import { ROLE_LABELS, initialsOf, type Conversation } from '@/lib/useChat';
import { useSharedChat } from '@/context/ChatStateContext';
import { ChatConversationView, AvatarBubble } from '@/components/ChatConversationView';
import { useChatOverlay } from '@/context/ChatOverlayContext';

export function ChatOverlayWindow() {
  const { open, conv, closeChat } = useChatOverlay();
  const chat = useSharedChat();
  const [showContacts, setShowContacts] = useState(false);
  const [creating, setCreating] = useState(false);
  const [inlineConv, setInlineConv] = useState<Conversation | null>(null);

  if (!open) return null;

  const active = conv ?? inlineConv;

  const startDirect = async (userId: string) => {
    const c = await chat.startDirect(userId);
    setShowContacts(false);
    if (c) setInlineConv(c);
  };

  const createGroup = async () => {
    const name = window.prompt('اسم الجروب (اتركه فارغاً لاستخدام اسم حسابك):');
    if (name === null) return;
    setCreating(true);
    const c = await chat.createGroup(name);
    setCreating(false);
    if (c) setInlineConv(c);
  };

  return (
    <div className="fixed inset-0 z-[60] sm:inset-auto sm:bottom-6 sm:left-auto sm:right-4 sm:w-[420px] sm:max-w-[calc(100vw-2rem)] sm:h-[75vh] sm:max-h-[680px] flex flex-col bg-white dark:bg-slate-950 sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden animate-fade-in sm:animate-slide-up">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0">
        <div className="flex items-center gap-2">
          <MessageCircle size={16} className="text-emerald-600" />
          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">الرسائل</span>
        </div>
        <button
          onClick={closeChat}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          aria-label="إغلاق"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex flex-col p-4">
        {active ? (
          <ChatConversationView conv={active} onBack={() => setInlineConv(null)} />
        ) : (
          <div className="flex-1 overflow-y-auto space-y-3 min-h-0">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">المحادثات</h3>
              <button
                onClick={createGroup}
                disabled={creating}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold hover:bg-emerald-700 transition-colors disabled:opacity-50"
              >
                {creating ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                جروب جديد
              </button>
            </div>

            {chat.error && <p className="text-[11px] text-red-500">{chat.error}</p>}

            {chat.loading && (
              <div className="flex justify-center py-8">
                <Loader2 size={20} className="animate-spin text-slate-400" />
              </div>
            )}

            <div className="card p-1.5 space-y-1">
              {chat.conversations.length === 0 && (
                <p className="text-center text-[11px] text-slate-400 py-6">لا توجد محادثات بعد</p>
              )}
              {chat.conversations.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setInlineConv(c)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2.5 rounded-xl text-start hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <span className="relative shrink-0">
                    <AvatarBubble url={chat.convAvatar(c)} name={chat.convTitle(c)} sizeClass="w-9 h-9" />
                    {(chat.unreadByConv[c.id] ?? 0) > 0 && (
                      <span className="absolute -top-1 -left-1 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                        {chat.unreadByConv[c.id] > 99 ? '99+' : chat.unreadByConv[c.id]}
                      </span>
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{chat.convTitle(c)}</span>
                    <span className="block text-[10px] text-slate-400">{c.kind === 'group' ? 'جروب عمل' : 'محادثة خاصة'}</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="card p-3">
              <button
                onClick={() => setShowContacts((v) => !v)}
                className="w-full flex items-center justify-between text-start"
              >
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">بدء محادثة خاصة</span>
                <span className="text-[10px] text-slate-400">{showContacts ? 'إخفاء' : `(${chat.contacts.length})`}</span>
              </button>
              {showContacts && (
                <div className="mt-2 space-y-1.5">
                  {chat.contacts.length === 0 && (
                    <p className="text-[10px] text-slate-400">لا يوجد أعضاء للتواصل معهم بعد.</p>
                  )}
                  {chat.contacts.map((c) => (
                    <button
                      key={`${c.user_id}-${c.owner_id}`}
                      onClick={() => startDirect(c.user_id)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors text-start"
                    >
                      <AvatarBubble url={c.avatar_url ?? null} name={c.full_name?.trim() || c.email} sizeClass="w-7 h-7" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                          {c.full_name?.trim() || c.email}
                        </span>
                      </span>
                      <span className="text-[8px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400 shrink-0">
                        {ROLE_LABELS[c.role] ?? c.role}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
