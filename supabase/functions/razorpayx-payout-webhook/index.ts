import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "https://fixmystay.in",
  "Access-Control-Allow-Headers": "content-type, x-razorpay-signature, x-razorpay-event-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
async function verifyRazorpayWebhookSignature(rawBody: Uint8Array, receivedSignature: string, secret: string): Promise<boolean> {
  if (!secret || !/^[a-f0-9]{64}$/i.test(receivedSignature)) return false;
  const signature = new Uint8Array(receivedSignature.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", key, signature, new Uint8Array(rawBody).buffer as ArrayBuffer);
}
function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("RAZORPAYX_PAYOUT_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceRoleKey) return reply({ error: "Webhook endpoint is not configured." }, 503);
  const eventId = req.headers.get("x-razorpay-event-id")?.trim() ?? "";
  const signature = req.headers.get("x-razorpay-signature")?.trim() ?? "";
  if (!eventId || eventId.length > 200) return reply({ error: "Missing or invalid Razorpay event ID." }, 400);
  const rawBody = new Uint8Array(await req.arrayBuffer());
  if (rawBody.length === 0 || rawBody.length > 1_000_000) return reply({ error: "Invalid webhook body size." }, 413);
  let valid = false;
  try {
    valid = await verifyRazorpayWebhookSignature(rawBody, signature, secret);
  } catch {
    return reply({ error: "Unable to validate webhook signature." }, 400);
  }
  if (!valid) return reply({ error: "Invalid Razorpay webhook signature." }, 401);
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return reply({ error: "Malformed webhook JSON." }, 400);
  }
  if (!isRecord(payload) || typeof payload.event !== "string") return reply({ error: "Invalid payout event payload." }, 400);
  const outer = isRecord(payload.payload) ? payload.payload : {};
  const payout = isRecord(outer.payout) ? outer.payout : {};
  const entity = isRecord(payout.entity) ? payout.entity : {};
  const details = isRecord(entity.status_details) ? entity.status_details : {};
  const safeEntity: Record<string, unknown> = {};
  for (const key of ["id", "reference_id", "status", "utr", "currency", "fund_account_id"] as const) {
    if (typeof entity[key] === "string") safeEntity[key] = entity[key];
  }
  // Razorpay sends payout amount as a JSON number; normalize it to a
  // decimal string for strict bigint comparison in the database function.
  if (typeof entity.amount === "number" && Number.isSafeInteger(entity.amount) && entity.amount > 0) {
    safeEntity.amount = String(entity.amount);
  } else if (typeof entity.amount === "string" && /^\d+$/.test(entity.amount)) {
    safeEntity.amount = entity.amount;
  }
  const safeDetails: Record<string, unknown> = {};
  for (const key of ["code", "reason", "description"] as const) {
    if (typeof details[key] === "string") safeDetails[key] = details[key];
  }
  if (Object.keys(safeDetails).length) safeEntity.status_details = safeDetails;
  const safePayload = { event: payload.event, payload: { payout: { entity: safeEntity } } };
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("razorpayx_process_payout_webhook", {
    p_event_id: eventId,
    p_event_name: payload.event,
    p_payload: safePayload,
  });
  if (error) {
    console.error("RazorpayX payout webhook persistence failed:", error.message);
    return reply({ error: "Webhook could not be durably processed. Razorpay may retry delivery." }, 500);
  }
  const result = Array.isArray(data) ? data[0] : data;
  return reply({ received: true, result: result?.result ?? "accepted" }, 200);
});
