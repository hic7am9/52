import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface SendInvitePayload {
  to: string;
  inviteUrl: string;
  role: "host" | "cleaner";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const payload = (await req.json()) as SendInvitePayload;
    if (!payload?.to || !payload?.inviteUrl || !payload?.role) {
      return new Response(JSON.stringify({ error: "بيانات ناقصة" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.to)) {
      return new Response(JSON.stringify({ error: "بريد غير صالح" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    // Supabase's built-in invite email: delivers an "accept invitation" mail
    // from the project's sender. The link redirects back into the app with
    // our invite token so the app's banner + auto-accept flow still runs.
    const { data, error } = await admin.auth.admin.inviteUserByEmail(payload.to, {
      redirectTo: payload.inviteUrl,
    });

    if (error) {
      const alreadyRegistered =
        error.message.includes("already registered") ||
        error.message.includes("already been") ||
        (error as unknown as { code?: string }).code === "user_already_exists";

      if (alreadyRegistered) {
        return new Response(JSON.stringify({ success: true, existing: true }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      console.error("inviteUserByEmail failed:", error.message);
      return new Response(JSON.stringify({ error: "فشل إرسال البريد" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true, existing: false, userId: data.user?.id ?? null }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Unexpected error:", err instanceof Error ? err.message : err);
    return new Response(JSON.stringify({ error: "خطأ داخلي" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
