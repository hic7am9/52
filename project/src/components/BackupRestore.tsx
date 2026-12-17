import { useState, useRef } from 'react';
import { Download, Upload, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/context/I18nContext';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import type { Apartment, Booking, GuestArchive, Location } from '@/types';
import { startUndo, type UndoGroup } from '@/lib/undo';

interface BackupData {
  version: number;
  exported_at: string;
  locations: Location[];
  apartments: Apartment[];
  bookings: Booking[];
  guests_archive: GuestArchive[];
  technicians?: Record<string, unknown>[];
  cleaning_logs?: Record<string, unknown>[];
  team_members?: Record<string, unknown>[];
}

export function BackupRestore() {
  const { t } = useI18n();
  const { triggerRefresh } = useApp();
  const { session } = useAuth();
  const [status, setStatus] = useState<'idle' | 'working' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const userId = session?.user?.id;

  const handleExport = async () => {
    setStatus('working');
    setMessage(t('backup_exporting'));
    try {
      const [locRes, aptRes, bookRes, archRes, techRes, cleanRes, teamRes] = await Promise.all([
        supabase.from('locations').select('*'),
        supabase.from('apartments').select('*'),
        supabase.from('bookings').select('*'),
        supabase.from('guests_archive').select('*'),
        supabase.from('technicians').select('*'),
        supabase.from('cleaning_logs').select('*'),
        supabase.from('team_members').select('*'),
      ]);

      if (locRes.error || aptRes.error || bookRes.error || archRes.error || techRes.error || cleanRes.error || teamRes.error) {
        throw new Error('fetch failed');
      }

      const backup: BackupData = {
        version: 2,
        exported_at: new Date().toISOString(),
        locations: locRes.data ?? [],
        apartments: aptRes.data ?? [],
        bookings: bookRes.data ?? [],
        guests_archive: archRes.data ?? [],
        technicians: techRes.data ?? [],
        cleaning_logs: cleanRes.data ?? [],
        team_members: teamRes.data ?? [],
      };

      const json = JSON.stringify(backup, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setStatus('success');
      setMessage(t('backup_success'));
      setTimeout(() => setStatus('idle'), 3000);
    } catch {
      setStatus('error');
      setMessage(t('backup_error'));
      setTimeout(() => setStatus('idle'), 3000);
    }
  };

  const handleImport = async (file: File) => {
    setStatus('working');
    setMessage(t('backup_importing'));
    let undo: UndoGroup | null = null;
    try {
      if (!userId) throw new Error('no authenticated user');

      const text = await file.text();
      const backup = JSON.parse(text) as BackupData;

      const locations = backup.locations ?? [];
      const apartments = backup.apartments ?? [];
      const bookings = backup.bookings ?? [];
      const totalRows = locations.length + apartments.length + bookings.length
        + (backup.guests_archive?.length ?? 0)
        + (backup.technicians?.length ?? 0)
        + (backup.cleaning_logs?.length ?? 0)
        + (backup.team_members?.length ?? 0);
      if (totalRows === 0) {
        throw new Error('invalid backup file');
      }

      const uid = userId;

      undo = startUndo('استيراد نسخة احتياطية');

      // Locations: insert fresh with new ids, keyed by name to remap later
      const insertedLocations = new Map<string, string>(); // oldId -> newId
      const existingLocs = await supabase.from('locations').select('id, name');
      const existingLocByName = new Map<string, string>();
      for (const el of existingLocs.data ?? []) existingLocByName.set(el.name, el.id);

      for (const loc of locations) {
        const existingId = existingLocByName.get(loc.name);
        if (existingId) {
          insertedLocations.set(loc.id, existingId);
          continue;
        }
        const { data, error } = await supabase.from('locations').insert({
          name: loc.name,
          display_order: loc.display_order ?? 0,
          user_id: uid,
        }).select('id').single();
        if (error) throw error;
        insertedLocations.set(loc.id, data.id);
        existingLocByName.set(loc.name, data.id);
        undo.add({ type: 'insert', table: 'locations', id: data.id });
      }

      // Apartments: insert fresh, remap location_id, drop stale fields
      const insertedApartments = new Map<string, string>(); // oldId -> newId
      const existingApts = await supabase.from('apartments').select('id, name');
      const existingAptByName = new Map<string, string>();
      for (const ea of existingApts.data ?? []) existingAptByName.set(ea.name, ea.id);

      for (const apt of apartments) {
        const existingId = existingAptByName.get(apt.name);
        if (existingId) {
          insertedApartments.set(apt.id, existingId);
          continue;
        }
        const { id: _i, user_id: _u, location_id, current_booking_id: _c, status: _s, created_at: _ca, updated_at: _ua, ...fields } = apt;
        const { data, error } = await supabase.from('apartments').insert({
          ...fields,
          location_id: location_id ? (insertedLocations.get(location_id) ?? null) : null,
          user_id: uid,
        }).select('id').single();
        if (error) throw error;
        insertedApartments.set(apt.id, data.id);
        existingAptByName.set(apt.name, data.id);
        undo.add({ type: 'insert', table: 'apartments', id: data.id });
      }

      // Bookings: insert in bulk, remap apartment_id, strip id/user_id
      const bookingsToInsert = bookings
        .map(({ id: _i, user_id: _u, apartment_id, created_at: _ca, ...rest }) => ({
          ...rest,
          guest_name: rest.guest_name ?? 'بدون اسم',
          source: rest.source ?? 'whatsapp',
          balance: rest.balance ?? 0,
          paid: rest.paid ?? true,
          apartment_id: apartment_id ? (insertedApartments.get(apartment_id) ?? null) : null,
          user_id: uid,
        }))
        .filter((b) => b.apartment_id !== null);

      if (bookingsToInsert.length > 0) {
        const { data, error } = await supabase.from('bookings').insert(bookingsToInsert).select('id');
        if (error) throw error;
        for (const row of data ?? []) {
          undo.add({ type: 'insert', table: 'bookings', id: row.id });
        }
      }

      // Guests archive: insert in bulk, remap apartment_id
      const archiveToInsert = (backup.guests_archive ?? [])
        .map(({ id: _i, user_id: _u, apartment_id, archived_at: _aa, ...rest }) => ({
          ...rest,
          apartment_id: apartment_id ? (insertedApartments.get(apartment_id) ?? null) : null,
          user_id: uid,
        }))
        .filter((row) => row.guest_name);

      if (archiveToInsert.length > 0) {
        const { data, error } = await supabase.from('guests_archive').insert(archiveToInsert).select('id');
        if (error) throw error;
        for (const row of data ?? []) {
          undo.add({ type: 'insert', table: 'guests_archive', id: row.id });
        }
      }

      // Technicians: remap location_id, reassign owner to current user
      const techsToInsert = (backup.technicians ?? []).map((row: Record<string, unknown>) => {
        const { id: _id, owner_id: _o, location_id, ...rest } = row;
        return {
          ...rest,
          name: rest.name ?? 'بدون اسم',
          phone: rest.phone ?? '',
          owner_id: uid,
          location_id: typeof location_id === 'string' ? (insertedLocations.get(location_id) ?? null) : null,
        };
      });
      if (techsToInsert.length > 0) {
        const { error } = await supabase.from('technicians').insert(techsToInsert);
        if (error) throw error;
      }

      // Cleaning logs: remap apartment_id, reassign cleaner/owner to current user
      const cleanLogsToInsert = (backup.cleaning_logs ?? [])
        .map((row: Record<string, unknown>) => {
          const { id: _id, apartment_id, cleaner_user_id: _c, owner_id: _o, ...rest } = row;
          return {
            ...rest,
            cleaner_user_id: uid,
            owner_id: uid,
            apartment_id: typeof apartment_id === 'string' ? (insertedApartments.get(apartment_id) ?? null) : null,
          };
        })
        .filter((row) => row.apartment_id !== null);
      if (cleanLogsToInsert.length > 0) {
        const { error } = await supabase.from('cleaning_logs').insert(cleanLogsToInsert);
        if (error) throw error;
      }

      // Team members: import ALL members (not just owned rows),
      // reassign owner to current user since old owner_id belongs to another account
      const existingMembers = await supabase.from('team_members').select('email').eq('owner_id', uid);
      const existingEmails = new Set((existingMembers.data ?? []).map((m) => m.email));
      const membersToInsert = (backup.team_members ?? [])
        .filter((row) => typeof row.email === 'string' && (row.email as string).length > 0)
        .filter((row) => !existingEmails.has(row.email as string))
        .map((row: Record<string, unknown>) => {
          const { id: _id, owner_id: _o, member_user_id: _m, created_at: _c, ...rest } = row;
          existingEmails.add(row.email as string);
          return {
            ...rest,
            role: rest.role === 'owner' || rest.role === 'host' || rest.role === 'cleaner' ? rest.role : 'host',
            owner_id: uid,
            member_user_id: null,
          };
        });
      if (membersToInsert.length > 0) {
        const { error } = await supabase.from('team_members').insert(membersToInsert);
        if (error) throw error;
      }

      undo.commit();
      triggerRefresh();
      setStatus('success');
      setMessage(t('backup_success'));
      setTimeout(() => setStatus('idle'), 3000);
    } catch (err) {
      undo?.commit();
      console.error('استيراد النسخة الاحتياطية فشل:', err);
      setStatus('error');
      setMessage(t('backup_error') + (err instanceof Error ? ` (${err.message})` : ''));
      setTimeout(() => setStatus('idle'), 6000);
    }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (confirm(t('backup_confirm_restore'))) {
        handleImport(file);
      }
    }
    e.target.value = '';
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        onClick={handleExport}
        disabled={status === 'working'}
        className="btn-secondary"
      >
        {status === 'working' ? (
          <Loader2 size={18} className="animate-spin" />
        ) : (
          <Download size={18} />
        )}
        {t('export_backup')}
      </button>

      <button
        onClick={() => fileInputRef.current?.click()}
        disabled={status === 'working'}
        className="btn-secondary"
      >
        <Upload size={18} />
        {t('import_backup')}
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={onFileChange}
        className="hidden"
      />

      {status === 'success' && (
        <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-600 animate-fade-in">
          <CheckCircle2 size={16} />
          {message}
        </div>
      )}

      {status === 'error' && (
        <div className="flex items-center gap-1.5 text-sm font-semibold text-red-500 animate-fade-in">
          <AlertCircle size={16} />
          {message}
        </div>
      )}
    </div>
  );
}
