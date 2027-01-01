import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { checkInBooking, checkOutBooking, reassignBookingRoom, reviewCancellationRequest } from "@/app/actions/partner";

export default async function PartnerBookingDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");

  const { data: booking } = await supabase.from("bookings")
    .select("id,booking_code,guest_name,guest_phone,customer_user_id,hotel_id,room_id,rate_plan_id,check_in,check_out,status,total_amount_paise,currency,payment_reference,hold_expires_at,checked_in_at,checked_out_at,guest_id_verified_at,created_at,updated_at")
    .eq("id", id).maybeSingle();
  if (!booking) notFound();

  const [{ data: hotel }, { data: roles }] = await Promise.all([
    supabase.from("hotels").select("id,name,status,owner_user_id,address,locality,city").eq("id", booking.hotel_id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId).eq("hotel_id", booking.hotel_id),
  ]);
  const authorized = hotel && (hotel.owner_user_id === userId || (roles ?? []).some(r => ["hotel_owner", "hotel_staff"].includes(r.role)));
  if (!authorized) redirect("/partner/login?error=Property%20access%20required");

  const [{ data: events, error: eventsError }, { data: room }, { data: rate }, { data: cancellation }, { data: rooms }] = await Promise.all([
    supabase.from("booking_events").select("event_type,event_note,created_at,actor_user_id").eq("booking_id", id).order("created_at", { ascending: true }),
    booking.room_id ? supabase.from("rooms").select("room_code,room_category_id").eq("id", booking.room_id).eq("hotel_id", booking.hotel_id).maybeSingle() : Promise.resolve({ data: null }),
    booking.rate_plan_id ? supabase.from("rate_plans").select("label,duration_minutes,price_paise").eq("id", booking.rate_plan_id).eq("hotel_id", booking.hotel_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("booking_cancellation_requests").select("id,reason,status,partner_note,created_at").eq("booking_id", id).eq("hotel_id", booking.hotel_id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("rooms").select("id,room_code,room_category_id,operational_status,active").eq("hotel_id", booking.hotel_id).order("room_code"),
  ]);
  const category = room?.room_category_id ? await supabase.from("room_categories").select("name").eq("id", room.room_category_id).maybeSingle() : { data: null };
  const readyRooms = (rooms ?? []).filter(r => r.active && ["ready", "available"].includes(r.operational_status) && r.id !== booking.room_id);
  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: booking.currency?.trim() || "INR", maximumFractionDigits: 2 }).format((paise ?? 0) / 100);
  const date = (value: string | null) => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">BOOKING DETAILS</span><Link className="partner-signout" href="/partner/bookings">All bookings</Link><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <Link className="text-link" href="/partner/bookings">← All bookings</Link>
      <div className="partner-heading"><div><p className="auth-kicker">RESERVATION RECORD</p><h1>{booking.booking_code}</h1><p>{hotel?.name} · {hotel?.city}</p></div><span className={"booking-status booking-" + booking.status}>{booking.status.replace(/_/g, " ")}</span></div>
      {query.error && <p className="auth-error">{query.error}</p>}
      <section className="partner-metrics"><article><strong>{money(booking.total_amount_paise)}</strong><span>Booking total</span></article><article><strong>{date(booking.check_in)}</strong><span>Check-in</span></article><article><strong>{date(booking.check_out)}</strong><span>Check-out</span></article><article><strong>{room?.room_code ?? "Unassigned"}</strong><span>Assigned room</span></article></section>
      <div className="partner-grid">
        <section className="partner-panel"><div className="panel-heading"><h2>Guest details</h2></div><div className="partner-list"><div className="partner-list-row"><strong>Guest name</strong><span>{booking.guest_name}</span></div><div className="partner-list-row"><strong>Contact number</strong><a className="text-link" href={"tel:" + booking.guest_phone}>{booking.guest_phone}</a></div><div className="partner-list-row"><strong>Booking created</strong><span>{date(booking.created_at)}</span></div><div className="partner-list-row"><strong>Last updated</strong><span>{date(booking.updated_at)}</span></div></div></section>
        <section className="partner-panel"><div className="panel-heading"><h2>Stay & payment</h2></div><div className="partner-list"><div className="partner-list-row"><strong>Room</strong><span>{room?.room_code ?? "Not assigned"} · {category.data?.name ?? "Category unavailable"}</span></div><div className="partner-list-row"><strong>Rate plan</strong><span>{rate?.label ?? "Not available"}</span></div><div className="partner-list-row"><strong>Rate amount</strong><span>{rate ? money(rate.price_paise) : "—"}</span></div><div className="partner-list-row"><strong>Payment reference</strong><span>{booking.payment_reference ?? "Not available"}</span></div><div className="partner-list-row"><strong>Temporary hold expires</strong><span>{date(booking.hold_expires_at)}</span></div></div></section>
      </div>
      <section className="partner-panel" style={{marginTop:16}}><div className="panel-heading"><h2>Booking actions</h2><p>All actions are validated again by server-side booking workflows.</p></div>
        {booking.status === "confirmed" && <form action={checkInBooking} className="partner-form"><input type="hidden" name="booking_id" value={booking.id}/><label><input type="checkbox" name="identity_verified" value="yes" required/> I checked the guest&apos;s original valid photo ID</label><button type="submit">Verify identity & check in</button></form>}
        {booking.status === "checked_in" && <form action={checkOutBooking} className="partner-form"><input type="hidden" name="booking_id" value={booking.id}/><label>Checkout note<input name="checkout_note" maxLength={300} placeholder="Optional housekeeping handover note"/></label><button type="submit">Check out guest</button></form>}
        {["hold", "confirmed"].includes(booking.status) && readyRooms.length > 0 && <form action={reassignBookingRoom} className="partner-form"><input type="hidden" name="booking_id" value={booking.id}/><label>Reassign room<select name="room_id" required defaultValue={readyRooms[0].id}>{readyRooms.map(r=><option key={r.id} value={r.id}>Room {r.room_code}</option>)}</select></label><button type="submit">Reassign room</button></form>}
        {booking.status === "confirmed" && <p className="empty-note">Guest identity verified: {date(booking.guest_id_verified_at)}</p>}
        {!["confirmed", "checked_in", "hold"].includes(booking.status) && <p className="empty-note">No operational actions are available for this booking status.</p>}
      </section>
      {cancellation.data && <section className="partner-panel" style={{marginTop:16}}><div className="panel-heading"><h2>Cancellation request</h2><p>Status: {cancellation.data.status.replace(/_/g," ")}</p></div><p>{cancellation.data.reason}</p>{cancellation.data.partner_note && <p>Previous note: {cancellation.data.partner_note}</p>}{["requested","under_review"].includes(cancellation.data.status) && <form action={reviewCancellationRequest} className="partner-form"><input type="hidden" name="request_id" value={cancellation.data.id}/><label>Response note<input name="partner_note" maxLength={500} defaultValue={cancellation.data.partner_note ?? ""}/></label><div className="partner-actions"><button type="submit" name="decision" value="under_review">Mark under review</button><button type="submit" name="decision" value="rejected" className="secondary-button">Reject request</button></div></form>}</section>}
      <section className="partner-panel" style={{marginTop:16}}><div className="panel-heading"><h2>Booking activity</h2><p>System and staff activity recorded against this reservation.</p></div>{eventsError && <p className="auth-error">Activity history could not be loaded.</p>}<div className="partner-list">{(events ?? []).map((event,index)=><article className="partner-list-row" key={index}><div><strong>{event.event_type.replace(/_/g," ")}</strong><small>{date(event.created_at)}</small>{event.event_note && <p>{event.event_note}</p>}</div></article>)}{!events?.length && !eventsError && <p className="empty-note">No activity has been recorded yet.</p>}</div></section>
    </div>
  </main>;
}
