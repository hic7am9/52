import { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, X, RefreshCw, Plus, Edit, Trash2, UserPlus, Check, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';

export interface ChangeNotification {
  id: string;
  table_name: string;
  action: 'insert' | 'update' | 'delete';
  summary: string;
  actor_id: string | null;
  created_at: string;
}

interface RawRow {
  id: string;
  table_name: string;
  action: string;
  summary: string;
  actor_id: string | null;
  created_at: string;
}

const TABLE_LABELS: Record<string, string> = {
  bookings: 'حجز',
  apartments: 'شقة',
  locations: 'منطقة',
  cleaning_logs: 'تنظيف',
  technicians: 'فني',
};

const ACTION_LABELS: Record<string, string> = {
  insert: 'إضافة',
  update: 'تعديل',
  delete: 'حذف',
};

function labelOf(r: RawRow): string {
  const what = TABLE_LABELS[r.table_name] ?? r.table_name;
  const act = ACTION_LABELS[r.action] ?? r.action;
  return `${act} ${what}: ${r.summary}`;
}

interface InviteNotification {
  id: string;
  owner_email: string;
  email: string;
  role: 'host' | 'cleaner' | string;
  token: string;
  created_at: string;
}

/** Tracks change notifications for the whole team, excluding my own actions. */
export function useChangeNotifications() {
  const { profile } = useAuth();
  const [items, setItems] = useState<ChangeNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const seenRef = useRef<Set<string>>(new Set());

  // initial load: fetch the latest 30 and mark them seen (no unread flood on login)
  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('change_notifications')
        .select('*')
        .neq('actor_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(30);
      if (cancelled) return;
      const rows = (data as RawRow[]) ?? [];
      rows.forEach((r) => seenRef.current.add(r.id));
      setItems(rows.map((r) => ({ ...r, action: r.action as ChangeNotification['action'] })));
    })();
    return () => { cancelled = true; };
  }, [profile?.id]);

  // realtime: only count rows arriving after initial load
  useEffect(() => {
    if (!profile) return;
    const channel = supabase
      .channel('change-notifications')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'change_notifications' },
        (payload) => {
          const row = payload.new as RawRow;
          if (row.actor_id === profile.id) return; // skip my own changes
          if (seenRef.current.has(row.id)) return;
          seenRef.current.add(row.id);
          setItems((cur) => [{ ...row, action: row.action as ChangeNotification['action'] }, ...cur].slice(0, 50));
          setUnread((u) => u + 1);
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id]);

  // invites: realtime + instant unread badge on the bell
  const [inviteUnread, setInviteUnread] = useState(false);
  useEffect(() => {
    if (!profile) return;
    const channel = supabase
      .channel('invite-notifications')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'team_invite_notifications' }, () => {
        setInviteUnread(true);
        window.dispatchEvent(new CustomEvent('team-invites-changed'));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id]);

  const markAllRead = useCallback(() => {
    setUnread(0);
    setInviteUnread(false);
  }, []);

  const clearAll = useCallback(async () => {
    setItems([]);
    setUnread(0);
  }, []);

  return { items, open, setOpen, unread, inviteUnread, markAllRead, clearAll };
}

export function ChangeNotificationsBellButton({ notifs }: { notifs: ReturnType<typeof useChangeNotifications> }) {
  const [tab, setTab] = useState<'changes' | 'invites'>('changes');
  const [invitesOpen, setInvitesOpen] = useState(false);

  return (
    <div className="relative">
      <button
        onClick={() => { notifs.setOpen((v: boolean) => !v); notifs.markAllRead(); }}
        className="relative flex items-center gap-0.5 px-2 py-1.5 rounded-xl transition-all text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 sm:px-3"
        title="الإشعارات والدعوات"
        aria-label="الإشعارات والدعوات"
      >
        <span className="relative">
          <Bell size={22} />
          {(notifs.unread > 0 || notifs.inviteUnread) && (
            <span className="absolute -top-1.5 -left-1.5 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center leading-none animate-pulse">
              {notifs.unread > 99 ? '99+' : notifs.unread > 0 ? notifs.unread : '!'}
            </span>
          )}
        </span>
      </button>

      {notifs.open && (
        <ChangeNotifications notifs={notifs}>
          <div className="flex gap-1 px-3 pt-2 shrink-0">
            <button
              onClick={() => setTab('changes')}
              className={`flex-1 text-xs font-bold py-1.5 rounded-lg transition-colors ${
                tab === 'changes'
                  ? 'bg-sky-100 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                  : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              التغييرات
            </button>
            <button
              onClick={() => setTab('invites')}
              className={`flex-1 text-xs font-bold py-1.5 rounded-lg transition-colors ${
                tab === 'invites'
                  ? 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              الدعوات
            </button>
          </div>
          {tab === 'invites' && <TeamInvitesSection open={invitesOpen} onOpenChange={setInvitesOpen} />}
        </ChangeNotifications>
      )}
    </div>
  );
}

function ChangeNotifications({ notifs, children }: { notifs: ReturnType<typeof useChangeNotifications>; children?: React.ReactNode }) {
  const { profile } = useAuth();
  return (
    <>
      <div className="fixed inset-0 z-[55]" onClick={() => notifs.setOpen(false)} />
      <div className="fixed top-16 sm:top-14 right-2 sm:right-auto sm:left-4 z-[56] w-[calc(100vw-1rem)] sm:w-96 max-h-[70vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden animate-fade-in">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <Bell size={16} className="text-sky-600" />
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">الإشعارات</span>
          </div>
          <div className="flex items-center gap-1">
            {notifs.items.length > 0 && (
              <button
                onClick={notifs.clearAll}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                title="مسح الكل"
                aria-label="مسح الكل"
              >
                <Trash2 size={15} />
              </button>
            )}
            <button
              onClick={() => notifs.setOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="إغلاق"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {children}

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {notifs.items.length === 0 && (
            <p className="text-center text-xs text-slate-400 py-8">لا توجد إشعارات — ستظهر هنا عند حدوث أي تغيير من فريقك</p>
          )}
          {notifs.items.map((n) => {
            const Icon = n.action === 'insert' ? Plus : n.action === 'delete' ? Trash2 : Edit;
            const iconColor = n.action === 'insert'
              ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
              : n.action === 'delete'
                ? 'text-red-500 bg-red-50 dark:bg-red-950/40'
                : 'text-sky-600 bg-sky-50 dark:bg-sky-950/40';
            return (
              <div key={n.id} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${iconColor}`}>
                  <Icon size={14} />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{n.summary}</p>
                  <p className="text-[10px] text-slate-400" dir="ltr">
                    {new Date(n.created_at).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 text-[10px] text-slate-400 shrink-0">
          <RefreshCw size={10} />
          <span>تحديث فوري — لا تظهر تغييراتك الخاصة هنا</span>
          {profile && <span className="mr-auto truncate" dir="ltr">{profile.email}</span>}
        </div>
      </div>
    </>
  );
}

/** Inline team-invite accept/decline section shown inside the merged bell panel. */
function TeamInvitesSection({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { session, refreshProfile } = useAuth();
  const { triggerRefresh } = useApp();
  const [invites, setInvites] = useState<InviteNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadInvites = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('get_my_invite_notifications');
    if (!error && Array.isArray(data)) {
      setInvites(data as InviteNotification[]);
    } else if (error) {
      console.error('get_my_invite_notifications failed:', error.message);
    }
    setLoading(false);
  }, [session]);

  useEffect(() => {
    if (!session) return;
    if (open) loadInvites();
    const interval = setInterval(loadInvites, 60000);
    const onInvitesChanged = () => loadInvites();
    window.addEventListener('team-invites-changed', onInvitesChanged);
    return () => {
      clearInterval(interval);
      window.removeEventListener('team-invites-changed', onInvitesChanged);
    };
  }, [session, open, loadInvites]);

  const respond = async (notification: InviteNotification, accept: boolean) => {
    setRespondingId(notification.id);
    setFeedback(null);
    const { data, error } = await supabase.rpc('respond_to_invite', {
      p_notification_id: notification.id,
      p_accept: accept,
    });
    setRespondingId(null);
    if (error) {
      console.error('respond_to_invite failed:', error.message);
      setFeedback({ ok: false, text: 'حدث خطأ أثناء الرد على الدعوة. حاول مرة أخرى.' });
      return;
    }
    if (data && typeof data === 'object' && 'success' in data) {
      const result = data as { success: boolean; message?: string };
      setFeedback({ ok: result.success, text: result.message ?? (result.success ? 'تم' : 'فشل') });
      if (result.success) {
        setInvites((prev) => prev.filter((i) => i.id !== notification.id));
        await refreshProfile();
        triggerRefresh();
        window.dispatchEvent(new CustomEvent('app-undo-completed'));
        window.dispatchEvent(new CustomEvent('team-membership-changed'));
        window.dispatchEvent(new CustomEvent('team-invites-changed'));
        setTimeout(() => setFeedback(null), 6000);
      }
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => onOpenChange(true)}
        className="mx-3 mt-2 mb-1 flex items-center justify-between rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/20 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/40 transition-colors"
      >
        <span className="flex items-center gap-1.5">
          <UserPlus size={14} />
          عرض دعوات الفريق
        </span>
        {invites.length > 0 && (
          <span className="min-w-5 h-5 px-1.5 rounded-full bg-emerald-500 text-white text-[10px] flex items-center justify-center">
            {invites.length}
          </span>
        )}
      </button>
    );
  }

  return (
    <div className="px-3 pt-2 pb-1 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-slate-500">دعوات الفريق</span>
        <button
          onClick={() => onOpenChange(false)}
          className="text-xs font-bold text-slate-400 hover:text-slate-600"
        >
          إخفاء
        </button>
      </div>
      {feedback && (
        <div className={`flex items-start gap-2 rounded-xl p-3 text-xs font-bold ${
          feedback.ok
            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
            : 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400'
        }`}>
          <span className="leading-relaxed">{feedback.text}</span>
        </div>
      )}
      {loading && invites.length === 0 ? (
        <div className="flex justify-center py-6">
          <Loader2 size={20} className="animate-spin text-slate-400" />
        </div>
      ) : invites.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-6">لا توجد دعوات جديدة</p>
      ) : (
        invites.map((inv) => (
          <div key={inv.id} className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/20 p-3 space-y-2">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-relaxed">
              لديك دعوة للانضمام كـ{' '}
              <span className="text-emerald-700 dark:text-emerald-400">
                {inv.role === 'host' ? 'مضيف' : 'منظف'}
              </span>
              {' '}من حساب
            </p>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300" dir="ltr">{inv.owner_email}</p>
            <div className="flex gap-2">
              <button
                onClick={() => respond(inv, true)}
                disabled={respondingId === inv.id}
                className="btn-success flex-1 text-xs py-2"
              >
                {respondingId === inv.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                قبول
              </button>
              <button
                onClick={() => respond(inv, false)}
                disabled={respondingId === inv.id}
                className="btn flex-1 text-xs py-2 bg-red-100 text-red-600 hover:bg-red-200 dark:bg-red-950/40 dark:text-red-400"
              >
                <X size={14} />
                رفض
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
