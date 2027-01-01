import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) throw new Error("Server Auth secrets are not configured");

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return new Response(JSON.stringify({ error: "Sign in is required" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const userClient = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return new Response(JSON.stringify({ error: "Invalid session" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: actor, error: actorError } = await admin.from("user_roles").select("role,approval_status").eq("user_id", authData.user.id).maybeSingle();
    if (actorError || actor?.approval_status !== "approved" || !["owner", "manager"].includes(actor.role)) {
      return new Response(JSON.stringify({ error: "Only an approved CEO/Owner or Manager may invite employees" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const fullName = String(body.full_name ?? "").trim();
    const requestedRole = String(body.requested_role ?? "");
    if (!/^\S+@\S+\.\S+$/.test(email) || !fullName || fullName.length > 120) throw new Error("Enter a valid email and full name");
    if (!["billing_employee", "restocking_employee", "manager"].includes(requestedRole)) throw new Error("Invalid requested role");
    if (actor.role === "manager" && !["billing_employee", "restocking_employee"].includes(requestedRole)) throw new Error("Managers may invite only Billing and Restocking Employees");

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName, requested_role: requestedRole },
    });
    if (inviteError) throw inviteError;
    return new Response(JSON.stringify({ user_id: invited.user?.id, message: "Invitation sent. The employee must accept it and verify the email before approval." }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invitation failed";
    return new Response(JSON.stringify({ error: message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
