import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

const money=(paise:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(paise/100);
const date=(value:string)=>new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});

export default async function AdminBookingDetail({params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  const supabase=await createClient();
  const {data:claims,error:authError}=await supabase.auth.getClaims();
  const userId=claims?.claims?.sub;
  if(authError||!userId) redirect("/admin/login");
  const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
  if(!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const {data:booking,error}=await supabase.from("bookings").select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,currency,hotel_id,room_id,rate_plan_id,created_at,updated_at,hold_expires_at,customer_user_id").eq("id",id).maybeSingle();
  if(error||!booking) notFound();
  const [{data:hotel},{data:room},{data:rate},{data:events},{data:cancellations},{data:payments}]=await Promise.all([
    supabase.from("hotels").select("name,address,city").eq("id",booking.hotel_id).maybeSingle(),
    supabase.from("rooms").select("room_code,operational_status").eq("id",booking.room_id).maybeSingle(),
    booking.rate_plan_id?supabase.from("rate_plans").select("label,duration_minutes,price_paise").eq("id",booking.rate_plan_id).maybeSingle():Promise.resolve({data:null}),
    supabase.from("booking_events").select("id,event_type,event_note,created_at,actor_user_id").eq("booking_id",id).order("created_at",{ascending:false}),
    supabase.from("booking_cancellation_requests").select("id,reason,status,created_at,partner_note").eq("booking_id",id).order("created_at",{ascending:false}),
    supabase.from("payment_attempts").select("id,provider_order_id,provider_payment_id,amount_paise,currency,status,created_at,captured_at,provider_refund_id,refunded_at").eq("booking_id",id).order("created_at",{ascending:false}),
  ]);

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">BOOKING DETAIL</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <Link className="text-link" href="/admin/bookings">← Back to booking operations</Link>
      <div className="partner-heading"><div><p className="auth-kicker">BOOKING REFERENCE</p><h1>{booking.booking_code}</h1><p>Created {date(booking.created_at)}</p></div><span className={"booking-status booking-"+booking.status}>{booking.status.replace(/_/g," ")}</span></div>
      <section className="partner-metrics"><article><strong>{money(Number(booking.total_amount_paise))}</strong><span>Booking amount</span></article><article><strong>{room?.room_code??"—"}</strong><span>Assigned room</span></article><article><strong>{rate?.label??"—"}</strong><span>Rate plan</span></article><article><strong>{booking.status==="hold"&&booking.hold_expires_at?date(booking.hold_expires_at):"—"}</strong><span>Hold expiry</span></article></section>
      <div className="partner-grid">
        <section className="partner-panel"><div className="panel-heading"><h2>Guest details</h2></div><p><strong>{booking.guest_name}</strong></p><p>{booking.guest_phone}</p><p className="partner-footnote">Customer account: {booking.customer_user_id??"Guest / unavailable"}</p></section>
        <section className="partner-panel"><div className="panel-heading"><h2>Stay details</h2></div><p><strong>{hotel?.name??"Property"}</strong></p><p>{hotel?.address??""} {hotel?.city??""}</p><p>Room {room?.room_code??"—"} · {room?.operational_status??"Unknown room status"}</p><p>Check-in: {date(booking.check_in)}</p><p>Check-out: {date(booking.check_out)}</p><p>{rate?.duration_minutes?rate.duration_minutes/60+" hours":""}</p></section>
      </div>
      <section className="partner-panel"><div className="panel-heading"><h2>Payment attempts</h2><p>Provider records visible to Super Admin. Payment state is confirmed by signed provider webhooks, not browser callbacks.</p></div><div className="partner-list">{(payments??[]).map(payment=><article className="partner-list-row" key={payment.id}><div><strong>{payment.status} · {money(Number(payment.amount_paise))}</strong><small>Order: {payment.provider_order_id}</small><small>Payment: {payment.provider_payment_id??"Not captured"} · Refund: {payment.provider_refund_id??"—"}</small><small>Created: {date(payment.created_at)}{payment.captured_at?" · Captured: "+date(payment.captured_at):""}{payment.refunded_at?" · Refunded: "+date(payment.refunded_at):""}</small></div></article>)}{!payments?.length&&<p className="empty-note">No payment attempts recorded.</p>}</div></section>
      <section className="partner-panel"><div className="panel-heading"><h2>Cancellation requests</h2><p>Refund initiation is handled through the audited Razorpay refund workflow.</p></div>{(cancellations??[]).map(item=><article className="partner-list-row" key={item.id}><div><strong>{item.status}</strong><small>{date(item.created_at)}</small><p>{item.reason}</p>{item.partner_note&&<small>{item.partner_note}</small>}</div></article>)}{!cancellations?.length&&<p className="empty-note">No cancellation requests.</p>}</section>
      <section className="partner-panel"><div className="panel-heading"><h2>Booking activity</h2><p>Chronological events recorded by booking and hotel workflows.</p></div><div className="partner-list">{(events??[]).map(event=><article className="partner-list-row" key={event.id}><div><strong>{event.event_type.replace(/_/g," ")}</strong><small>{date(event.created_at)}</small>{event.event_note&&<p>{event.event_note}</p>}</div></article>)}{!events?.length&&<p className="empty-note">No activity events recorded.</p>}</div></section>
    </div>
  </main>;
}
