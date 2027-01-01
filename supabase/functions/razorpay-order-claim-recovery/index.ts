import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "https://fixmystay.in",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const keyId = Deno.env.get("RAZORPAY_KEY_ID");
  const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Supabase server configuration is incomplete" }, 503);
  if (!keyId || !keySecret) return json({ error: "Razorpay server credentials are not configured" }, 503);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in required" }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Invalid session" }, 401);

  let body: Record<string, unknown>;
  try { body = record(await req.json()); } catch { return json({ error: "Invalid JSON" }, 400); }
  const bookingId = String(body.booking_id ?? "");
  const action = String(body.action ?? "inspect");
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return json({ error: "Invalid booking id" }, 400);
  if (!["inspect", "release_if_absent"].includes(action)) return json({ error: "Unsupported recovery action" }, 400);

  // This SECURITY DEFINER RPC is the authorization gate; it returns only claims visible to a Super Admin.
  const { data: visibleClaims, error: accessError } = await userClient.rpc("admin_list_stuck_razorpay_order_claims");
  if (accessError) return json({ error: "Super Admin access required" }, 403);
  const visible = Array.isArray(visibleClaims) && visibleClaims.some((row) => row.booking_id === bookingId);
  if (!visible) return json({ error: "Stuck claim not found, is too new, or access denied" }, 404);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: claim, error: claimError } = await admin
    .from("razorpay_order_creation_claims")
    .select("booking_id,customer_user_id,claim_token,created_at")
    .eq("booking_id", bookingId)
    .maybeSingle();
  if (claimError || !claim) return json({ error: "Claim was already resolved or is unavailable" }, 404);
  const ageMs = Date.now() - new Date(claim.created_at).getTime();
  if (!Number.isFinite(ageMs) || ageMs < 5 * 60 * 1000) return json({ error: "Claim must be at least five minutes old before recovery" }, 409);

  const { data: booking, error: bookingError } = await admin
    .from("bookings")
    .select("id,booking_code,customer_user_id,total_amount_paise,currency,status,hold_expires_at")
    .eq("id", bookingId)
    .maybeSingle();
  if (bookingError || !booking) return json({ error: "Booking record could not be loaded" }, 404);
  if (booking.customer_user_id !== claim.customer_user_id) return json({ error: "Claim owner does not match booking owner" }, 409);

  const from = Math.max(0, Math.floor(new Date(claim.created_at).getTime() / 1000) - 120);
  const to = Math.floor(Date.now() / 1000);
  const providerUrl = new URL("https://api.razorpay.com/v1/orders");
  providerUrl.searchParams.set("receipt", booking.booking_code);
  providerUrl.searchParams.set("from", String(from));
  providerUrl.searchParams.set("to", String(to));
  providerUrl.searchParams.set("count", "100");
  providerUrl.searchParams.append("expand[]", "payments");
  let providerResponse: Response;
  try {
    providerResponse = await fetch(providerUrl, {
      headers: { Authorization: "Basic " + btoa(keyId + ":" + keySecret), Accept: "application/json" },
    });
  } catch {
    return json({ error: "Razorpay could not be reached. Claim was not changed." }, 502);
  }
  const providerPayload = record(await providerResponse.json().catch(() => ({})));
  if (!providerResponse.ok || !Array.isArray(providerPayload.items)) {
    return json({ error: String(record(providerPayload.error).description ?? "Razorpay order lookup failed. Claim was not changed.") }, 502);
  }

  const receiptMatches = (providerPayload.items as unknown[]).map(record)
    .filter((order) => order.receipt === booking.booking_code);
  const exactMatches = receiptMatches.filter((order) =>
    order.amount === Number(booking.total_amount_paise) &&
    String(order.currency).toUpperCase() === String(booking.currency).toUpperCase() &&
    record(order.notes).booking_id === booking.id &&
    record(order.notes).customer_user_id === claim.customer_user_id
  );

  if (receiptMatches.length > 1 || (receiptMatches.length > 0 && exactMatches.length !== 1)) {
    await admin.from("razorpay_order_claim_recovery_events").insert({
      booking_id: bookingId, action: "manual_review_required",
      provider_match_count: receiptMatches.length,
      details: { reason: "Receipt matched but provider metadata or amount was ambiguous" },
      performed_by: userData.user.id,
    });
    return json({ status: "manual_review", message: "Razorpay returned ambiguous order data. Claim retained; investigate in Razorpay Dashboard.", provider_matches: receiptMatches.length }, 409);
  }

  if (exactMatches.length === 1) {
    const order = exactMatches[0];
    const orderId = String(order.id ?? "");
    if (!/^order_[A-Za-z0-9]+$/.test(orderId)) return json({ error: "Provider order id is malformed. Claim retained." }, 409);
    if (order.status === "paid") {
      const paymentCollection = record(order.payments);
      const payments = Array.isArray(paymentCollection.items) ? paymentCollection.items.map(record) : [];
      const captured = payments.find((payment) =>
        payment.status === "captured" && payment.order_id === orderId &&
        payment.amount === Number(booking.total_amount_paise) &&
        String(payment.currency).toUpperCase() === String(booking.currency).toUpperCase()
      );
      if (!captured) {
        await admin.from("razorpay_order_claim_recovery_events").insert({
          booking_id: bookingId, action: "manual_review_required", provider_order_id: orderId,
          provider_status: String(order.status), provider_match_count: 1,
          details: { reason: "Provider order is paid but no matching captured payment was returned" },
          performed_by: userData.user.id,
        });
        return json({ status: "manual_review", provider_order_id: orderId, message: "Razorpay reports a paid order but no matching captured payment was returned. Claim retained for manual review." }, 409);
      }
    }

    if (booking.status !== "hold" || !booking.hold_expires_at || new Date(booking.hold_expires_at).getTime() <= Date.now()) {
      await admin.from("razorpay_order_claim_recovery_events").insert({
        booking_id: bookingId, action: "manual_review_required", provider_order_id: orderId,
        provider_status: String(order.status), provider_match_count: 1,
        details: { reason: "Matching provider order exists but booking hold is no longer payable" },
        performed_by: userData.user.id,
      });
      return json({ status: "manual_review", provider_order_id: orderId, message: "Matching Razorpay order found, but the booking hold has expired or closed. Claim retained; manual finance review is required." }, 409);
    }

    const { error: attachError } = await admin.rpc("customer_attach_razorpay_order", {
      p_booking_id: booking.id,
      p_customer_user_id: claim.customer_user_id,
      p_order_id: orderId,
      p_amount_paise: Number(booking.total_amount_paise),
      p_currency: String(booking.currency),
      p_claim_token: claim.claim_token,
    });
    if (attachError) return json({ error: "Provider order was found but could not be attached. Claim retained: " + attachError.message }, 409);

    let paymentReconciled = false;
    if (order.status === "paid") {
      const payment = record((record(order.payments).items as unknown[])[0]);
      const { error: paymentError } = await admin.rpc("webhook_confirm_razorpay_payment", {
        p_order_id: orderId,
        p_payment_id: String(payment.id),
        p_amount_paise: Number(payment.amount),
        p_currency: String(payment.currency),
      });
      if (paymentError) {
        await admin.from("razorpay_order_claim_recovery_events").insert({
          booking_id: bookingId, action: "manual_review_required", provider_order_id: orderId,
          provider_status: String(order.status), provider_match_count: 1,
          details: { reason: "Order attached but captured payment webhook reconciliation failed" },
          performed_by: userData.user.id,
        });
        return json({ status: "attached_payment_reconciliation_pending", provider_order_id: orderId, message: "Order attached safely; captured payment reconciliation still needs review." }, 202);
      }
      paymentReconciled = true;
    }

    await admin.from("razorpay_order_claim_recovery_events").insert({
      booking_id: bookingId, action: "provider_order_attached", provider_order_id: orderId,
      provider_status: String(order.status), provider_match_count: 1,
      details: { payment_reconciled: paymentReconciled },
      performed_by: userData.user.id,
    });
    return json({ status: "attached", provider_order_id: orderId, provider_status: order.status, payment_reconciled: paymentReconciled, message: "Verified Razorpay order attached to the booking. Duplicate order creation remains blocked by the existing payment record." });
  }

  if (action === "inspect") {
    return json({ status: "provider_order_not_found", safe_to_release: true, message: "No Razorpay order with this receipt was found in the verified provider lookup. Run the separate release action to re-check and clear the stale claim." });
  }

  // The release button performs a fresh provider lookup immediately before deleting the claim.
  const { data: deleted, error: deleteError } = await admin
    .from("razorpay_order_creation_claims")
    .delete()
    .eq("booking_id", bookingId)
    .eq("claim_token", claim.claim_token)
    .select("booking_id");
  if (deleteError || !deleted?.length) return json({ error: "Claim changed before release; refresh the queue and investigate again." }, 409);
  await admin.from("razorpay_order_claim_recovery_events").insert({
    booking_id: bookingId, action: "claim_released", provider_match_count: 0,
    details: { reason: "Fresh Razorpay receipt lookup returned no matching order" },
    performed_by: userData.user.id,
  });
  return json({ status: "released", message: "Provider lookup returned no matching order and the stale claim was released. A new checkout attempt can now claim the booking." });
});
