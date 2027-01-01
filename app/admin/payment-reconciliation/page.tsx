import Link from "next/link";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
import {signOut} from "@/app/actions/auth";

type Row={payment_attempt_id:string;booking_id:string;booking_code:string;hotel_id:string;hotel_name:string;guest_name:string;booking_status:string;payment_status:string;amount_paise:number;provider_order_id:string;provider_payment_id:string|null;created_at:string;captured_at:string|null;hold_expires_at:string|null;issue_type:string};
const money=(v:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(v/100);
const date=(v:string|null)=>v?new Date(v).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"}):"—";
export default async function PaymentReconciliationPage(){
 const supabase=await createClient();
 const {data:claims,error}=await supabase.auth.getClaims();
 const uid=claims?.claims?.sub;
 if(error||!uid)redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",uid).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role)redirect("/admin/login?error=Super%20Admin%20access%20required");
 const {data,error:loadError}=await supabase.rpc("admin_list_payment_reconciliation_queue");
 const rows=(data??[]) as Row[];
 const late=rows.filter(r=>r.issue_type==="late_capture_refund_required").length;
 const stale=rows.filter(r=>r.issue_type==="unresolved_order_on_closed_booking").length;
 return <main className="partner-shell">
  <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">PAYMENT CONTROL</span><Link className="partner-signout" href="/admin/control-center">Control center</Link><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
  <div className="partner-content">
   <Link className="text-link" href="/admin/bookings">← Booking operations</Link>
   <div className="partner-heading"><div><p className="auth-kicker">FINANCE OPERATIONS</p><h1>Payment reconciliation queue</h1><p>Exceptions where payment and booking states need a human review. This page does not initiate refunds or alter payment records.</p></div><span className="status-pill">Super Admin</span></div>
   {loadError&&<p className="auth-error">Payment reconciliation queue could not be loaded: {loadError.message}</p>}
   <section className="partner-metrics"><article><strong>{rows.length}</strong><span>Open exceptions</span></article><article><strong>{late}</strong><span>Late captures · refund review</span></article><article><strong>{stale}</strong><span>Closed booking · open order</span></article><article><strong>{rows.filter(r=>r.issue_type==="captured_booking_not_confirmed").length}</strong><span>Captured · booking mismatch</span></article></section>
   <section className="partner-panel"><div className="panel-heading"><div><h2>Exceptions requiring review</h2><p>Only server-recorded payment attempts are shown. Payment IDs are references, not proof of refund completion.</p></div></div>
    <div className="partner-list">{rows.map(row=><article className="partner-list-row" key={row.payment_attempt_id} style={{alignItems:"flex-start",gap:16,flexWrap:"wrap"}}>
      <div style={{display:"grid",gap:5,flex:"1 1 260px"}}><strong><Link className="text-link" href={"/admin/bookings/"+row.booking_id}>{row.booking_code}</Link> · {row.hotel_name}</strong><small>Guest: {row.guest_name}</small><small>Booking status: {row.booking_status.replace(/_/g," ")} · Payment status: {row.payment_status.replace(/_/g," ")}</small><strong>{money(Number(row.amount_paise))}</strong></div>
      <div style={{display:"grid",gap:5,flex:"1 1 260px"}}><span className="booking-status booking-refund_required">{row.issue_type.replace(/_/g," ")}</span><small>Razorpay order: {row.provider_order_id}</small><small>Payment ID: {row.provider_payment_id??"Not captured / unavailable"}</small><small>Attempt created: {date(row.created_at)}</small><small>Captured: {date(row.captured_at)}</small><small>Hold expiry: {date(row.hold_expires_at)}</small></div>
      <div><Link className="text-link" href={"/admin/bookings/"+row.booking_id}>Open booking details →</Link></div>
     </article>)}{!rows.length&&!loadError&&<p className="empty-note">No payment reconciliation exceptions found. This does not mean live Razorpay connectivity has been tested.</p>}</div>
   </section>
   <p className="partner-footnote">Important: late captured payments are not automatically refunded by this queue. Confirm the provider payment and refund state in Razorpay before taking any finance action. Never mark a payment refunded based only on a customer screenshot or checkout callback.</p>
  </div>
 </main>;
}