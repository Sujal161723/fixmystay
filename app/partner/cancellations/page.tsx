import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { reviewCancellationRequest } from "@/app/actions/partner";

export default async function PartnerCancellations() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (error || !userId) redirect("/partner/login");
  const { data: owned } = await supabase.from("hotels").select("id,name,status").eq("owner_user_id", userId).order("created_at", { ascending: false }).limit(1);
  let hotel = owned?.[0] ?? null;
  if (!hotel) {
    const { data: roles } = await supabase.from("user_roles").select("hotel_id").eq("user_id", userId).in("role", ["hotel_owner", "hotel_staff"]).limit(1);
    if (roles?.[0]?.hotel_id) {
      const { data } = await supabase.from("hotels").select("id,name,status").eq("id", roles[0].hotel_id).maybeSingle();
      hotel = data;
    }
  }
  if (!hotel) redirect("/partner/apply");
  const { data: requests, error: requestError } = await supabase.from("booking_cancellation_requests")
    .select("id,booking_id,reason,status,partner_note,created_at,booking:bookings(booking_code,guest_name,guest_phone,check_in,check_out,total_amount_paise)")
    .eq("hotel_id", hotel.id).in("status", ["requested", "under_review", "approved_pending_refund"])
    .order("created_at", { ascending: false }).limit(100);
  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">CANCELLATION DESK</span><Link className="partner-signout" href="/partner/dashboard">Dashboard</Link><Link className="partner-signout" href="/partner/bookings">Bookings</Link><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <Link className="text-link" href="/partner/dashboard">← Property dashboard</Link>
      <div className="partner-heading"><div><p className="auth-kicker">GUEST REQUEST MANAGEMENT</p><h1>{hotel.name} · Cancellations</h1><p>Review guest requests and send a decision note to FIXMYSTAY.</p></div><span className={"status-pill "+(hotel.status==="approved"?"approved":"")}>{hotel.status}</span></div>
      {requestError && <p className="auth-error">Cancellation requests could not be loaded. Refresh or contact support.</p>}
      <section className="partner-panel"><div className="panel-heading"><div><h2>Open requests ({requests?.length ?? 0})</h2><p>Partners can mark a request under review or reject it. Refund approval and settlement remain controlled by FIXMYSTAY finance.</p></div></div>
        <div className="partner-list">{(requests ?? []).map((r) => {
          const b = Array.isArray(r.booking) ? r.booking[0] : r.booking;
          return <article className="partner-list-row" key={r.id}><div><strong>{b?.booking_code ?? "Booking reference unavailable"}</strong><small>{b?.guest_name ?? "Guest"} · {b?.guest_phone ?? ""}</small><small>{b?.check_in ? new Date(b.check_in).toLocaleDateString("en-IN") : "—"} to {b?.check_out ? new Date(b.check_out).toLocaleDateString("en-IN") : "—"}</small><small>Reason: {r.reason}</small>{r.partner_note && <small>Partner note: {r.partner_note}</small>}<small>Received: {new Date(r.created_at).toLocaleString("en-IN")}</small></div><div className="booking-ops"><span className={"booking-status booking-"+r.status}>{r.status.replace(/_/g," ")}</span>{["requested","under_review"].includes(r.status) && <form action={reviewCancellationRequest} className="partner-form"><input type="hidden" name="request_id" value={r.id}/><label>Partner note<textarea name="partner_note" rows={2} maxLength={500} placeholder="Add context for the support and finance team"/></label><div className="partner-actions"><button name="decision" value="under_review" type="submit">Mark under review</button><button name="decision" value="rejected" type="submit" className="secondary-button">Reject request</button></div></form>}</div></article>;
        })}{!requests?.length && <p className="empty-note">No open cancellation requests.</p>}</div>
      </section>
    </div>
  </main>;
}
