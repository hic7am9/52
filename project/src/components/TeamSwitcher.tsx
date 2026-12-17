import { useState, useRef, useEffect } from 'react';
import { Users, Building2, Check, ChevronDown, Layers, Home } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';

function initialsOf(name: string, email: string): string {
  const source = name?.trim() || email || '؟';
  const parts = source.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '؟';
}

const AVATAR_COLORS = [
  'bg-emerald-600',
  'bg-sky-600',
  'bg-amber-600',
  'bg-rose-600',
  'bg-indigo-600',
  'bg-teal-600',
];

function colorFor(ownerId: string): string {
  let hash = 0;
  for (let i = 0; i < ownerId.length; i++) hash = (hash * 31 + ownerId.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function TeamSwitcher() {
  const { accounts, activeOwnerIds, toggleActiveOwner, setActiveOwnerIds, profile, teamRole } = useAuth();
  const { scoped } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // A pure host or an owner working with other owners: show the switcher.
  // A plain owner with no other accounts sees only their own — no switcher needed.
  const isHost = teamRole?.role === 'host';
  if (accounts.length < 2) return null;

  const allActive = activeOwnerIds === null;
  const selectedSet = new Set(allActive ? accounts.map((a) => a.owner_id) : activeOwnerIds);
  const active = allActive ? null : accounts.find((a) => a.owner_id === activeOwnerIds?.[0]) ?? null;
  const label = allActive
    ? 'جميع الحسابات'
    : selectedSet.size === 1
      ? (active?.owner_name?.trim() || active?.owner_email || 'حساب محدد')
      : `${selectedSet.size} حسابات محددة`;

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 max-w-[180px] sm:max-w-none px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
        title="تبديل الحساب"
      >
        {allActive ? (
          <Layers size={14} className="text-slate-500 shrink-0" />
        ) : selectedSet.size === 1 && active ? (
          <span className={`w-5 h-5 rounded-full ${colorFor(active.owner_id)} text-white text-[9px] font-bold flex items-center justify-center shrink-0`}>
            {active.is_self ? <Home size={10} /> : initialsOf(active.owner_name, active.owner_email)}
          </span>
        ) : (
          <Layers size={14} className="text-slate-500 shrink-0" />
        )}
        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{label}</span>
        <ChevronDown size={12} className="text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute top-full mt-2 start-0 w-72 max-w-[85vw] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50 animate-fade-in">
          <div className="px-4 py-3 bg-gradient-to-l from-emerald-600 to-sky-600 text-white">
            <p className="text-sm font-bold flex items-center gap-2">
              <Users size={15} />
              حساباتي
            </p>
            <p className="text-[10px] opacity-80 mt-0.5">
              {accounts.length} {accounts.length === 2 ? 'حسابان' : 'حساب'} · يمكنك تحديد أكثر من حساب معاً
            </p>
          </div>

          <div className="p-2 space-y-1">
            {/* All accounts */}
            <button
              onClick={() => { setActiveOwnerIds(null); setOpen(false); }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-start transition-colors ${
                allActive
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 ring-1 ring-emerald-200 dark:ring-emerald-800'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                <Layers size={15} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">جميع الحسابات معاً</span>
                <span className="block text-[10px] text-slate-400 mt-0.5">
                  {scoped.apartments.length} شقة من كل الحسابات
                </span>
              </span>
              {allActive && <Check size={15} className="text-emerald-600 shrink-0" />}
            </button>

            {accounts.map((a) => {
              const selected = selectedSet.has(a.owner_id);
              return (
                <button
                  key={a.owner_id}
                  onClick={() => toggleActiveOwner(a.owner_id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-start transition-colors ${
                    selected
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 ring-1 ring-emerald-200 dark:ring-emerald-800'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className={`w-8 h-8 rounded-full ${a.is_self ? 'bg-slate-600' : colorFor(a.owner_id)} text-white flex items-center justify-center shrink-0`}>
                    {a.is_self ? <Home size={13} /> : <span className="text-[10px] font-bold">{initialsOf(a.owner_name, a.owner_email)}</span>}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {a.owner_name?.trim() || (a.is_self ? 'حسابي' : 'حساب مالك')}
                      {' '}
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full align-middle ${
                        a.is_self
                          ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                          : 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400'
                      }`}>
                        {a.is_self ? 'حسابي الأساسي' : 'مضيف'}
                      </span>
                    </span>
                    <span className="block text-[10px] text-slate-400 truncate mt-0.5" dir="ltr">
                      {a.owner_email}
                    </span>
                  </span>
                  {selected && <Check size={15} className="text-emerald-600 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[10px] text-slate-400">
            <Building2 size={11} />
            <span>حسابك: {profile?.email ?? ''}</span>
          </div>
        </div>
      )}
    </div>
  );
}

