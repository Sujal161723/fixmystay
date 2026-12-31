import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { hmacSha256, safeEqual, isValidPaymentEvent, isValidProcessedRefund } from "./security.ts";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "https://fixmystay.in",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-razorpay-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function hex(bytes: ArrayBuffer) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(secret: string, value: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = new URL(req.url);
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const keyId = Deno.env.get("RAZORPAY_KEY_ID");
  const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
  const webhookSecret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");

  if (url.pathname.endsWith("/verify")) {
    if (!keyId || !keySecret) return json({ error: "Razorpay is not configured" }, 503);
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\\s+/i, "");
    if (!token) return json({ error: "Sign in required" }, 401);
    const userClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: "Bearer " + token } } });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Invalid session" }, 401);
    let body: any;
    try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const orderId = String(body.razorpay_order_id ?? "");
    const paymentId = String(body.razorpay_payment_id ?? "");
    const signature = String(body.razorpay_signature ?? "");
    if (!/^order_[A-Za-z0-9]+$/.test(orderId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^[a-f0-9]{64}$/i.test(signature)) return json({ error: "Invalid payment verification details" }, 400);
    const expected = await hmacSha256(keySecret, orderId + "|" + paymentId);
    if (!safeEqual(signature.toLowerCase(), expected.toLowerCase())) return json({ error: "Invalid payment signature" }, 401);
    const paymentResponse = await fetch("https://api.razorpay.com/v1/payments/" + paymentId, { headers: { Authorization: "Basic " + btoa(keyId + ":" + keySecret) } });
    const payment = await paymentResponse.json();
    if (!paymentResponse.ok || payment.order_id !== orderId || payment.status !== "captured") return json({ error: "Payment is not yet captured. Booking remains unconfirmed." }, 409);
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.rpc("webhook_confirm_razorpay_payment", { p_order_id: orderId, p_payment_id: paymentId, p_amount_paise: payment.amount, p_currency: payment.currency });
    if (error) return json({ error: "Payment reconciliation failed" }, 500);
    return json({ verified: true, booking_payment_status: data });
  }
  if (url.pathname.endsWith("/webhook")) {
    if (!webhookSecret) return json({ error: "Webhook is not configured" }, 503);
    const raw = await req.text();
    const supplied = req.headers.get("x-razorpay-signature") ?? "";
    const expected = await hmacSha256(webhookSecret, raw);
    if (!safeEqual(supplied, expected)) return json({ error: "Invalid webhook signature" }, 401);
    let event: any;
    try { event = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    if (event.event === "refund.processed") {
      const refund = event.payload?.refund?.entity;
      if (!isValidProcessedRefund(refund)) {
        return json({ error: "Malformed processed refund event" }, 400);
      }
      const eventId = req.headers.get("x-razorpay-event-id") ?? "";
      if (!eventId) return json({ error: "Missing Razorpay event id" }, 400);
      const { data, error } = await admin.rpc("webhook_mark_razorpay_refund_processed", {
        p_payment_id: refund.payment_id, p_refund_id: refund.id,
        p_refund_amount_paise: refund.amount, p_event_id: eventId,
      });
      if (error) return json({ error: "Refund reconciliation failed" }, 500);
      return json({ received: true, refund_status: data });
    }
    if (!["payment.captured", "payment.failed"].includes(event.event)) return json({ received: true, ignored: true });
    const payment = event.payload?.payment?.entity;
    const expectedStatus = event.event === "payment.captured" ? "captured" : "failed";
    if (!isValidPaymentEvent(event.event, payment)) return json({ error: "Malformed payment event" }, 400);
    const eventId = req.headers.get("x-razorpay-event-id") ?? "";
    if (expectedStatus === "failed" && !eventId) return json({ error: "Missing Razorpay event id" }, 400);
    const rpcName = expectedStatus === "captured" ? "webhook_confirm_razorpay_payment" : "webhook_mark_razorpay_payment_failed";
    const rpcArgs = {
      p_order_id: payment.order_id, p_payment_id: payment.id,
      p_amount_paise: payment.amount, p_currency: payment.currency,
      ...(expectedStatus === "failed" ? { p_event_id: eventId } : {}),
    };
    const { data, error } = await admin.rpc(rpcName, rpcArgs);
    if (error) return json({ error: "Payment reconciliation failed" }, 500);
    return json({ received: true, booking_payment_status: data });
  }

  if (!keyId || !keySecret) return json({ error: "Razorpay is not configured. Add server-side Razorpay keys." }, 503);
  const authHeader = req.headers.get("authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in required" }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (userError || !userData.user) return json({ error: "Invalid session" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const bookingId = String(body.booking_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return json({ error: "Invalid booking" }, 400);

  const { data: rows, error: bookingError } = await userClient.rpc("customer_prepare_razorpay_payment", { p_booking_id: bookingId });
  const booking = rows?.[0];
  if (bookingError || !booking) return json({ error: bookingError?.message ?? "Booking is not payable" }, 400);

  let orderId = booking.existing_order_id as string | null;
  if (!orderId) {
  const orderResponse = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { "Authorization": "Basic " + btoa(`${keyId}:${keySecret}`), "Content-Type": "application/json" },
    body: JSON.stringify({
      amount: booking.amount_paise, currency: booking.currency,
      receipt: booking.booking_code,
      notes: { booking_id: booking.booking_id, booking_code: booking.booking_code, customer_user_id: userData.user.id },
    }),
  });
  const order = await orderResponse.json();
  if (!orderResponse.ok || !order.id) return json({ error: "Could not create payment order" }, 502);
  orderId = order.id;
  const { error: attachError } = await admin.rpc("customer_attach_razorpay_order", {
    p_booking_id: booking.booking_id, p_customer_user_id: userData.user.id, p_order_id: orderId,
    p_amount_paise: booking.amount_paise, p_currency: booking.currency,
  });
  if (attachError) return json({ error: "Could not safely attach payment order. Please retry." }, 409);
  }
  return json({
    key_id: keyId, order_id: orderId, amount: booking.amount_paise,
    currency: booking.currency, booking_code: booking.booking_code,
    customer: { name: booking.customer_name, email: booking.customer_email, contact: booking.customer_phone },
  });
});
