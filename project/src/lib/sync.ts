export interface SyncConflictInfo {
  apartment_name: string;
  airbnb_check_in: string;
  airbnb_check_out: string;
  manual_guest_name: string;
  manual_check_in: string;
  manual_check_out: string;
}

export interface SyncResponse {
  message: string;
  conflicts: SyncConflictInfo[];
}

let inFlight: Promise<SyncResponse> | null = null;
let inFlightKey: string | null = null;

export async function syncAirbnbCalendar(apartmentId?: string): Promise<SyncResponse> {
  // Reuse the running request if the same sync is already in progress
  const key = apartmentId ?? 'all';
  if (inFlight && inFlightKey === key) return inFlight;

  const run = (async () => {
    try {
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sync-ical`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(apartmentId ? { apartment_id: apartmentId } : {}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        message: typeof data.message === 'string' ? data.message : 'تمت المزامنة',
        conflicts: Array.isArray(data.conflicts) ? data.conflicts : [],
      };
    } finally {
      if (inFlightKey === key) {
        inFlight = null;
        inFlightKey = null;
      }
    }
  })();

  inFlight = run;
  inFlightKey = key;
  return run;
}
