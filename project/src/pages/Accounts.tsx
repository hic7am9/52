import { Building2, Home, Layers, Check } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/I18nContext';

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

export function Accounts() {
  const { accounts, activeOwnerIds, toggleActiveOwner, setActiveOwnerIds, profile } = useAuth();
  const { t } = useI18n();

  const allActive = activeOwnerIds === null;
  const selectedSet = new Set(allActive ? accounts.map((a) => a.owner_id) : activeOwnerIds);

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30">
            <Building2 size={20} className="text-emerald-600" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('accounts_title')}</h2>
            <p className="text-xs text-slate-400">{t('accounts_desc')}</p>
          </div>
        </div>

        <div className="space-y-2">
          <button
            onClick={() => setActiveOwnerIds(null)}
            className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-start transition-colors ${
              allActive
                ? 'bg-emerald-50 dark:bg-emerald-950/30 ring-1 ring-emerald-300 dark:ring-emerald-800'
                : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-white bg-slate-500">
                <Layers size={15} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-slate-900 dark:text-slate-100">{t('accounts_all')}</span>
                <span className="block text-[11px] text-slate-400 mt-0.5">{t('accounts_all_desc')}</span>
              </span>
            </span>
            <span className={`text-[10px] font-bold px-2 py-1 rounded-full shrink-0 ${
              allActive ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
            }`}>
              {allActive ? t('accounts_selected') : t('accounts_view')}
            </span>
          </button>

          {accounts.map((a) => {
            const selected = selectedSet.has(a.owner_id);
            return (
              <button
                key={a.owner_id}
                onClick={() => toggleActiveOwner(a.owner_id)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-start transition-colors ${
                  selected
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 ring-1 ring-emerald-300 dark:ring-emerald-800'
                    : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-white ${
                    a.is_self ? 'bg-slate-600' : colorFor(a.owner_id)
                  }`}>
                    {a.is_self ? <Home size={14} /> : <span className="text-[11px] font-bold">{initialsOf(a.owner_name, a.owner_email)}</span>}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {a.is_self ? t('accounts_self') : (a.owner_name?.trim() || t('accounts_owner_fallback'))}
                      </span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                        a.is_self
                          ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                          : 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400'
                      }`}>
                        {a.is_self ? t('accounts_owner_badge') : t('accounts_host_badge')}
                      </span>
                    </span>
                    <span className="block text-[11px] text-slate-400 truncate mt-0.5" dir="ltr">{a.owner_email}</span>
                  </span>
                </span>
                {selected ? (
                  <span className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Check size={14} />
                  </span>
                ) : (
                  <span className="w-6 h-6 rounded-full border-2 border-slate-300 dark:border-slate-600 shrink-0" />
                )}
              </button>
            );
          })}

          <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
            {t('accounts_hint')}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-slate-400 justify-center">
        <Building2 size={12} />
        <span>{profile?.email ?? ''}</span>
      </div>
    </div>
  );
}
