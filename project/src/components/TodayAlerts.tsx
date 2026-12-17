import { useState, useMemo } from 'react';
import { Bell, LogIn, Copy, Check } from 'lucide-react';
import type { Apartment, Booking } from '@/types';
import { todayISO, formatDate, SOURCE_LABELS } from '@/lib/utils';
import { copyToClipboard } from '@/lib/whatsapp';

interface Props {
  apartments: Apartment[];
  bookings: Booking[];
}

interface TodayItem {
  apartmentName: string;
  locationName: string;
  guestName: string;
  date: string;
  source: string;
  bookingId: string;
  apartmentId: string;
}

function buildSummary(checkIns: TodayItem[]): string {
  const today = new Date();
  const dateStr = new Intl.DateTimeFormat('ar-SA-u-nu-latn', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(today);

  const lines: string[] = [];
  lines.push(`📋 ملخص اليوم — ${dateStr}`);
  lines.push('');
  lines.push(`🟢 تشيك إن (${checkIns.length}):`);
  if (checkIns.length === 0) lines.push('  لا يوجد');
  checkIns.forEach((c, i) => {
    lines.push(`  ${i + 1}. ${c.apartmentName} — ${c.locationName} | الضيف: ${c.guestName}`);
  });
  return lines.join('\n');
}

function useCheckIns(apartments: Apartment[], bookings: Booking[], today: string): TodayItem[] {
  return useMemo<TodayItem[]>(() => {
    return bookings
      .filter((b) => !b.archived && b.check_in === today)
      .map((b) => {
        const apt = apartments.find((a) => a.id === b.apartment_id);
        return {
          apartmentName: apt?.apt_number ?? apt?.name ?? '—',
          locationName: apt?.location?.name ?? 'بدون موقع',
          guestName: b.guest_name,
          date: b.check_in,
          source: SOURCE_LABELS[b.source] ?? b.source,
          bookingId: b.id,
          apartmentId: b.apartment_id,
        };
      });
  }, [bookings, apartments, today]);
}

/** Compact summary bar for the top of WorkSchedule */
export function TodaySummaryBar({ apartments, bookings, onClick }: { apartments: Apartment[]; bookings: Booking[]; onClick: () => void }) {
  const today = todayISO();
  const checkIns = useCheckIns(apartments, bookings, today);

  if (checkIns.length === 0) return null;

  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-600 transition-colors text-start"
    >
      <Bell size={16} className="text-sky-600 shrink-0" />
      <div className="flex items-center gap-2 flex-wrap text-xs font-bold">
        <span className="text-emerald-700 dark:text-emerald-400">تشيك إن اليوم: {checkIns.length}</span>
      </div>
      <span className="mr-auto text-[10px] text-slate-400 font-semibold">عرض التفاصيل ←</span>
    </button>
  );
}

/** Inline panel (used inside a modal from WorkSchedule) */
export function TodayAlertsInline({ apartments, bookings }: Props) {
  const [copied, setCopied] = useState(false);
  const today = todayISO();
  const checkIns = useCheckIns(apartments, bookings, today);

  const handleCopy = () => {
    const text = buildSummary(checkIns);
    copyToClipboard(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[80vh] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-l from-sky-600 to-emerald-600 text-white shrink-0 rounded-t-2xl">
        <div className="flex items-center gap-2">
          <Bell size={18} />
          <h3 className="text-sm font-bold">تنبيهات اليوم</h3>
          <span className="text-[10px] bg-white/20 rounded-full px-2 py-0.5 font-bold">{formatDate(today)}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
        <span className="text-xs font-bold px-2 py-1 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">تشيك إن: {checkIns.length}</span>
        <button
          onClick={handleCopy}
          className="mr-auto flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors"
          title="نسخ ملخص اليوم"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'تم النسخ' : 'نسخ الملخص'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <div>
          <div className="flex items-center gap-1.5 mb-1.5">
            <LogIn size={15} className="text-emerald-600" />
            <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-400">تشيك إن اليوم</h4>
          </div>
          {checkIns.length === 0 ? (
            <p className="text-xs text-slate-400 px-2 py-1.5">لا يوجد وصولات اليوم</p>
          ) : (
            <div className="space-y-1.5">
              {checkIns.map((c) => (
                <div key={c.bookingId} className="flex items-center gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 px-2.5 py-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{c.apartmentName}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{c.locationName} — {c.guestName}</p>
                  </div>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white shrink-0" dir="ltr">{formatDate(c.date)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
