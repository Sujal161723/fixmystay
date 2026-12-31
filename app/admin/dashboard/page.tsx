import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { createHotelByAdmin, updateHotelStatusByAdmin, approveCancellationAndIssueRefund, reconcileRefundOperation } from "@/app/actions/admin";

type Hotel = { id: string; name: string; city: string; address: string; status: string; created_at: string };
type RefundOperation = { id: string; booking_code: string; hotel_name: string; provider_payment_id: string; provider_refund_id: string | null; cancellation_reason: string; updated_at: string; status: string; amount_paise: number };

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ error?: string; created?: string; updated?: string; refund?: string; reconciled?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: roleRows } = await supabase.from("user_roles").select("role,hotel_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).limit(1);
  if (!roleRows?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const [{ data: hotelsData, error: hotelsError }, { data: bookingsData, error: bookingsError }, { data: paymentsData, error: paymentsError }, { data: cancellationData, error: cancellationError }, { data: refundData, error: refundError }] = await Promise.all([
    supabase.from("hotels").select("id,name,city,address,status,created_at").order("created_at", { ascending: false }),
    supabase.from("bookings").select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,hotel_id").order("created_at", { ascending: false }).limit(20),
    supabase.from("payment_attempts").select("id,booking_id,provider_order_id,provider_payment_id,amount_paise,currency,status,provider_refund_id,created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("booking_cancellation_requests").select("id,booking_id,hotel_id,reason,status,partner_note,created_at").order("created_at", { ascending: false }).limit(20),
    supabase.rpc("admin_list_refund_operations"),
  ]);
  const hotels = (hotelsData ?? []) as Hotel[];
  const bookings = bookingsData ?? [];
  const payments = paymentsData ?? [];
  const cancellations = cancellationData ?? [];
  const refunds = refundData ?? [];
  const pending = hotels.filter((h) => ["pending_review", "draft"].includes(h.status)).length;
  const approved = hotels.filter((h) => h.status === "approved").length;
  const suspended = hotels.filter((h) => h.status === "suspended").length;
  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
  const date = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  const hotelName = (id: string) => hotels.find((hotel) => hotel.id === id)?.name ?? "Property";

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><div><span className="partner-chip">SUPER ADMIN</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <div className="partner-heading"><div><p className="auth-kicker">RESTRICTED CONTROL CENTER</p><h1>Admin workspace</h1><p>Manage hotels, partner operations, bookings and payment visibility.</p></div><span className="status-pill approved">Super Admin verified</span></div>
      {params.error && <p className="auth-error">{params.error}</p>}
      {params.created && <p className="auth-success">Hotel created as draft. Add rooms and pricing before approving it.</p>}
      {params.updated && <p className="auth-success">Hotel status updated.</p>}{params.refund && <p className="auth-success">Refund request accepted. Final booking and cancellation status will update after Razorpay webhook confirmation.</p>}{params.reconciled && <p className="auth-success">Razorpay status checked: {params.reconciled}. Refresh the dashboard for updated records.</p>}
      {hotelsError && <p className="auth-error">Could not load hotels. Refresh and try again.</p>}
      <section className="partner-metrics">
        <article><strong>{hotels.length}</strong><span>Total hotels</span></article>
        <article><strong>{pending}</strong><span>Draft / pending review</span></article>
        <article><strong>{approved}</strong><span>Approved listings</span></article>
        <article><strong>{suspended}</strong><span>Suspended</span></article>
      </section>
      <div className="partner-grid">
        <section className="partner-panel">
          <div className="panel-heading"><p className="auth-kicker">HOTEL ONBOARDING</p><h2>Add a hotel</h2></div>
          <form className="partner-form" action={createHotelByAdmin}>
            <label>Hotel / property name<input name="name" minLength={3} maxLength={120} required placeholder="e.g. Central Residency"/></label>
            <label>Full address<textarea name="address" minLength={8} maxLength={500} required rows={3} placeholder="Building, street, area"/></label>
            <div className="form-two"><label>City<input name="city" required defaultValue="Nagpur"/></label><label>PIN code<input name="pincode" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="440001"/></label></div>
            <label>Description<textarea name="description" rows={3} maxLength={2000} placeholder="Short property description (optional)"/></label>
            <button type="submit">Create hotel as draft</button>
          </form>
          <p className="partner-footnote">New listings remain hidden from customers until rooms, rates and details are ready and you approve them. The current Super Admin is set as temporary owner.</p>
        </section>
        <section className="partner-panel">
          <div className="panel-heading"><p className="auth-kicker">OPERATIONS</p><h2>Connected modules</h2></div>
          <div className="partner-list">
            <div className="partner-list-row"><strong>Hotel profiles & verification</strong><span>Admin controlled</span></div>
            <div className="partner-list-row"><strong>Partner inventory & pricing</strong><span>Partner managed, admin supervised</span></div>
            <div className="partner-list-row"><strong>Customer bookings</strong><span>{bookings.length} recent records</span></div>
            <div className="partner-list-row"><strong>Payment attempts</strong><span>{payments.length} recent records</span></div>
          </div>
        </section>
      </div>
      <section className="partner-panel" style={{marginTop:16}}>
        <div className="panel-heading"><p className="auth-kicker">PROPERTY DIRECTORY</p><h2>All hotels</h2></div>
        {hotels.length === 0 ? <p className="empty-note">No hotels have been added yet. Use the form above to add your first real property.</p> : <div className="partner-list">
          {hotels.map((hotel) => <div className="partner-list-row" key={hotel.id} style={{alignItems:"flex-start",gap:16,flexWrap:"wrap"}}>
            <div style={{display:"grid",gap:5,flex:"1 1 220px"}}><strong>{hotel.name}</strong><span style={{textAlign:"left"}}>{hotel.address}, {hotel.city}</span><Link className="text-link" href={"/admin/hotels/"+hotel.id}>Manage rooms & pricing →</Link><small style={{color:"#7b857f"}}>Created {new Date(hotel.created_at).toLocaleDateString("en-IN")}</small></div>
            <div style={{display:"grid",gap:8,minWidth:190}}><span className={`status-pill ${hotel.status === "approved" ? "approved" : ""}`}>{hotel.status.replace("_"," ")}</span><form action={updateHotelStatusByAdmin} className="partner-form"><input type="hidden" name="hotel_id" value={hotel.id}/><select name="status" defaultValue={hotel.status}><option value="draft">Draft</option><option value="pending_review">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="suspended">Suspended</option></select><button type="submit">Update status</button></form></div>
          </div>)}
        </div>}
      </section>
      <section className="partner-panel" style={{marginTop:16}}>
        <div className="panel-heading"><p className="auth-kicker">LIVE BOOKING OPERATIONS</p><h2>Recent customer bookings</h2><p>Read-only admin visibility. Booking state changes happen through customer and partner workflows.</p></div>
        {bookingsError && <p className="auth-error">Bookings could not be loaded. Check admin booking access.</p>}
        <div className="partner-list">{bookings.map((booking) => <div className="partner-list-row booking-row" key={booking.id}>
          <div><strong>{booking.booking_code}</strong><small>{booking.guest_name} · {booking.guest_phone}</small><small>{hotelName(booking.hotel_id)}</small><small>{date(booking.check_in)} – {date(booking.check_out)}</small></div>
          <div className="booking-ops"><span className={"booking-status booking-" + booking.status}>{booking.status.replace(/_/g," ")} · {money(booking.total_amount_paise)}</span><small>Customer Stay Passport remains private to the booking owner.</small></div>
        </div>)}{!bookings.length && !bookingsError && <p className="empty-note">No customer bookings have been recorded yet.</p>}</div>
      </section>
      <section className="partner-panel" style={{marginTop:16}}>
        <div className="panel-heading"><p className="auth-kicker">PAYMENT MONITOR</p><h2>Recent payment attempts</h2><p>Provider references and webhook-updated status. Refund actions remain restricted to the payment workflow.</p></div>
        {paymentsError && <p className="auth-error">Payment records could not be loaded. Check admin payment access.</p>}
        <div className="partner-list">{payments.map((payment) => <div className="partner-list-row" key={payment.id}>
          <div><strong>{payment.provider_order_id || payment.booking_id}</strong><small>Payment ID: {payment.provider_payment_id || "Not captured"}</small>{payment.provider_refund_id && <small>Refund: {payment.provider_refund_id}</small>}<small>{date(payment.created_at)}</small></div>
          <div className="booking-ops"><span className={"booking-status booking-" + payment.status}>{payment.status.replace(/_/g," ")}</span><strong>{money(payment.amount_paise)}</strong></div>
        </div>)}{!payments.length && !paymentsError && <p className="empty-note">No payment attempts have been recorded yet.</p>}</div>
      </section>
      <section className="partner-panel" style={{marginTop:16}}><div className="panel-heading"><p className="auth-kicker">CANCELLATION MONITOR</p><h2>Customer cancellation requests</h2><p>Approve only after checking the reason and booking. Full refund is initiated through Razorpay; the room remains blocked until the signed processed-refund webhook confirms completion.</p></div>{cancellationError && <p className="auth-error">Cancellation requests could not be loaded.</p>}<div className="partner-list">{cancellations.map((request) => <div className="partner-list-row booking-row" key={request.id}><div><strong>{bookings.find((b) => b.id === request.booking_id)?.booking_code ?? "Booking request"}</strong><small>{hotelName(request.hotel_id)}</small><small>{request.reason}</small>{request.partner_note && <small>{request.partner_note}</small>}<small>{date(request.created_at)}</small></div><div className="booking-ops"><span className="booking-status booking-hold">{request.status.replace(/_/g," ")}</span>{request.status === "under_review" && <form action={approveCancellationAndIssueRefund}><input type="hidden" name="cancellation_request_id" value={request.id}/><button type="submit">Approve & issue full refund</button></form>}</div></div>)}{!cancellations.length && !cancellationError && <p className="empty-note">No cancellation requests have been submitted.</p>}</div></section>
      <section className="partner-panel" style={{marginTop:16}}>
        <div className="panel-heading"><p className="auth-kicker">REFUND RECONCILIATION</p><h2>Provider refund operations</h2><p>Failed refunds require provider-side investigation. Do not issue a second refund until the original Razorpay refund is confirmed as failed.</p></div>
        {refundError && <p className="auth-error">Refund operations could not be loaded. Check the admin reconciliation RPC and access.</p>}
        <div className="partner-list">{refunds.map((refund: RefundOperation) => <div className="partner-list-row booking-row" key={refund.id}>
          <div><strong>{refund.booking_code} · {refund.hotel_name}</strong><small>Payment: {refund.provider_payment_id}</small><small>Refund: {refund.provider_refund_id || "Provider reference pending"}</small><small>{refund.cancellation_reason}</small><small>Updated {date(refund.updated_at)}</small></div>
          <div className="booking-ops"><span className={"booking-status booking-" + refund.status}>{String(refund.status).replace(/_/g," ")}</span><strong>{money(Number(refund.amount_paise))}</strong>{refund.provider_refund_id && <form action={reconcileRefundOperation}><input type="hidden" name="refund_operation_id" value={refund.id}/><button type="submit">Check Razorpay status</button></form>}{refund.status === "failed" && <small>Manual review required. Verify Razorpay Dashboard before any retry.</small>}</div>
        </div>)}{!refunds.length && !refundError && <p className="empty-note">No refund operations have been recorded.</p>}</div>
      </section>
      <p className="partner-footnote">Real production data only. No demo properties or fabricated bookings are inserted.</p>
    </div>
  </main>;
}
