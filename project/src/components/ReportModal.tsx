import { useMemo, useState } from 'react';
import { Copy, Share2, UserCheck, DoorOpen, Building2, MapPin, CalendarClock, CheckCircle, Ban, Wrench } from 'lucide-react';
import { Modal } from './Modal';
import type { Apartment, Location } from '@/types';
import { formatDate, STATUS_LABELS, SOURCE_LABELS, PAYMENT_LABELS } from '@/lib/utils';
import { copyToClipboard, sendWhatsAppText } from '@/lib/whatsapp';

interface ReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  apartments: Apartment[];
  locations: Location[];
}

type Tab = 'single' | 'booked' | 'not_booked' | 'all' | 'maintenance' | 'tomorrow' | 'ready';

const TABS: { id: Tab; label: string; icon: typeof DoorOpen }[] = [
  { id: 'booked', label: 'الشقق المحجوزة', icon: DoorOpen },
  { id: 'not_booked', label: 'الشقق غير المحجوزة', icon: Ban },
  { id: 'all', label: 'جميع الشقق', icon: Building2 },
  { id: 'maintenance', label: 'شقق تحتاج صيانة', icon: Wrench },
  { id: 'tomorrow', label: 'الخروج غدًا', icon: CalendarClock },
  { id: 'ready', label: 'الشقق الجاهزة', icon: CheckCircle },
];

function buildApartmentBlock(apt: Apartment, number: number): string {
  const b = apt.current_booking;
  const lines = [
    `${number}. شقة ${apt.apt_number ?? apt.name} - ${apt.name}`,
    `   الحالة: ${STATUS_LABELS[apt.status]}`,
  ];
  if (b) {
    lines.push(`   الضيف: ${b.guest_name}`);
    if (b.guest_phone) lines.push(`   الجوال: ${b.guest_phone}`);
    lines.push(`   الدخول: ${formatDate(b.check_in)}`);
    lines.push(`   الخروج: ${formatDate(b.check_out)}`);
    lines.push(`   المصدر: ${SOURCE_LABELS[b.source]}`);
    if (b.total_price != null) lines.push(`   الإجمالي: ${b.total_price} ر.س`);
    if (b.balance > 0) lines.push(`   المتبقي: ${b.balance} ر.س`);
    if (b.payment_method) lines.push(`   طريقة الدفع: ${PAYMENT_LABELS[b.payment_method]}`);
    if (b.notes) lines.push(`   ملاحظات: ${b.notes}`);
  }
  if (apt.maintenance_note) lines.push(`   ملاحظة الصيانة: ${apt.maintenance_note}`);
  return lines.join('\n');
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isTomorrow(checkOutDate: string): boolean {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return isSameDay(new Date(checkOutDate), tomorrow);
}

function buildGroupedReport(
  title: string,
  locations: Location[],
  selectedLocIds: string[],
  apartments: Apartment[],
): string {
  const locs = locations.filter((l) => selectedLocIds.includes(l.id));
  const header = `*${title} - ${formatDate(new Date())}*`;
  if (locs.length === 0) return header + '\nاختر منطقة أو أكثر لعرض التقرير';
  const sections = locs.map((loc) => {
    const apts = apartments.filter((a) => a.location_id === loc.id);
    const body = apts.length === 0
      ? 'لا توجد شقق'
      : apts.map((apt, i) => buildApartmentBlock(apt, i + 1)).join('\n\n');
    return `*${loc.name}* (${apts.length} شقة)\n${body}`;
  });
  return [header, ...sections].join('\n\n');
}

export function ReportModal({ isOpen, onClose, apartments, locations }: ReportModalProps) {
  const [tab, setTab] = useState<Tab>('booked');
  const [selectedAptId, setSelectedAptId] = useState<string>('');
  const [selectedLocIds, setSelectedLocIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const selectedApt = apartments.find((a) => a.id === selectedAptId) ?? null;
  const allSelectedLocs = locations.length > 0 && selectedLocIds.length === locations.length;

  const filteredApts = useMemo(() => {
    switch (tab) {
      case 'booked':
        return apartments.filter((a) => a.current_booking);
      case 'not_booked':
        return apartments.filter((a) => !a.current_booking);
      case 'all':
        return apartments;
      case 'maintenance':
        return apartments.filter((a) => a.status === 'maintenance' || a.maintenance_note);
      case 'tomorrow':
        return apartments.filter((a) => a.current_booking && isTomorrow(a.current_booking.check_out));
      case 'ready':
        return apartments.filter((a) => a.status === 'ready');
      default:
        return [];
    }
  }, [tab, apartments]);

  const TAB_TITLES: Record<Tab, string> = {
    single: 'تقرير شقة',
    booked: 'تقرير الشقق المحجوزة',
    not_booked: 'تقرير الشقق غير المحجوزة',
    all: 'تقرير جميع الشقق',
    maintenance: 'تقرير الشقق التي تحتاج صيانة',
    tomorrow: 'تقرير خروج غدًا',
    ready: 'تقرير الشقق الجاهزة',
  };

  const report = useMemo(() => {
    if (!isOpen) return '';
    switch (tab) {
      case 'single':
        return selectedApt
          ? [`*تقرير شقة - ${formatDate(new Date())}*`, buildApartmentBlock(selectedApt, 1)].join('\n\n')
          : '';
      case 'booked':
      case 'not_booked':
      case 'all':
      case 'maintenance':
        return buildGroupedReport(TAB_TITLES[tab], locations, selectedLocIds, filteredApts);
      case 'tomorrow': {
        const locs = locations.filter((l) => selectedLocIds.includes(l.id));
        if (locs.length === 0) return '';
        const sections = locs.map((loc) => {
          const departing = filteredApts
            .filter((a) => a.location_id === loc.id)
            .sort((a, b) => a.current_booking!.check_out.localeCompare(b.current_booking!.check_out));
          const body = departing.length === 0
            ? 'لا توجد شقق خروج غدًا'
            : departing.map((apt, i) => {
                const b = apt.current_booking!;
                return `${i + 1}. شقة ${apt.apt_number ?? apt.name} - ${apt.name}
   الضيف: ${b.guest_name}
   الخروج: ${formatDate(b.check_out)}
   المصدر: ${SOURCE_LABELS[b.source]}`;
              }).join('\n\n');
          return `*${loc.name}* (${departing.length} شقة)\n${body}`;
        });
        return [`*تقرير خروج غدًا - ${formatDate(new Date())}*`, ...sections].join('\n\n');
      }
      case 'ready':
        return buildGroupedReport(TAB_TITLES.ready, locations, selectedLocIds, filteredApts);
      default:
        return '';
    }
  }, [tab, isOpen, selectedApt, locations, selectedLocIds, filteredApts]);

  const emptyHint: Record<Tab, string> = {
    single: 'اختر شقة لعرض تقريرها',
    booked: 'لا توجد شقق محجوزة في المناطق المختارة',
    not_booked: 'لا توجد شقق غير محجوزة في المناطق المختارة',
    all: 'لا توجد شقق في المناطق المختارة',
    maintenance: 'لا توجد شقق تحتاج صيانة في المناطق المختارة',
    tomorrow: 'لا توجد شقق خروج غدًا في المناطق المختارة',
    ready: 'لا توجد شقق جاهزة في المناطق المختارة',
  };

  const toggleLoc = (id: string) => {
    setSelectedLocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleAllLocs = () => {
    setSelectedLocIds(allSelectedLocs ? [] : locations.map((l) => l.id));
  };

  const handleCopy = () => {
    copyToClipboard(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="التقارير" size="lg">
      <div className="space-y-4">
        {/* Report type tabs */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-1 py-2 rounded-lg text-[10px] font-bold transition-all ${
                tab === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
              }`}
            >
              <Icon size={16} />
              <span className="leading-tight text-center">{label}</span>
            </button>
          ))}
        </div>

        {/* Single apartment picker */}
        {tab === 'single' && (
          <div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">اختر الشقة</p>
            <select
              value={selectedAptId}
              onChange={(e) => setSelectedAptId(e.target.value)}
              className="input w-full text-sm"
            >
              <option value="">— اختر شقة —</option>
              {apartments.map((apt) => (
                <option key={apt.id} value={apt.id}>
                  {apt.apt_number ?? apt.name} - {apt.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Location filter — available for every report type except single */}
        {tab !== 'single' && (
          <div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">اختر المناطق</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input type="checkbox" checked={allSelectedLocs} onChange={toggleAllLocs} className="h-4 w-4 accent-emerald-600" />
                كل المناطق
              </label>
              {locations.map((loc) => (
                <label
                  key={loc.id}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedLocIds.includes(loc.id)}
                    onChange={() => toggleLoc(loc.id)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  {loc.name}
                </label>
              ))}
            </div>
          </div>
        )}

        {report ? (
          <>
            <div className={`rounded-xl p-4 border max-h-[50vh] overflow-y-auto ${
              tab === 'tomorrow'
                ? 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-800 pulse-red'
                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
            }`}>
              <pre className={`whitespace-pre-wrap text-sm font-sans leading-relaxed ${
                tab === 'tomorrow' ? 'text-red-800 dark:text-red-300 font-bold' : 'text-slate-700 dark:text-slate-200'
              }`}>
                {report}
              </pre>
            </div>
            <div className="flex gap-2">
              <button onClick={handleCopy} className="btn-secondary flex-1">
                {copied ? <UserCheck size={18} /> : <Copy size={18} />}
                {copied ? 'تم النسخ' : 'نسخ'}
              </button>
              <button onClick={() => sendWhatsAppText(report)} className="btn-success flex-1">
                <Share2 size={18} />
                مشاركة
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-400 text-center py-6">{emptyHint[tab]}</p>
        )}
      </div>
    </Modal>
  );
}
