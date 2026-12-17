import { useState, useEffect, useCallback, useMemo } from 'react';
import { Wrench, Plus, Loader2, ArrowLeft, Trash2, Edit2, MapPin, MessageCircle, Phone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import { whatsappLink, sanitizePhone } from '@/lib/utils';
import type { Technician } from '@/types';
import { Modal } from '@/components/Modal';
import { startUndo } from '@/lib/undo';

export function Technicians() {
  const { setView } = useApp();
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Technician | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [locationId, setLocationId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('technicians')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (err) setError(err.message);
    else setTechnicians((data as Technician[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const onUndo = () => { load(); };
    window.addEventListener('app-undo-completed', onUndo);
    return () => window.removeEventListener('app-undo-completed', onUndo);
  }, [load]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setNotes('');
    setLocationId('');
    setModalOpen(true);
  };

  const openEdit = (tech: Technician) => {
    setEditing(tech);
    setName(tech.name);
    setPhone(tech.phone);
    setNotes(tech.notes ?? '');
    setLocationId(tech.location_id ?? '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !phone.trim()) return;
    setSaving(true);
    setError(null);
    const payload = {
      name: name.trim(),
      phone: phone.trim(),
      notes: notes.trim() || null,
      location_id: locationId || null,
    };
    let err: { message: string } | null = null;
    if (editing) {
      const result = await supabase.from('technicians').update(payload).eq('id', editing.id);
      err = result.error;
      if (!err) {
        const undo = startUndo('تعديل فني');
        undo.add({
          type: 'update',
          table: 'technicians',
          id: editing.id,
          old: {
            name: editing.name,
            phone: editing.phone,
            notes: editing.notes,
            location_id: editing.location_id,
          },
        });
        undo.commit();
      }
    } else {
      const result = await supabase.from('technicians').insert(payload).select('*').single();
      err = result.error;
      if (!err && result.data) {
        const undo = startUndo('إضافة فني');
        undo.add({ type: 'insert', table: 'technicians', id: result.data.id });
        undo.commit();
      }
    }
    setSaving(false);
    if (err) {
      setError(err.message);
      return;
    }
    setModalOpen(false);
    load();
  };

  const handleDelete = async (id: string) => {
    const technician = technicians.find((item) => item.id === id);
    if (!technician) return;
    const { error: err } = await supabase.from('technicians').delete().eq('id', id);
    if (err) {
      setError(err.message);
    } else {
      const undo = startUndo('حذف فني');
      undo.add({ type: 'delete', table: 'technicians', row: technician as unknown as Record<string, unknown> });
      undo.commit();
      load();
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<string, Technician[]>();
    for (const tech of technicians) {
      const key = tech.location_id ?? 'none';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(tech);
    }
    return map;
  }, [technicians]);

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button onClick={() => setView('schedule')} className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
            <ArrowLeft size={18} />
          </button>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Wrench size={22} className="text-amber-700" />
            الفنيون
          </h1>
        </div>
        <button onClick={openAdd} className="btn-primary">
          <Plus size={18} />
          <span>إضافة فني</span>
        </button>
      </div>

      {error && <p className="text-sm font-semibold text-red-500 text-center">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 size={28} className="animate-spin text-slate-400" />
        </div>
      ) : technicians.length === 0 ? (
        <div className="card p-12 text-center">
          <Wrench size={40} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
          <p className="text-sm text-slate-400 font-semibold">لا يوجد فنيون بعد — أضف أول فني</p>
        </div>
      ) : (
        <div className="space-y-5">
          {Array.from(grouped.entries()).map(([locId, techs]) => {
            return (
              <section key={locId}>
                <div className="flex items-center gap-2 mb-2 px-1">
                  <MapPin size={15} className="text-amber-700" />
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {locId === 'none' ? 'بدون منطقة' : <LocationName locationId={locId} />}
                  </h2>
                  <span className="text-[10px] font-bold text-slate-400">{techs.length} فني</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {techs.map((tech) => (
                    <div key={tech.id} className="card p-4 flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">{tech.name}</p>
                        <p className="text-xs text-slate-500 font-semibold mt-0.5" dir="ltr">{tech.phone}</p>
                        {tech.notes && <p className="text-[11px] text-slate-400 mt-1 truncate">{tech.notes}</p>}
                        <div className="flex gap-1.5 mt-2">
                          <a
                            href={whatsappLink(tech.phone)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-whatsapp text-white hover:opacity-90 transition-opacity"
                          >
                            <MessageCircle size={12} />
                            واتساب
                          </a>
                          <a
                            href={`tel:${sanitizePhone(tech.phone)}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-sky-100 text-sky-700 hover:bg-sky-200 dark:bg-sky-950/40 dark:text-sky-300 transition-colors"
                          >
                            <Phone size={12} />
                            اتصال
                          </a>
                        </div>
                      </div>
                      <div className="flex flex-col gap-0.5 shrink-0">
                        <button onClick={() => openEdit(tech)} className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 transition-colors" title="تعديل">
                          <Edit2 size={14} />
                        </button>
                        <button onClick={() => handleDelete(tech.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors" title="حذف">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'تعديل فني' : 'إضافة فني'} size="sm">
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">الاسم</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="input" required />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">رقم الجوال</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" dir="ltr" placeholder="+966 5x xxx xxxx" required />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">المنطقة</label>
            <LocationSelect value={locationId} onChange={setLocationId} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">ملاحظات (اختياري)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="input" rows={2} />
          </div>
          <div className="flex gap-2 pt-1">
            <button onClick={() => setModalOpen(false)} className="btn-secondary flex-1">إلغاء</button>
            <button onClick={handleSave} disabled={saving || !name.trim() || !phone.trim()} className="btn-primary flex-1">
              {saving ? <Loader2 size={16} className="animate-spin" /> : editing ? 'حفظ' : 'إضافة'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function LocationName({ locationId }: { locationId: string }) {
  const { data } = useApp();
  return <>{data.locations.find((l) => l.id === locationId)?.name ?? 'بدون منطقة'}</>;
}

function LocationSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data } = useApp();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="input w-full">
      <option value="">بدون منطقة</option>
      {data.locations.map((loc) => (
        <option key={loc.id} value={loc.id}>{loc.name}</option>
      ))}
    </select>
  );
}
