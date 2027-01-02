import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AdminWorkspaceShell } from "@/components/admin/admin-workspace-shell";
import { prepareCancellationRefund, dispatchCancellationRefund, reconcileCancellationRefund, prepareFailedRefundRetry, dispatchLatePaymentRefund } from "@/app/actions/admin-finance";

const money = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n / 100);

export default async function AdminCancellations({ searchParams }: { searchParams: Promise<{ error?: string; prepared?: string; dispatched?: string; reconciled?: string; retryPrepared?: string; lateRefundDispatched?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const [{ data: requests, error: requestError }, { data: operations, error: operationError }, { data: attemptHistory, error: historyError }, { data: lateCandidates, error: lateCandidateError }] = await Promise.all([
    supabase.from("booking_cancellation_requests")
      .select("id,booking_id,hotel_id,reason,status,partner_note,created_at")
      .in("status", ["requested", "under_review", "approved_pending_refund", "rejected", "completed"])
      .order("created_at", { ascending: false }).limit(100),
    supabase.rpc("admin_list_refund_operations"),
    supabase.rpc("admin_list_refund_attempt_history"),
    supabase.rpc("admin_list_late_payment_refund_candidates"),
  ]);

  const bookingIds = [...new Set((requests ?? []).map(r => r.booking_id))];
  const hotelIds = [...new Set((requests ?? []).map(r => r.hotel_id))];
  const [{ data: bookings }, { data: hotels }] = await Promise.all([
    bookingIds.length ? supabase.from("bookings").select("id,booking_code,guest_name,status,total_amount_paise").in("id", bookingIds) : Promise.resolve({ data: [] }),
    hotelIds.length ? supabase.from("hotels").select("id,name").in("id", hotelIds) : Promise.resolve({ data: [] }),
  ]);

  return <AdminWorkspaceShell active="/admin/cancellations">

      <div className="partner-heading"><div><p className="auth-kicker">SUPER ADMIN · CUSTOMER CANCELLATIONS</p><h1>Cancellation & refund desk</h1><p>Review partner decisions and prepare eligible captured-payment refunds.</p></div><Link className="text-link" href="/admin/control-center">← Control center</Link></div>
      {params.error && <p className="auth-error">{params.error}</p>}
      {params.prepared && <p className="auth-success">Refund operation prepared. Dispatch it to Razorpay from the operations list below.</p>}
      {params.dispatched && <p className="auth-success">Refund dispatch request sent to Razorpay. Final completion is confirmed only by the signed provider webhook or reconciliation.</p> }
      {params.reconciled && <p className="auth-success">Razorpay status checked: {params.reconciled}. The operations list has been refreshed.</p>}
      {params.retryPrepared && <p className="auth-success">A fresh retry key has been prepared. Send the new refund request from the operations list.</p>}\n      {params.lateRefundDispatched && <p className="auth-success">Late-payment refund request sent. Final completion is confirmed only by Razorpay webhook or reconciliation.</p>}
      {requestError && <p className="auth-error">Cancellation requests could not be loaded.</p>}
      <section className="partner-panel">
        <div className="panel-heading"><div><h2>Cancellation requests ({requests?.length ?? 0})</h2><p>Only partner-reviewed requests can be prepared for a refund. This action does not itself send a refund to Razorpay.</p></div></div>
        <div className="partner-list">
          {(requests ?? []).map(r => {
            const booking = (bookings ?? []).find(b => b.id === r.booking_id);
            const hotel = (hotels ?? []).find(h => h.id === r.hotel_id);
            return <article className="partner-list-row" key={r.id}>
              <div><strong>{booking?.booking_code ?? "Booking reference unavailable"} · {hotel?.name ?? "Hotel"}</strong>
                <small>{booking?.guest_name ?? "Guest"} · Booking: {booking?.status ?? "unknown"}</small>
                <small>Reason: {r.reason}</small>
                {r.partner_note && <small>Partner note: {r.partner_note}</small>}
                <small>Received: {new Date(r.created_at).toLocaleString("en-IN")}</small>
              </div>
              <div className="booking-ops">
                <span className={"booking-status booking-" + r.status}>{r.status.replace(/_/g, " ")}</span>
                {r.status === "under_review" && <form action={prepareCancellationRefund}>
                  <input type="hidden" name="request_id" value={r.id}/>
                  <button type="submit">Approve & prepare refund</button>
                </form>}
              </div>
            </article>;
          })}
          {!requests?.length && <p className="empty-note">No cancellation requests found.</p>}
        </div>
      </section>
      <section className="partner-panel" style={{ marginTop: 16 }}>
        <div className="panel-heading"><div><h2>Late captured payments ({lateCandidates?.length ?? 0})</h2><p>Payments captured after booking hold expiry. Global Super Admin approval is required before dispatch.</p></div></div>
        {lateCandidateError && <p className="auth-error">Late-payment recovery queue could not be loaded.</p>}
        <div className="partner-list">
          {(lateCandidates ?? []).map((item: {payment_attempt_id:string;booking_code:string;hotel_name:string;provider_payment_id:string;amount_paise:number;currency:string;captured_at:string|null;booking_status:string;existing_refund_operation_id:string|null}) =>
            <article className="partner-list-row" key={item.payment_attempt_id}>
              <div><strong>{item.booking_code} · {item.hotel_name}</strong><small>Payment: {item.provider_payment_id}</small><small>Booking status: {item.booking_status.replace(/_/g, " ")}</small><small>Captured: {item.captured_at ? new Date(item.captured_at).toLocaleString("en-IN") : "Time unavailable"}</small></div>
              <div className="booking-ops"><strong>{money(Number(item.amount_paise))}</strong>
                {item.existing_refund_operation_id ? <span className="booking-status booking-hold">Recovery operation already created</span> : <form action={dispatchLatePaymentRefund}><input type="hidden" name="payment_attempt_id" value={item.payment_attempt_id}/><button type="submit">Approve & send late refund</button></form>}
              </div>
            </article>
          )}
          {!lateCandidates?.length && !lateCandidateError && <p className="empty-note">No late captured payments awaiting recovery.</p>}
        </div>
      </section>
      <section className="partner-panel" style={{ marginTop: 16 }}>
        <div className="panel-heading"><div><h2>Refund operations ({operations?.length ?? 0})</h2><p>Provider payment and refund references. Partial or failed refunds require manual reconciliation.</p></div></div>
        {operationError && <p className="auth-error">Refund operations could not be loaded.</p>}
        <div className="partner-list">
          {(operations ?? []).map((op: {id:string;payment_attempt_id:string;booking_code:string;hotel_name:string;provider_payment_id:string;provider_refund_id:string|null;amount_paise:number;currency:string;status:string;cancellation_status:string;cancellation_reason:string;cancellation_request_id:string|null}) =>
            <article className="partner-list-row" key={op.id}>
              <div><strong>{op.booking_code} · {op.hotel_name}</strong><small>Payment: {op.provider_payment_id}</small><small>Refund: {op.provider_refund_id ?? "Not confirmed by provider"}</small><small>Request: {op.cancellation_status.replace(/_/g, " ")} · {op.cancellation_reason}</small></div>
              <div className="booking-ops"><span className="booking-status booking-hold">{op.status.replace(/_/g, " ")}</span><strong>{money(Number(op.amount_paise))}</strong>{op.status === "initiated" && !op.provider_refund_id && op.cancellation_request_id && op.cancellation_status === "approved_pending_refund" && <form action={dispatchCancellationRefund}><input type="hidden" name="request_id" value={op.cancellation_request_id}/><button type="submit">Send refund to Razorpay</button></form>}\n                {op.status === "initiated" && !op.provider_refund_id && !op.cancellation_request_id && <form action={dispatchLatePaymentRefund}><input type="hidden" name="payment_attempt_id" value={op.payment_attempt_id}/><button type="submit">Send late refund retry to Razorpay</button></form>}
                {op.status === "initiated" && op.provider_refund_id && <form action={reconcileCancellationRefund}><input type="hidden" name="refund_operation_id" value={op.id}/><button type="submit">Check Razorpay status</button></form>}
                {op.status === "failed" && op.provider_refund_id && <form action={prepareFailedRefundRetry}><input type="hidden" name="refund_operation_id" value={op.id}/><button type="submit">Prepare safe retry</button></form>}</div>
            </article>
          )}
          {!operations?.length && !operationError && <p className="empty-note">No refund operations have been prepared.</p>}
        </div>
      </section>
      <section className="partner-panel" style={{ marginTop: 16 }}>
        <div className="panel-heading"><div><h2>Previous refund attempts ({attemptHistory?.length ?? 0})</h2><p>Immutable provider references and idempotency keys retained from failed attempts. Current retry state remains in the operations list above.</p></div></div>
        {historyError && <p className="auth-error">Refund attempt history could not be loaded.</p>}
        <div className="partner-list">
          {(attemptHistory ?? []).map((attempt: {id:string;refund_operation_id:string;provider_refund_id:string;idempotency_key:string;amount_paise:number;status:string;recorded_at:string;booking_code:string;hotel_name:string}) =>
            <article className="partner-list-row" key={attempt.id}>
              <div><strong>{attempt.booking_code} · {attempt.hotel_name}</strong><small>Previous Razorpay refund: {attempt.provider_refund_id}</small><small>Idempotency key: {attempt.idempotency_key}</small><small>Recorded: {new Date(attempt.recorded_at).toLocaleString("en-IN")}</small></div>
              <div className="booking-ops"><span className="booking-status booking-failed">{attempt.status.replace(/_/g, " ")}</span><strong>{money(Number(attempt.amount_paise))}</strong></div>
            </article>
          )}
          {!attemptHistory?.length && !historyError && <p className="empty-note">No previous retry attempts have been recorded.</p>}
        </div>
      </section>
    
  </AdminWorkspaceShell>;
}
