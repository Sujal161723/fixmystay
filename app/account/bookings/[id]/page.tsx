import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { issueStayPassportQr, requestBookingCancellation } from "@/app/actions/passport";
import { RazorpayCheckout } from "@/app/components/razorpay-checkout";

export default async function StayPassportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ qr?: string; error?: string; cancel_requested?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  const validQr = query.qr && /^[a-f0-9]{64}$/i.test(query.qr) ? query.qr : null;
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/login");

  const { data: booking } = await supabase.from("bookings")
    .select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,hold_expires_at,total_amount_paise,hotel_id,room_id,checked_in_at,checked_out_at,guest_id_verified_at")
    .eq("id", id).eq("customer_user_id", userId).maybeSingle();
  if (!booking) notFound();

  const [{ data: hotel }, { data: room }, { data: events }, { data: cancellation }, { data: paymentAttempts }] = await Promise.all([
    supabase.from("hotels").select("name,address,locality,city,state,check_in_notes").eq("id", booking.hotel_id).maybeSingle(),
    supabase.from("rooms").select("room_code,room_category_id").eq("id", booking.room_id).maybeSingle(),
    supabase.from("booking_events").select("event_type,event_note,created_at").eq("booking_id", booking.id).order("created_at", { ascending: true }),
    supabase.from("booking_cancellation_requests").select("id,status,reason,partner_note,created_at").eq("booking_id", booking.id).eq("customer_user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("payment_attempts").select("id,provider,provider_payment_id,amount_paise,status,captured_at,refunded_at,provider_refund_id,created_at").eq("booking_id", booking.id).eq("customer_user_id", userId).order("created_at", { ascending: false }).limit(5),
  ]);
  const { data: category } = room?.room_category_id
    ? await supabase.from("room_categories").select("name").eq("id", room.room_category_id).maybeSingle()
    : { data: null };
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(booking.total_amount_paise / 100);
  const date = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  const holdActive = booking.status === "hold" && Boolean(booking.hold_expires_at) && new Date(booking.hold_expires_at).getTime() > Date.now();

  return <main className="passport-shell"><header className="passport-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><Link className="back-link" href="/account">My account</Link></header><section className="passport-wrap">
    <div className="passport-top"><div><p className="auth-kicker">YOUR DIGITAL STAY PASS</p><h1>Stay Passport</h1><p>Keep this booking reference ready at the hotel reception.</p></div><span className={"booking-status booking-" + booking.status}>{booking.status.replace(/_/g," ")}</span></div>
    {query.error && <p className="auth-error">{query.error}</p>}
    {query.cancel_requested === "1" && <p className="auth-success">Cancellation request submitted. The property team will review it.</p>}
    <article className="passport-card"><div className="passport-card-head"><div><span>BOOKING REFERENCE</span><strong>{booking.booking_code}</strong></div><span className="passport-mark">FIXMY<br/>STAY</span></div>
      <div className="passport-hotel"><p className="auth-kicker">PROPERTY</p><h2>{hotel?.name ?? "Hotel details unavailable"}</h2><p>{[hotel?.address,hotel?.locality,hotel?.city,hotel?.state].filter(Boolean).join(", ")}</p></div>
      <div className="passport-details"><div><span>GUEST</span><strong>{booking.guest_name}</strong></div><div><span>ROOM</span><strong>{room?.room_code ? `Room ${room.room_code}` : "Assigned by hotel"}</strong><small>{category?.name ?? "Room category"}</small></div><div><span>CHECK-IN</span><strong>{date(booking.check_in)}</strong></div><div><span>CHECK-OUT</span><strong>{date(booking.check_out)}</strong></div><div><span>BOOKING TOTAL</span><strong>{money}</strong></div><div><span>GUEST MOBILE</span><strong>{booking.guest_phone}</strong></div></div>
      <section className="passport-qr-panel"><strong>Payment status</strong>{(paymentAttempts??[]).length ? (paymentAttempts??[]).map(payment=><div key={payment.id}><p><span className={"booking-status booking-"+payment.status}>{payment.status.replace(/_/g," ")}</span> · {new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(payment.amount_paise/100)}</p>{payment.provider_payment_id&&<small>Payment reference: {payment.provider_payment_id}</small>}{payment.captured_at&&<small>Captured: {date(payment.captured_at)}</small>}{payment.refunded_at&&<small>Refunded: {date(payment.refunded_at)}{payment.provider_refund_id?" · "+payment.provider_refund_id:""}</small>}</div>) : <p>No payment attempt has been recorded for this booking yet.</p>}</section>
      <div className="passport-instructions"><strong>Check-in instructions</strong><p>{hotel?.check_in_notes ?? "Show your booking reference and original valid photo ID at reception. Hotel staff will verify your identity before check-in."}</p></div>
      {booking.status === "hold" && <div className="passport-qr-panel"><div><strong>{holdActive ? "Room temporarily held" : "Booking hold expired"}</strong><p>{holdActive ? "Your room is temporarily reserved while payment is processed. This is not a confirmed booking until Razorpay verifies the payment on the server. Do not travel until your booking status changes to confirmed." : "The temporary room hold has expired. Start a fresh availability search before attempting another booking."}</p>{booking.hold_expires_at && <small>Hold expiry: {date(booking.hold_expires_at)}</small>}{holdActive ? <RazorpayCheckout bookingId={booking.id}/> : <Link className="search-button" href="/search">Search available rooms</Link>}</div></div>}
      {["confirmed","checked_in"].includes(booking.status) && <div className="passport-qr-panel"><div><strong>Reception QR pass</strong><p>Generate a private QR code. It expires after 10 minutes and can only be checked by staff assigned to this hotel.</p></div>{validQr ? <><img src={`/api/passport-qr?token=${validQr}`} width="220" height="220" alt="Short-lived FIXMYSTAY reception QR code"/><small>Expires in 10 minutes. Refresh to replace this code.</small></> : <form action={issueStayPassportQr}><input type="hidden" name="booking_id" value={booking.id}/><button type="submit">Generate reception QR</button></form>}</div>}
      {["hold","confirmed"].includes(booking.status) && !cancellation && <section className="passport-qr-panel"><div><strong>Need to cancel?</strong><p>Submit a cancellation request for the property team to review. Paid bookings are not automatically refunded by this request.</p></div><form action={requestBookingCancellation} className="partner-form"><input type="hidden" name="booking_id" value={booking.id}/><label>Reason for cancellation<textarea name="reason" rows={2} minLength={5} maxLength={500} required placeholder="Tell the property why you need to cancel"/></label><button type="submit">Request cancellation</button></form></section>}
      {cancellation && <section className="passport-qr-panel"><strong>Cancellation request: {cancellation.status.replace(/_/g," ")}</strong><p>{cancellation.reason}</p>{cancellation.partner_note && <p>Property response: {cancellation.partner_note}</p>}<small>Submitted {date(cancellation.created_at)}</small>{cancellation.status === "approved_pending_refund" && cancellation.partner_note?.startsWith("Razorpay reported refund failure") && <p>The payment provider reported that the refund failed. Your booking remains active while the team reviews the issue. Please contact support if you need an update.</p>}{cancellation.status === "approved_pending_refund" && !cancellation.partner_note?.startsWith("Razorpay reported refund failure") && <p>Your cancellation was approved. The refund has been initiated and is awaiting Razorpay confirmation.</p>}{cancellation.status === "completed" && <p>Your cancellation and full refund have been confirmed by the payment provider.</p>}{cancellation.status === "rejected" && <p>The property has declined this cancellation request. Contact the property if you need clarification.</p>}{!["approved_pending_refund","completed","rejected"].includes(cancellation.status) && <p>The request is awaiting review. Any eligible refund is processed only after approval and provider confirmation.</p>}</section>}
      <div className="passport-statusline"><strong>Stay progress</strong><span>{booking.checked_in_at ? `Checked in: ${date(booking.checked_in_at)}` : "Awaiting hotel check-in"}</span>{booking.checked_out_at && <span>Checked out: {date(booking.checked_out_at)}</span>}</div>
    </article>
    <section className="passport-events"><h2>Booking activity</h2>{events?.map((event,index)=><div className="passport-event" key={index}><span className="event-dot"/><div><strong>{event.event_type.replace(/_/g," ")}</strong><small>{date(event.created_at)}</small>{event.event_note&&<p>{event.event_note}</p>}</div></div>)}{!events?.length&&<p className="empty-note">No booking activity recorded yet.</p>}</section>
    <p className="passport-footnote">Your QR pass is short-lived. Show it to reception along with your original valid photo ID. Never share your account login.</p>
  </section></main>;
}
