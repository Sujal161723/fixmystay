import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { hmacSha256, isValidPaymentEvent, isValidProcessedRefund } from "./security.ts";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "https://fixmystay.in",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-razorpay-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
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


  if (url.pathname.endsWith("/reconcile-refund")) {
    if (!keyId || !keySecret) return json({ error: "Razorpay is not configured" }, 503);
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Sign in required" }, 401);
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Invalid session" }, 401);
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    let body: Record<string, unknown>;
    try { body = asRecord(await req.json()); } catch { return json({ error: "Invalid JSON" }, 400); }
    const operationId = String(body.refund_operation_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationId)) return json({ error: "Invalid refund operation" }, 400);
    const { data: rows, error: lookupError } = await userClient.rpc("admin_get_refund_operation", { p_refund_operation_id: operationId });
    const operation = Array.isArray(rows) ? rows[0] : null;
    if (lookupError || !operation) return json({ error: "Refund operation not found or access denied" }, 403);
    if (!operation.provider_refund_id) return json({ error: "Razorpay refund ID is not available yet. Wait for provider reference sync." }, 409);
    if (typeof operation.provider_refund_id !== "string" || !/^rfnd_[A-Za-z0-9]+$/.test(operation.provider_refund_id) || !Number.isSafeInteger(operation.amount_paise) || operation.amount_paise <= 0) return json({ error: "Stored refund details are invalid. Manual investigation required." }, 409);

    const providerResponse = await fetch("https://api.razorpay.com/v1/refunds/" + encodeURIComponent(operation.provider_refund_id), {
      headers: { Authorization: "Basic " + btoa(keyId + ":" + keySecret) },
    });
    const providerRefund = await providerResponse.json().catch(() => ({}));
    if (!providerResponse.ok) return json({ error: providerRefund.error?.description ?? "Could not retrieve refund from Razorpay" }, 502);
    if (providerRefund.payment_id !== operation.provider_payment_id || providerRefund.id !== operation.provider_refund_id || providerRefund.amount !== operation.amount_paise) {
      return json({ error: "Provider refund details do not match the stored payment and amount. Manual investigation required." }, 409);
    }

    if (providerRefund.status === "processed") {
      const { data, error } = await admin.rpc("webhook_mark_razorpay_refund_processed", {
        p_payment_id: providerRefund.payment_id, p_refund_id: providerRefund.id,
        p_refund_amount_paise: providerRefund.amount, p_event_id: "admin_reconcile_" + providerRefund.id,
      });
      if (error) return json({ error: "Processed refund reconciliation failed" }, 500);
      return json({ reconciled: true, provider_status: providerRefund.status, local_status: data });
    }
    if (providerRefund.status === "failed") {
      const { data, error } = await admin.rpc("webhook_mark_razorpay_refund_failed", {
        p_payment_id: providerRefund.payment_id, p_refund_id: providerRefund.id,
        p_event_id: "admin_reconcile_" + providerRefund.id,
        p_failure_reason: String(providerRefund.error_description ?? providerRefund.failure_reason ?? "Confirmed failed in Razorpay Dashboard"),
      });
      if (error) return json({ error: "Failed refund reconciliation failed" }, 500);
      return json({ reconciled: true, provider_status: providerRefund.status, local_status: data });
    }
    return json({ reconciled: false, provider_status: providerRefund.status, message: "Razorpay still reports this refund as pending. No local status was changed." }, 202);
  }

  if (url.pathname.endsWith("/refund")) {
    if (!keyId || !keySecret) return json({ error: "Razorpay is not configured" }, 503);
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Sign in required" }, 401);
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Invalid session" }, 401);
    let body: Record<string, unknown>;
    try { body = asRecord(await req.json()); } catch { return json({ error: "Invalid JSON" }, 400); }
    const requestId = String(body.cancellation_request_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) return json({ error: "Invalid cancellation request" }, 400);
    const { data: prepared, error: prepareError } = await userClient.rpc("admin_prepare_cancellation_refund", {
      p_cancellation_request_id: requestId,
    });
    const operation = Array.isArray(prepared) ? prepared[0] : prepared;
    if (prepareError || !operation) return json({ error: prepareError?.message ?? "Refund approval was not accepted" }, 403);
    if (typeof operation.provider_payment_id !== "string" || !/^pay_[A-Za-z0-9]+$/.test(operation.provider_payment_id) || typeof operation.idempotency_key !== "string" || operation.idempotency_key.length < 8 || !Number.isSafeInteger(operation.amount_paise) || operation.amount_paise <= 0) return json({ error: "Approved refund details are invalid. Manual investigation required." }, 409);
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const refundResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(operation.provider_payment_id)}/refund`, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(`${keyId}:${keySecret}`),
        "Content-Type": "application/json",
        "X-Refund-Idempotency": operation.idempotency_key,
      },
      body: JSON.stringify({ amount: operation.amount_paise, receipt: operation.idempotency_key, notes: { cancellation_request_id: requestId } }),
    });
    const refund = await refundResponse.json().catch(() => ({}));
    if (!refundResponse.ok) {
      if (refundResponse.status === 409) return json({ accepted: true, pending: true, message: "Refund request is already processing. Retry safely using the same request." }, 202);
      return json({ error: refund.error?.description ?? "Razorpay could not initiate the refund. The same request can be retried safely." }, 502);
    }
    if (refund.id) {
      const { error: saveError } = await admin.from("refund_operations").update({ provider_refund_id: refund.id, updated_at: new Date().toISOString() }).eq("id", operation.refund_operation_id);
      if (saveError) return json({ accepted: true, pending: true, message: "Razorpay accepted the refund; local reference sync is pending." }, 202);
    }
    return json({ accepted: true, pending: refund.status !== "processed", refund_status: refund.status ?? "pending" }, 202);
  }

  if (url.pathname.endsWith("/refund-late-payment")) {
    if (!keyId || !keySecret) return json({ error: "Razorpay is not configured" }, 503);
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Sign in required" }, 401);
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Invalid session" }, 401);
    let body: Record<string, unknown>;
    try { body = asRecord(await req.json()); } catch { return json({ error: "Invalid JSON" }, 400); }
    const attemptId = String(body.payment_attempt_id ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(attemptId)) return json({ error: "Invalid payment attempt" }, 400);
    const { data: prepared, error: prepareError } = await userClient.rpc("admin_prepare_late_payment_refund", {
      p_payment_attempt_id: attemptId,
    });
    const operation = Array.isArray(prepared) ? prepared[0] : prepared;
    if (prepareError || !operation) return json({ error: prepareError?.message ?? "Late payment refund approval was not accepted" }, 403);
    if (typeof operation.provider_payment_id !== "string" || !/^pay_[A-Za-z0-9]+$/.test(operation.provider_payment_id) || typeof operation.idempotency_key !== "string" || operation.idempotency_key.length < 8 || !Number.isSafeInteger(operation.amount_paise) || operation.amount_paise <= 0) return json({ error: "Approved late refund details are invalid. Manual investigation required." }, 409);
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const refundResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(operation.provider_payment_id)}/refund`, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(`${keyId}:${keySecret}`),
        "Content-Type": "application/json",
        "X-Refund-Idempotency": operation.idempotency_key,
      },
      body: JSON.stringify({ amount: operation.amount_paise, receipt: operation.idempotency_key, notes: { payment_attempt_id: attemptId, recovery_type: "late_capture" } }),
    });
    const refund = await refundResponse.json().catch(() => ({}));
    if (!refundResponse.ok) {
      if (refundResponse.status === 409) return json({ accepted: true, pending: true, message: "Refund request is already processing. Retry safely using the same request." }, 202);
      return json({ error: refund.error?.description ?? "Razorpay could not initiate the refund. The same request can be retried safely." }, 502);
    }
    if (refund.id) {
      const { error: saveError } = await admin.from("refund_operations").update({ provider_refund_id: refund.id, updated_at: new Date().toISOString() }).eq("id", operation.refund_operation_id);
      if (saveError) return json({ accepted: true, pending: true, message: "Razorpay accepted the refund; local reference sync is pending." }, 202);
    }
    return json({ accepted: true, pending: refund.status !== "processed", refund_status: refund.status ?? "pending" }, 202);
  }

  if (url.pathname.endsWith("/verify")) {
    if (!keyId || !keySecret) return json({ error: "Razorpay is not configured" }, 503);
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Sign in required" }, 401);
    const userClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: "Bearer " + token } } });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) return json({ error: "Invalid session" }, 401);
    let body: Record<string, unknown>;
    try { body = asRecord(await req.json()); } catch { return json({ error: "Invalid JSON" }, 400); }
    const orderId = String(body.razorpay_order_id ?? "");
    const paymentId = String(body.razorpay_payment_id ?? "");
    const signature = String(body.razorpay_signature ?? "");
    if (!/^order_[A-Za-z0-9]+$/.test(orderId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) || !/^[a-f0-9]{64}$/i.test(signature)) return json({ error: "Invalid payment verification details" }, 400);
    const { data: ownsOrder, error: ownershipError } = await userClient.rpc("customer_can_verify_razorpay_order", { p_order_id: orderId });
    if (ownershipError || ownsOrder !== true) return json({ error: "This payment order does not belong to your account." }, 403);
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
    let event: Record<string, unknown>;
    try { event = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    if (event.event === "refund.failed") {
      const refund = asRecord(asRecord(asRecord(event.payload).refund).entity);
      if (!refund || typeof refund.payment_id !== "string" || typeof refund.id !== "string" || refund.status !== "failed") {
        return json({ error: "Malformed failed refund event" }, 400);
      }
      const eventId = req.headers.get("x-razorpay-event-id") ?? "";
      if (!eventId) return json({ error: "Missing Razorpay event id" }, 400);
      const { data, error } = await admin.rpc("webhook_mark_razorpay_refund_failed", {
        p_payment_id: refund.payment_id,
        p_refund_id: refund.id,
        p_event_id: eventId,
        p_failure_reason: String(refund.error_description ?? refund.failure_reason ?? "Provider did not supply a reason"),
      });
      if (error) return json({ error: "Failed refund reconciliation failed" }, 500);
      return json({ received: true, refund_status: data });
    }
    if (event.event === "refund.processed") {
      const refund = asRecord(asRecord(asRecord(event.payload).refund).entity);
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
    if (!["payment.captured", "payment.failed"].includes(String(event.event ?? ""))) return json({ received: true, ignored: true });
    const payment = asRecord(asRecord(asRecord(event.payload).payment).entity);
    const expectedStatus = String(event.event) === "payment.captured" ? "captured" : "failed";
    if (!isValidPaymentEvent(String(event.event ?? ""), payment)) return json({ error: "Malformed payment event" }, 400);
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

  let body: Record<string, unknown>;
  try { body = asRecord(await req.json()); } catch { return json({ error: "Invalid JSON" }, 400); }
  const bookingId = String(body.booking_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return json({ error: "Invalid booking" }, 400);

  const { data: rows, error: bookingError } = await userClient.rpc("customer_claim_razorpay_order_creation", { p_booking_id: bookingId });
  const booking = Array.isArray(rows) ? rows[0] : null;
  if (bookingError || !booking) return json({ error: bookingError?.message ?? "Booking is not payable" }, 400);
  if (booking.creation_in_progress) {
    return json({ error: "Payment order creation is already in progress. Please retry shortly; do not start another payment." }, 409);
  }

  let orderId = booking.existing_order_id as string | null;
  if (!orderId) {
    const claimToken = booking.claim_token as string | null;
    if (!claimToken) return json({ error: "Payment order claim is missing. Please contact support before retrying." }, 409);

    let orderResponse: Response;
    try {
      orderResponse = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: { "Authorization": "Basic " + btoa(`${keyId}:${keySecret}`), "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: booking.amount_paise, currency: booking.currency,
          receipt: booking.booking_code,
          notes: { booking_id: booking.booking_id, booking_code: booking.booking_code, customer_user_id: userData.user.id },
        }),
      });
    } catch {
      // The provider may have created the order before the connection failed.
      // Keep the claim to prevent an unsafe duplicate retry.
      return json({ error: "Razorpay order result is uncertain. Duplicate creation has been blocked; support reconciliation is required." }, 202);
    }
    const order = await orderResponse.json().catch(() => ({}));
    if (!orderResponse.ok || !order.id) {
      // Only release for a definite client-side rejection. Timeouts, conflicts,
      // rate limits and server errors can have an ambiguous provider outcome.
      if (orderResponse.status >= 400 && orderResponse.status < 500 &&
          ![408, 409, 425, 429].includes(orderResponse.status)) {
        await admin.rpc("customer_release_razorpay_order_claim", {
          p_booking_id: booking.booking_id, p_claim_token: claimToken,
        });
      }
      return json({ error: "Could not safely confirm Razorpay order creation. Please contact support if this persists." }, 502);
    }
    orderId = order.id;
    const { error: attachError } = await admin.rpc("customer_attach_razorpay_order", {
      p_booking_id: booking.booking_id, p_customer_user_id: userData.user.id,
      p_order_id: orderId, p_amount_paise: booking.amount_paise,
      p_currency: booking.currency, p_claim_token: claimToken,
    });
    if (attachError) {
      // Do not release: Razorpay has confirmed an order, so a new order would
      // risk charging the customer twice. Leave the claim for reconciliation.
      return json({ error: "Razorpay order was created but could not be attached. Duplicate creation is blocked; support reconciliation is required." }, 202);
    }
  }
  return json({
    key_id: keyId, order_id: orderId, amount: booking.amount_paise,
    currency: booking.currency, booking_code: booking.booking_code,
    customer: { name: booking.customer_name, email: booking.customer_email, contact: booking.customer_phone },
  });
});
