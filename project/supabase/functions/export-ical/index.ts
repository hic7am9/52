import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function esc(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icalDate(iso: string): string {
  return iso.replace(/-/g, "");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const apartmentId = url.searchParams.get("apartment_id");
    if (!apartmentId) {
      return new Response("Missing apartment_id", {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "text/plain" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const { data: apartment, error: aptError } = await supabase
      .from("apartments")
      .select("id, name")
      .eq("id", apartmentId)
      .maybeSingle();
    if (aptError || !apartment) {
      return new Response("Apartment not found", {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "text/plain" },
      });
    }

    const { data: bookings, error: bookError } = await supabase
      .from("bookings")
      .select("id, guest_name, check_in, check_out, source")
      .eq("apartment_id", apartmentId)
      .not("archived", "eq", true)
      .order("check_in");
    if (bookError) {
      return new Response("Query failed", {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "text/plain" },
      });
    }

    const now = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const lines: string[] = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Property Management//Bookings Export//AR",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${esc(apartment.name)}`,
    ];

    for (const b of bookings ?? []) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:booking-${b.id}@property-management`,
        `DTSTAMP:${now}`,
        `DTSTART;VALUE=DATE:${icalDate(b.check_in)}`,
        `DTEND;VALUE=DATE:${icalDate(b.check_out)}`,
        `SUMMARY:${esc(b.guest_name || "محجوز")}`,
        `DESCRIPTION:${esc(b.source || "")}`,
        "END:VEVENT"
      );
    }

    lines.push("END:VCALENDAR");

    return new Response(lines.join("\r\n"), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="bookings.ics"',
      },
    });
  } catch {
    return new Response("Internal error", {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "text/plain" },
    });
  }
});
