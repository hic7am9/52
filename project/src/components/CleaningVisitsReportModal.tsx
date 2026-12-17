import { useState, useRef, useMemo, useCallback } from 'react';
import { MapPin, Sparkles, FileText, Share2, Loader2, Check, CalendarDays } from 'lucide-react';
import { Modal } from './Modal';
import { supabase } from '@/lib/supabase';
import type { Apartment, Location } from '@/types';

interface VisitRow {
  id: string;
  apartment_id: string;
  cleaned_at: string;
  visit_count: number;
  visit_from_date: string | null;
  visit_to_date: string | null;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  apartments: Apartment[];
  locations: Location[];
}

const fmtDate = (d: string | null) => {
  if (!d) return '—';
  const date = new Date(d.length === 10 ? `${d}T00:00:00` : d);
  return date.toLocaleDateString('ar-SA-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' });
};

export function CleaningVisitsReportModal({ isOpen, onClose, apartments, locations }: Props) {
  const [selectedLocationIds, setSelectedLocationIds] = useState<string[]>([]);
  const [selectedApartmentId, setSelectedApartmentId] = useState<string | null>(null);
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [logs, setLogs] = useState<VisitRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const reportRef = useRef<HTMLDivElement>(null);

  const aptMap = useMemo(() => new Map(apartments.map((a) => [a.id, a])), [apartments]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('cleaning_logs')
      .select('id, apartment_id, cleaned_at, visit_count, visit_from_date, visit_to_date')
      .order('cleaned_at', { ascending: false });
    if (err) { setError(err.message); setLogs([]); } else { setLogs((data as VisitRow[]) ?? []); }
    setLoading(false);
  }, []);

  const scopedLogs = useMemo(() => {
    if (!logs) return [];
    return logs.filter((log) => {
      const apt = aptMap.get(log.apartment_id);
      if (!apt) return false;
      if (selectedApartmentId && log.apartment_id !== selectedApartmentId) return false;
      if (!selectedApartmentId && selectedLocationIds.length > 0 && (!apt.location_id || !selectedLocationIds.includes(apt.location_id))) return false;
      if (fromFilter) {
        const logDay = (log.visit_from_date ?? log.cleaned_at.slice(0, 10));
        if (logDay < fromFilter) return false;
      }
      if (toFilter) {
        const logDay = (log.visit_to_date ?? log.cleaned_at.slice(0, 10));
        if (logDay > toFilter) return false;
      }
      return true;
    });
  }, [logs, aptMap, selectedApartmentId, selectedLocationIds, fromFilter, toFilter]);

  const grouped = useMemo(() => {
    const map = new Map<string, { apt: Apartment; logs: VisitRow[]; total: number }>();
    for (const log of scopedLogs) {
      const apt = aptMap.get(log.apartment_id);
      if (!apt) continue;
      if (!map.has(log.apartment_id)) map.set(log.apartment_id, { apt, logs: [], total: 0 });
      const entry = map.get(log.apartment_id)!;
      entry.logs.push(log);
      entry.total += log.visit_count ?? 1;
    }
    return Array.from(map.entries());
  }, [scopedLogs, aptMap]);

  const grandTotal = useMemo(() => scopedLogs.reduce((s, l) => s + (l.visit_count ?? 1), 0), [scopedLogs]);

  const locationLabel = useMemo(() => {
    if (selectedApartmentId) {
      const apt = aptMap.get(selectedApartmentId);
      return apt ? `شقة ${apt.apt_number ?? apt.name} — ${apt.name}` : 'كل المناطق';
    }
    if (selectedLocationIds.length === 0) return 'كل المناطق';
    return selectedLocationIds
      .map((id) => locations.find((l) => l.id === id)?.name ?? '')
      .filter(Boolean)
      .join('، ');
  }, [selectedApartmentId, selectedLocationIds, locations, aptMap]);

  const periodLabel = useMemo(() => {
    if (!fromFilter && !toFilter) return 'كل الفترات';
    const f = fromFilter ? fmtDate(fromFilter) : 'البداية';
    const t = toFilter ? fmtDate(toFilter) : 'الآن';
    return `من ${f} إلى ${t}`;
  }, [fromFilter, toFilter]);

  const today = new Date();
  const fullDate = new Intl.DateTimeFormat('ar-SA-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(today);
  const todayStr = today.toISOString().slice(0, 10);

  const generateImage = useCallback(async (): Promise<{ dataUrl: string; width: number; height: number } | null> => {
    if (!reportRef.current) return null;
    setGenerating(true);
    try {
      const html2canvas = (await import('html2canvas')).default;
      const element = reportRef.current;
      const fixedWidth = 800;
      element.style.width = `${fixedWidth}px`;
      const canvas = await html2canvas(element, {
        scale: 3,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        width: fixedWidth,
        windowWidth: fixedWidth,
      });
      element.style.width = '';
      const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
      return { dataUrl, width: canvas.width, height: canvas.height };
    } catch (err) {
      console.error('Image generation failed:', err);
      return null;
    } finally {
      setGenerating(false);
    }
  }, []);

  const generatePDF = useCallback(async (): Promise<Blob | null> => {
    setGenerating(true);
    try {
      const { jsPDF } = await import('jspdf');
      const result = await generateImage();
      if (!result) return null;
      const { dataUrl: imgData, width: imgWidth, height: imgHeight } = result;

      const pdfWidth = 210;
      const pdfHeight = 297;
      const margin = 8;
      const contentWidth = pdfWidth - margin * 2;
      const contentHeight = (imgHeight * contentWidth) / imgWidth;

      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
      const pageContentHeight = pdfHeight - margin * 2;

      if (contentHeight <= pageContentHeight) {
        pdf.addImage(imgData, 'JPEG', margin, margin, contentWidth, contentHeight, undefined, 'FAST');
      } else {
        const img = new Image();
        img.src = imgData;
        await new Promise((resolve) => { img.onload = resolve; if (img.complete) resolve(null); });

        let remainingHeight = contentHeight;
        let position = 0;
        while (remainingHeight > 0) {
          const sliceHeight = Math.min(remainingHeight, pageContentHeight);
          const ratio = sliceHeight / contentHeight;
          const sourceSliceHeight = Math.ceil(imgHeight * ratio);
          const sourceY = Math.round((position / contentHeight) * imgHeight);

          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = imgWidth;
          tempCanvas.height = sourceSliceHeight;
          const tempCtx = tempCanvas.getContext('2d');
          if (!tempCtx) break;
          tempCtx.fillStyle = '#ffffff';
          tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
          tempCtx.drawImage(img, 0, sourceY, imgWidth, sourceSliceHeight, 0, 0, imgWidth, sourceSliceHeight);

          const sliceData = tempCanvas.toDataURL('image/jpeg', 0.92);
          if (position > 0) pdf.addPage();
          pdf.addImage(sliceData, 'JPEG', margin, margin, contentWidth, sliceHeight, undefined, 'FAST');
          remainingHeight -= sliceHeight;
          position += sliceHeight;
        }
      }
      return pdf.output('blob');
    } catch (err) {
      console.error('PDF generation failed:', err);
      return null;
    } finally {
      setGenerating(false);
    }
  }, [generateImage]);

  const handleDownloadPDF = useCallback(async () => {
    const blob = await generatePDF();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `تقرير-زيارات-النظافة-${todayStr}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }, [generatePDF, todayStr]);

  const handleDownloadImage = useCallback(async () => {
    const result = await generateImage();
    if (!result) return;
    const url = result.dataUrl;
    const link = document.createElement('a');
    link.href = url;
    link.download = `تقرير-زيارات-النظافة-${todayStr}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [generateImage, todayStr]);

  const handleShareWhatsApp = useCallback(async () => {
    const blob = await generatePDF();
    if (!blob) return;
    const file = new File([blob], `cleaning-visits-${todayStr}.pdf`, { type: 'application/pdf' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          text: `تقرير زيارات النظافة\n${locationLabel}\n${periodLabel}\nإجمالي الزيارات: ${grandTotal}`,
        });
        return;
      }
    } catch (err) {
      console.error('Web Share failed:', err);
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `تقرير-زيارات-النظافة-${todayStr}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }, [generatePDF, todayStr, locationLabel, periodLabel, grandTotal]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="تقرير زيارات النظافة" size="lg">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/30">
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">إجمالي الزيارات (حسب التحديد)</span>
          <span className="text-lg font-extrabold text-sky-600 dark:text-sky-300">{grandTotal}</span>
        </div>

        {/* Region selector */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            <MapPin size={16} /> تحديد المنطقة
          </label>
          <div className="flex flex-wrap gap-2">
            {locations.length === 0 ? (
              <p className="text-sm text-slate-400">لا توجد مناطق</p>
            ) : (
              locations.map((loc) => {
                const active = selectedLocationIds.includes(loc.id);
                return (
                  <button
                    key={loc.id}
                    onClick={() => {
                      setSelectedApartmentId(null);
                      setSelectedLocationIds((prev) =>
                        prev.includes(loc.id) ? prev.filter((x) => x !== loc.id) : [...prev, loc.id]
                      );
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-semibold transition-all ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className={`w-3.5 h-3.5 rounded border-2 flex items-center justify-center ${active ? 'border-white bg-white' : 'border-slate-300 dark:border-slate-600'}`}>
                      {active && <Check size={10} className="text-sky-600" />}
                    </span>
                    {loc.name}
                  </button>
                );
              })
            )}
            {selectedLocationIds.length > 0 && (
              <button
                onClick={() => setSelectedLocationIds([])}
                className="text-xs text-slate-400 hover:text-slate-600 font-semibold"
              >
                إلغاء التحديد
              </button>
            )}
          </div>
        </div>

        {/* Single-apartment selector */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            <Sparkles size={16} /> أو اختر شقة واحدة (تقرير مفصل لحالها)
          </label>
          <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
            <button
              onClick={() => setSelectedApartmentId(null)}
              className={`px-3 py-1.5 rounded-xl text-sm font-semibold transition-all ${
                !selectedApartmentId
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              كل الشقق
            </button>
            {[...apartments].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)).map((apt) => {
              const active = selectedApartmentId === apt.id;
              return (
                <button
                  key={apt.id}
                  onClick={() => { setSelectedApartmentId(active ? null : apt.id); setSelectedLocationIds([]); }}
                  className={`px-3 py-1.5 rounded-xl text-sm font-semibold transition-all ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {apt.apt_number ?? apt.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Date range */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            <CalendarDays size={16} /> فترة التقرير
          </label>
          <div className="flex items-center gap-2">
            <input type="date" value={fromFilter} onChange={(e) => setFromFilter(e.target.value)} className="input text-sm flex-1" />
            <span className="text-xs font-bold text-slate-400">إلى</span>
            <input type="date" value={toFilter} onChange={(e) => setToFilter(e.target.value)} className="input text-sm flex-1" />
            {(fromFilter || toFilter) && (
              <button
                onClick={() => { setFromFilter(''); setToFilter(''); }}
                className="text-xs text-slate-400 hover:text-slate-600 font-semibold shrink-0"
              >
                مسح
              </button>
            )}
          </div>
        </div>

        {!logs && !loading && (
          <button onClick={loadLogs} className="btn-primary w-full">
            <Sparkles size={18} /> عرض التقرير
          </button>
        )}

        {loading && (
          <div className="flex items-center justify-center py-8">
            <Loader2 size={24} className="animate-spin text-slate-400" />
          </div>
        )}

        {error && (
          <p className="text-sm text-red-500 font-semibold text-center">{error}</p>
        )}

        {logs && !loading && !error && (
          <>
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700 max-h-[55vh] overflow-y-auto">
              <div
                ref={reportRef}
                className="bg-white p-8 space-y-5"
                style={{ width: '800px', fontFamily: "'Cairo', 'Tahoma', sans-serif", fontSize: '15px' }}
              >
                {/* Header */}
                <div className="text-center border-b-2 border-slate-200 pb-4">
                  <h2 className="text-2xl font-extrabold text-slate-900 tracking-wide">الشبح</h2>
                  <p className="text-base font-bold text-sky-600 mt-1">تقرير زيارات النظافة</p>
                  <div className="flex items-center justify-center gap-2 mt-2 text-sm text-slate-500">
                    <CalendarDays size={14} />
                    <span>{fullDate}</span>
                  </div>
                  <div className="mt-2 flex items-center justify-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 text-sky-700 text-xs font-bold">
                      <MapPin size={12} />
                      {locationLabel}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold">
                      <CalendarDays size={12} />
                      {periodLabel}
                    </span>
                  </div>
                </div>

                {/* Grand total */}
                <div className="rounded-xl p-4 text-center" style={{ backgroundColor: '#f0f9ff', border: '2px solid #0284c7' }}>
                  <p className="text-sm font-bold text-slate-600">إجمالي الزيارات</p>
                  <p className="text-4xl font-extrabold text-sky-600 mt-1">{grandTotal}</p>
                  <p className="text-[11px] text-slate-400 font-semibold mt-1">
                    {grouped.length} شقة · {scopedLogs.length} عملية تنظيف
                  </p>
                </div>

                {/* Per-apartment sections */}
                {grouped.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-6">لا توجد زيارات في الفترة والتحديد المختار</p>
                ) : (
                  grouped.map(([aptId, group]) => (
                    <div key={aptId} className="rounded-xl border-2 border-slate-200 overflow-hidden">
                      <div className="flex items-center justify-between px-4 py-3" style={{ backgroundColor: '#f0f9ff', borderBottom: '2px solid #bae6fd' }}>
                        <div className="flex items-center gap-2.5">
                          <span className="w-9 h-9 rounded-lg flex items-center justify-center text-white text-xs font-extrabold shrink-0" style={{ backgroundColor: '#0284c7' }}>
                            {(group.apt.apt_number ?? group.apt.name).slice(0, 3)}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              شقة {group.apt.apt_number ?? '—'} — {group.apt.name}
                            </p>
                            <p className="text-[11px] text-slate-500">{group.apt.location?.name ?? '—'}</p>
                          </div>
                        </div>
                        <span className="text-sm font-extrabold text-sky-700">{group.total} زيارة</span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {group.logs.map((log) => (
                          <div key={log.id} className="flex items-center justify-between px-4 py-2.5">
                            <span className="text-xs font-semibold text-slate-600" style={{ backgroundColor: '#f8fafc', padding: '2px 10px', borderRadius: 999 }}>
                              ×{log.visit_count ?? 1} زيارة
                            </span>
                            <span className="text-xs text-slate-600 font-semibold">
                              {log.visit_from_date || log.visit_to_date
                                ? `من ${fmtDate(log.visit_from_date)} إلى ${fmtDate(log.visit_to_date)}`
                                : fmtDate(log.cleaned_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}

                {/* Footer */}
                <div className="text-center border-t border-slate-200 pt-3">
                  <p className="text-[11px] text-slate-400 font-semibold">الشبح — نظام إدارة العقارات</p>
                  <p className="text-[10px] text-slate-300 mt-0.5">تم إنشاء التقرير: {fullDate}</p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button onClick={handleDownloadImage} disabled={generating} className="btn-secondary flex-1">
                {generating ? <Loader2 size={18} className="animate-spin" /> : <FileText size={18} />}
                صورة
              </button>
              <button onClick={handleDownloadPDF} disabled={generating} className="btn-secondary flex-1">
                {generating ? <Loader2 size={18} className="animate-spin" /> : <FileText size={18} />}
                تنزيل PDF
              </button>
              <button
                onClick={handleShareWhatsApp}
                disabled={generating}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-all disabled:opacity-50"
              >
                {generating ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />}
                مشاركة واتساب
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
