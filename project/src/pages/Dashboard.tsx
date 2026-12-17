import { useState, useEffect, useMemo } from 'react';
import { Home, TrendingUp, LogOut, Wrench, Plus, Settings, MapPin } from 'lucide-react';
import { BackupRestore } from '@/components/BackupRestore';
import type { Apartment, Location, Booking, ApartmentStatus } from '@/types';
import { isDepartureToday, getHijriDate, getGregorianDate } from '@/lib/utils';
import { ManageModal } from '@/components/ManageModal';
import { BookingModal } from '@/components/BookingModal';
import { useApp } from '@/context/AppContext';
import { useI18n } from '@/context/I18nContext';
import { ApartmentDetailModal } from '@/components/ApartmentDetailModal';

interface DashboardProps {
  apartments: Apartment[];
  locations: Location[];
  bookings: Booking[];
}

const STATUS_ORDER: Array<{ key: ApartmentStatus; label: string; dot: string; badgeBg: string }> = [
  { key: 'occupied',       label: 'مشغول',       dot: 'bg-emerald-500', badgeBg: 'bg-emerald-100 text-emerald-800' },
  { key: 'ready',          label: 'جاهز',        dot: 'bg-sky-500',     badgeBg: 'bg-sky-100 text-sky-800' },
  { key: 'not_ready',      label: 'غير جاهز',    dot: 'bg-slate-400',   badgeBg: 'bg-slate-100 text-slate-600' },
  { key: 'maintenance',    label: 'صيانة',       dot: 'bg-orange-500',  badgeBg: 'bg-orange-100 text-orange-800' },
];

export function Dashboard({ apartments, locations, bookings, ownerLabelById }: DashboardProps & { ownerLabelById?: Map<string, string> | null }) {
  const { triggerRefresh } = useApp();
  const { t } = useI18n();
  const [manageOpen, setManageOpen] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [now, setNow] = useState(new Date());
  const [detailApt, setDetailApt] = useState<Apartment | null>(null);

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 300000);
    return () => clearInterval(interval);
  }, []);

  const stats = useMemo(() => {
    const occupied = apartments.filter((a) => a.status === 'occupied');
    const ready = apartments.filter((a) => a.status === 'ready');
    const notReady = apartments.filter((a) => a.status === 'not_ready');
    const maintenance = apartments.filter((a) => a.status === 'maintenance');
    const occupancyRate = apartments.length > 0 ? Math.round((occupied.length / apartments.length) * 100) : 0;
    const departuresToday = apartments.filter((a) => a.current_booking && isDepartureToday(a.current_booking.check_out));
    return {
      total: apartments.length,
      occupied: occupied.length,
      ready: ready.length,
      notReady: notReady.length,
      maintenance: maintenance.length,
      occupancyRate,
      departuresToday: departuresToday.length,
    };
  }, [apartments]);

  const groupedByLocation = useMemo(() => {
    const map = new Map<string, { location: Location | null; apartments: Apartment[] }>();
    for (const loc of locations) map.set(loc.id, { location: loc, apartments: [] });
    const noLoc: Apartment[] = [];
    for (const apt of apartments) {
      if (apt.location_id && map.has(apt.location_id)) map.get(apt.location_id)!.apartments.push(apt);
      else noLoc.push(apt);
    }
    const result = Array.from(map.values());
    if (noLoc.length > 0) result.push({ location: null, apartments: noLoc });
    return result;
  }, [apartments, locations]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Spiritual Header */}
      <div className="card p-6 sm:p-8 text-center bg-gradient-to-b from-white to-slate-50 dark:from-slate-900 dark:to-slate-950">
        <p className="text-lg sm:text-xl font-bold text-slate-700 leading-relaxed" style={{ fontFamily: 'Cairo, serif' }}>
          {t('quran_verse')}
        </p>
      </div>

      {/* Dates */}
      <div className="card p-6 sm:p-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-6">
          <div className="text-center">
            <p className="text-xs text-slate-400 font-semibold mb-1">{t('hijri_date')}</p>
            <p className="text-sm sm:text-base font-bold text-slate-700 dark:text-slate-300">{getHijriDate(now)}</p>
          </div>
          <div className="text-center">
            <p className="text-xs text-slate-400 font-semibold mb-1">{t('gregorian_date')}</p>
            <p className="text-sm sm:text-base font-bold text-slate-700 dark:text-slate-300">{getGregorianDate(now)}</p>
          </div>
        </div>
      </div>

      {/* KPI Cards — single row */}
      <div className="grid grid-cols-4 gap-3 sm:gap-4">
        <KPICard icon={Home}    label={t('occupied')}         value={stats.occupied}       subValue={`${stats.total} ${t('total_apartments')}`} rate={stats.occupancyRate} color="emerald" />
        <KPICard icon={LogOut}  label={t('departures_today')} value={stats.departuresToday} highlight={stats.departuresToday > 0} color="red" />
        <KPICard icon={Wrench}  label={t('not_ready')}        value={stats.notReady}        color="gray" />
        <KPICard icon={Wrench}  label={t('maintenance')}      value={stats.maintenance}     color="orange" />
      </div>

      {/* Quick Actions */}
      <div className="flex gap-2 flex-wrap">
        <button onClick={() => setBookingOpen(true)} className="btn bg-whatsapp hover:bg-whatsapp-dark text-white shadow-sm">
          <Plus size={18} />
          {t('new_booking')}
        </button>
        <button onClick={() => setManageOpen(true)} className="btn-secondary">
          <Settings size={18} />
          {t('manage')}
        </button>
        <BackupRestore />
      </div>

      {/* Property Location Summary */}
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-3 flex items-center gap-2">
          <MapPin size={20} className="text-sky-600" />
          {t('property_summary')}
        </h2>
        <div className="space-y-5">
          {groupedByLocation.map(({ location, apartments: apts }) => (
            <div key={location?.id ?? 'no-loc'} className="card p-4">
              <h3 className="text-sm font-bold text-sky-800 dark:text-sky-300 mb-4 flex items-center gap-1.5">
                <MapPin size={14} className="text-sky-600 shrink-0" />
                {location?.name ?? 'بدون موقع'}
              </h3>
              <div className="space-y-3">
                {STATUS_ORDER.map(({ key, label, dot, badgeBg }) => {
                  const group = apts.filter((a) => a.status === key);
                  return (
                    <div key={key} className="flex items-start gap-3">
                      {/* Status label + count */}
                      <div className="flex items-center gap-2 w-28 shrink-0 pt-0.5">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dot}`} />
                        <span className="text-sm text-slate-600 dark:text-slate-400 font-semibold">{label}</span>
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100 ml-auto">{group.length}</span>
                      </div>
                      {/* Apartment chips */}
                      <div className="flex flex-wrap gap-1.5">
                        {group.length === 0 ? (
                          <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                        ) : (
                          group.map((apt) => (
                            <button
                              key={apt.id}
                              onClick={() => setDetailApt(apt)}
                              className={`text-xs font-bold px-2.5 py-1 rounded-lg transition-all hover:opacity-80 hover:shadow-sm ${badgeBg}`}
                              title={ownerLabelById?.get(apt.user_id) ?? undefined}
                            >
                              {apt.apt_number ?? apt.name}
                              {ownerLabelById?.has(apt.user_id) && (
                                <span className="ms-1 text-[9px] opacity-70">· {ownerLabelById.get(apt.user_id)}</span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <ManageModal isOpen={manageOpen} onClose={() => setManageOpen(false)} apartments={apartments} locations={locations} />
      <BookingModal isOpen={bookingOpen} onClose={() => { setBookingOpen(false); triggerRefresh(); }} apartment={null} apartments={apartments} locations={locations} bookings={bookings} />
      {detailApt && (
        <ApartmentDetailModal
          isOpen={!!detailApt}
          onClose={() => setDetailApt(null)}
          apartment={detailApt}
          apartments={apartments}
          locations={locations}
          bookings={bookings}
        />
      )}
    </div>
  );
}

function KPICard({ icon: Icon, label, value, subValue, rate, highlight, color }: {
  icon: typeof Home; label: string; value: number; subValue?: string; rate?: number; highlight?: boolean;
  color: 'emerald' | 'red' | 'gray' | 'orange';
}) {
  const colorMap = {
    emerald: 'text-emerald-600 bg-emerald-50',
    red: 'text-red-600 bg-red-50',
    gray: 'text-gray-600 bg-gray-100',
    orange: 'text-orange-600 bg-orange-50',
  };
  return (
    <div className={`card p-3 sm:p-5 ${highlight ? 'ring-2 ring-red-400 pulse-red' : ''}`}>
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0">
          <p className="text-[10px] sm:text-sm text-slate-400 font-medium leading-tight line-clamp-2 sm:truncate">{label}</p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 mt-1">{value}</p>
          {subValue && <p className="text-[10px] sm:text-xs text-slate-400 mt-0.5 leading-tight line-clamp-2 sm:truncate">{subValue}</p>}
        </div>
        <div className={`p-2 sm:p-2.5 rounded-xl shrink-0 ${colorMap[color]}`}>
          <Icon size={18} />
        </div>
      </div>
      {rate !== undefined && (
        <div className="mt-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <TrendingUp size={14} />
            نسبة الإشغال
          </div>
          <div className="mt-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-emerald-500 rounded-full transition-all duration-500" style={{ width: `${rate}%` }} />
          </div>
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mt-1">{rate}%</p>
        </div>
      )}
    </div>
  );
}
