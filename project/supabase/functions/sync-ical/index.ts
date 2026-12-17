import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface SyncConflictInfo {
  apartment_name: string;
  airbnb_check_in: string;
  airbnb_check_out: string;
  manual_guest_name: string;
  manual_check_in: string;
  manual_check_out: string;
}

interface IcalEvent {
  uid: string;
  check_in: string;
  check_out: string;
  summary: string;
}

function unfoldIcalLines(raw: string): string[] {
  const lines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
  }
  return lines;
}

function parseIcalDate(value: string): string {
  const v = value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return v.slice(0, 10);
}

function parseIcalEvents(raw: string): IcalEvent[] {
  const lines = unfoldIcalLines(raw);
  const events: IcalEvent[] = [];
  let current: Partial<IcalEvent> | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "BEGIN:VEVENT") {
      current = { uid: "", check_in: "", check_out: "", summary: "" };
    } else if (trimmed === "END:VEVENT") {
      if (current && current.uid && current.check_in && current.check_out) {
        events.push({
          uid: current.uid,
          check_in: current.check_in,
          check_out: current.check_out,
          summary: current.summary || "حجز Airbnb",
        });
      }
      current = null;
    } else if (current) {
      const sep = trimmed.indexOf(":");
      if (sep === -1) continue;
      const key = trimmed.slice(0, sep).toUpperCase();
      const value = trimmed.slice(sep + 1);
      if (key.startsWith("UID")) {
        current.uid = value.trim();
      } else if (key.startsWith("DTSTART")) {
        current.check_in = parseIcalDate(value);
      } else if (key.startsWith("DTEND")) {
        current.check_out = parseIcalDate(value);
      } else if (key.startsWith("SUMMARY")) {
        current.summary = value.trim();
      }
    }
  }
  return events;
}

function overlaps(aIn: string, aOut: string, bIn: string, bOut: string): boolean {
  return aIn < bOut && aOut > bIn;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    let apartmentId: string | undefined;
    try {
      const body = await req.json();
      if (body && typeof body.apartment_id === "string" && body.apartment_id) {
        apartmentId = body.apartment_id;
      }
    } catch {
      // empty body means sync all
    }

    let query = supabase
      .from("apartments")
      .select("id, user_id, name, ical_url")
      .not("ical_url", "is", null);
    if (apartmentId) query = query.eq("id", apartmentId);

    const { data: apartments, error: aptsError } = await query;
    if (aptsError) return json({ error: aptsError.message }, 500);

    let added = 0;
    let updated = 0;
    let archivedCount = 0;
    let failed = 0;
    const conflicts: SyncConflictInfo[] = [];

    for (const apt of apartments ?? []) {
      if (!apt.ical_url) continue;

      const { data: existing, error: bookErr } = await supabase
        .from("bookings")
        .select("id, external_uid, check_in, check_out, archived, source, guest_name, sync_source")
        .eq("apartment_id", apt.id);
      if (bookErr) {
        failed++;
        continue;
      }

      const { data: deletedMarkers } = await supabase
        .from("deleted_bookings")
        .select("ical_uid")
        .eq("apartment_id", apt.id);
      const deletedUids = new Set((deletedMarkers ?? []).map((d) => d.ical_uid));

      const byUid = new Map<string, typeof existing>();
      for (const b of existing ?? []) {
        if (b.external_uid) byUid.set(b.external_uid, b);
      }

      const manualBookings = (existing ?? []).filter(
        (b) => b.source !== "airbnb" && !b.archived
      );

      let feed: Response;
      try {
        feed = await fetch(apt.ical_url, {
          headers: { Accept: "text/calendar" },
        });
      } catch {
        failed++;
        continue;
      }
      if (!feed.ok) {
        failed++;
        continue;
      }
      const feedText = await feed.text();
      const events = parseIcalEvents(feedText);
      const feedUids = new Set<string>();

      for (const ev of events) {
        if (deletedUids.has(ev.uid)) continue;
        feedUids.add(ev.uid);

        for (const mb of manualBookings) {
          if (overlaps(ev.check_in, ev.check_out, mb.check_in, mb.check_out)) {
            conflicts.push({
              apartment_name: apt.name,
              airbnb_check_in: ev.check_in,
              airbnb_check_out: ev.check_out,
              manual_guest_name: mb.guest_name,
              manual_check_in: mb.check_in,
              manual_check_out: mb.check_out,
            });
          }
        }

        const match = byUid.get(ev.uid);
        if (match) {
          if (match.check_in !== ev.check_in || match.check_out !== ev.check_out) {
            const { error } = await supabase
              .from("bookings")
              .update({
                check_in: ev.check_in,
                check_out: ev.check_out,
                archived: false,
              })
              .eq("id", match.id);
            if (!error) updated++;
          } else if (match.archived) {
            const { error } = await supabase
              .from("bookings")
              .update({ archived: false })
              .eq("id", match.id);
            if (!error) updated++;
          }
        } else {
          const { error } = await supabase.from("bookings").insert({
            user_id: apt.user_id,
            apartment_id: apt.id,
            guest_name: ev.summary,
            source: "airbnb",
            check_in: ev.check_in,
            check_out: ev.check_out,
            external_uid: ev.uid,
            sync_source: "airbnb",
            paid: true,
            balance: 0,
            archived: false,
          });
          if (!error) added++;
        }
      }

      for (const b of existing ?? []) {
        if (
          b.sync_source === "airbnb" &&
          b.external_uid &&
          !b.archived &&
          !feedUids.has(b.external_uid)
        ) {
          const { error } = await supabase
            .from("bookings")
            .update({ archived: true })
            .eq("id", b.id);
          if (!error) archivedCount++;
        }
      }
    }

    const parts: string[] = [];
    if (added > 0) parts.push(`أضيف ${added} حجز جديد`);
    if (updated > 0) parts.push(`حدّث ${updated} حجز`);
    if (archivedCount > 0) parts.push(`أرشف ${archivedCount} حجز`);
    if (failed > 0) parts.push(`فشل جلب ${failed} تقويم`);
    const message =
      parts.length > 0
        ? `تمت المزامنة: ${parts.join("، ")}`
        : "تمت المزامنة، لا تغييرات";

    return json({ message, conflicts });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "خطأ غير معروف" },
      500
    );
  }
});
