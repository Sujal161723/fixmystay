import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { createPhysicalRoom, createRatePlan, createRoomCategory, updateRoomOperationalStatus, reassignBookingRoom, checkInBooking, checkOutBooking, reviewCancellationRequest } from "@/app/actions/partner";

type Params = { submitted?: string; saved?: string; error?: string };

export default async function PartnerDashboard({ searchParams }: { searchParams: Promise<Params> }) {
  const { submitted, saved, error: message } = await searchParams;
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");

  const { data: roleRows } = await supabase.from("user_roles").select("role,hotel_id").eq("user_id", userId);
  const { data: ownedHotels } = await supabase.from("hotels")
    .select("id,name,status,city,owner_user_id").eq("owner_user_id", userId)
    .order("created_at", { ascending: false }).limit(1);
  let hotel = ownedHotels?.[0] ?? null;
  if (!hotel && roleRows?.length) {
    const hotelId = roleRows.find((r) => ["hotel_owner","hotel_staff"].includes(r.role))?.hotel_id;
    if (hotelId) {
      const { data } = await supabase.from("hotels").select("id,name,status,city,owner_user_id").eq("id", hotelId).maybeSingle();
      hotel = data;
    }
  }
  if (!hotel) redirect("/partner/apply");

  const approved = hotel.status === "approved";
  const canManage = hotel.owner_user_id === userId || (roleRows ?? []).some((r) => r.hotel_id === hotel.id && r.role === "hotel_owner");
  const [{ data: categories }, { data: rooms }, { data: rates }, { data: bookings }, { data: cancellationRequests }] = approved ? await Promise.all([
    supabase.from("room_categories").select("id,name,max_guests").eq("hotel_id", hotel.id).order("created_at"),
    supabase.from("rooms").select("id,room_code,operational_status,room_category_id,active").eq("hotel_id", hotel.id).order("room_code"),
    supabase.from("rate_plans").select("id,label,duration_minutes,price_paise,room_category_id,active").eq("hotel_id", hotel.id).order("duration_minutes"),
    supabase.from("bookings").select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,room_id,checked_in_at,checked_out_at,guest_id_verified_at").eq("hotel_id", hotel.id).order("check_in", { ascending: false }).limit(8),
    supabase.from("booking_cancellation_requests").select("id,booking_id,reason,status,created_at").eq("hotel_id", hotel.id).in("status", ["requested","under_review","approved_pending_refund"]).order("created_at", { ascending: false }).limit(20),
  ]) : [{ data: [] },{ data: [] },{ data: [] },{ data: [] },{ data: [] }];

  const status = hotel.status === "pending_review" ? "Pending review" : hotel.status === "rejected" ? "Needs changes / rejected" : hotel.status;
  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
  const categoryName = (id: string) => categories?.find((c) => c.id === id)?.name ?? "Room category";

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><div><span className="partner-chip">PARTNER WORKSPACE</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <div className="partner-heading"><div><p className="auth-kicker">PROPERTY OPERATIONS</p><h1>{hotel.name}</h1><p>{hotel.city} · Property management workspace</p></div><span className={approved ? "status-pill approved" : "status-pill"}>{status}</span></div>
      {submitted === "1" && <p className="auth-success">Your property application was submitted for review.</p>}
      {saved && <p className="auth-success">{saved === "category" ? "Room category added." : saved === "room" ? "Physical room added." : saved === "rate" ? "Rate plan saved." : saved === "assignment" ? "Booking room reassigned." : saved === "checkin" ? "Guest checked in. Identity verification was logged." : saved === "checkout" ? "Guest checked out. Housekeeping can now process the room." : "Housekeeping status updated."}</p>}
      {message && <p className="auth-error">{message}</p>}
      {!approved ? <section className="partner-pending"><h2>Property verification in progress</h2><p>Room inventory and pricing setup unlock after FIXMYSTAY approves your property. This prevents unverified listings from becoming bookable.</p><div className="pending-steps"><span>01 · Application received</span><span>02 · Property verification</span><span>03 · Inventory setup</span><span>04 · Go live</span></div></section> : <>
        <section className="partner-metrics"><article><strong>{categories?.length ?? 0}</strong><span>Room categories</span></article><article><strong>{rooms?.length ?? 0}</strong><span>Physical rooms</span></article><article><strong>{rates?.length ?? 0}</strong><span>Rate plans</span></article><article><strong>{bookings?.length ?? 0}</strong><span>Recent bookings</span></article></section>

        <section className="partner-panel housekeeping-panel"><div className="panel-heading"><div><p className="auth-kicker">LIVE ROOM OPERATIONS</p><h2>Housekeeping board</h2><p className="housekeeping-subtitle">Move rooms through cleaning, inspection and ready status.</p></div></div>
          <div className="housekeeping-grid">{rooms?.map((room) => {
            const locked = ["occupied", "booked"].includes(room.operational_status);
            const statusText = room.operational_status.replace(/_/g, " ");
            const nextSteps: Record<string, string[]> = { ready: ["cleaning", "maintenance"], available: ["cleaning", "maintenance"], cleaning: ["inspection"], inspection: ["ready", "cleaning"], maintenance: ["inspection"] };
            const choices = nextSteps[room.operational_status] ?? [];
            return <article className="housekeeping-room" key={room.id}>
              <div className="housekeeping-room-head"><div><strong>Room {room.room_code}</strong><small>{categoryName(room.room_category_id)}</small></div><span className={"room-status status-" + room.operational_status}>{statusText}</span></div>
              {locked ? <p className="housekeeping-locked">Room status is controlled by the booking/check-in workflow.</p> : <form action={updateRoomOperationalStatus} className="housekeeping-form">
                <input type="hidden" name="room_id" value={room.id}/>
                <select name="operational_status" defaultValue={choices[0] ?? ""} aria-label={"Next status for room " + room.room_code} required>
                  {choices.map((choice) => <option value={choice} key={choice}>{choice.charAt(0).toUpperCase() + choice.slice(1)}</option>)}
                </select><button type="submit" disabled={!choices.length}>Move room</button>
              </form>}
            </article>;
          })}{!rooms?.length && <p className="empty-note">Add physical rooms to start housekeeping operations.</p>}</div>
          <p className="housekeeping-note">Rooms with an active checked-in guest cannot be moved into housekeeping. After checkout, move the room through cleaning → inspection → ready.</p>
        </section>
        <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">CUSTOMER REQUESTS</p><h2>Cancellation requests</h2><p>Move a request into review or reject it with a note. Refund approval and payment processing remain separate.</p></div></div><div className="partner-list">{cancellationRequests?.map((request) => { const booking = bookings?.find((b) => b.id === request.booking_id); return <div className="partner-list-row booking-row" key={request.id}><div><strong>{booking?.booking_code ?? "Booking request"}</strong><small>{booking?.guest_name ?? "Guest"} · {booking?.guest_phone ?? ""}</small><small>{request.reason}</small><small>Requested {new Date(request.created_at).toLocaleString("en-IN")}</small><form action={reviewCancellationRequest} className="partner-form"><input type="hidden" name="request_id" value={request.id}/><label>Review note<input name="partner_note" maxLength={500} placeholder="Optional note for the customer"/></label><div className="partner-actions"><button type="submit" name="decision" value="under_review">Mark under review</button><button type="submit" name="decision" value="rejected" className="secondary-button">Reject request</button></div></form></div><span className="booking-status booking-hold">{request.status.replace(/_/g," ")}</span></div>; })}{!cancellationRequests?.length && <p className="empty-note">No open cancellation requests.</p>}</div></section>
        <div className="partner-grid">
          <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">ROOM SETUP</p><h2>Room categories</h2></div></div>{canManage ? <form action={createRoomCategory} className="partner-form"><label>Category name<input name="name" required placeholder="Deluxe AC"/></label><label>Maximum guests<input name="max_guests" type="number" min="1" max="20" defaultValue="2" required/></label><label>Description<textarea name="description" rows={2} placeholder="Bed type, room features..."/></label><button type="submit">Add category</button></form> : <p className="empty-note">Hotel staff access is view-only. Ask the property owner to update inventory.</p>}<div className="partner-list">{categories?.map((c) => <div className="partner-list-row" key={c.id}><strong>{c.name}</strong><span>Up to {c.max_guests} guests</span></div>)}{!categories?.length && <p className="empty-note">No room categories added yet.</p>}</div></section>
          <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">PHYSICAL INVENTORY</p><h2>Individual rooms</h2></div></div>{canManage ? <form action={createPhysicalRoom} className="partner-form"><label>Room category<select name="room_category_id" required defaultValue=""><option value="" disabled>Select category</option>{categories?.map((c) => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label><label>Room number / code<input name="room_code" required placeholder="101"/></label><button type="submit" disabled={!categories?.length}>Add physical room</button></form> : <p className="empty-note">Hotel staff access is view-only.</p>}<div className="partner-list">{rooms?.map((r) => <div className="partner-list-row" key={r.id}><strong>Room {r.room_code}</strong><span>{categoryName(r.room_category_id)} · {r.operational_status}</span></div>)}{!rooms?.length && <p className="empty-note">No physical rooms added yet.</p>}</div></section>
          <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">HOURLY + OVERNIGHT PRICING</p><h2>Rate plans</h2></div></div>{canManage ? <form action={createRatePlan} className="partner-form"><label>Room category<select name="room_category_id" required defaultValue=""><option value="" disabled>Select category</option>{categories?.map((c) => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label><label>Rate name<input name="label" required placeholder="3-hour day use"/></label><div className="form-two"><label>Duration (hours)<input name="duration_hours" type="number" min="1" max="72" required placeholder="3"/></label><label>Price (₹)<input name="price_rupees" type="number" min="1" step="1" required placeholder="999"/></label></div><button type="submit" disabled={!categories?.length}>Save rate plan</button></form> : <p className="empty-note">Hotel staff access is view-only.</p>}<div className="partner-list">{rates?.map((r) => <div className="partner-list-row" key={r.id}><strong>{r.label}</strong><span>{r.duration_minutes / 60}h · {money(r.price_paise)}</span></div>)}{!rates?.length && <p className="empty-note">No rate plans configured yet.</p>}</div></section>
          <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">RESERVATIONS</p><h2>Recent bookings</h2></div></div><div className="partner-list">{bookings?.map((b) => {
            const assignedRoom = rooms?.find((room) => room.id === b.room_id);
            const candidates = rooms?.filter((room) => room.room_category_id === assignedRoom?.room_category_id && room.active !== false && ["ready", "available"].includes(room.operational_status)) ?? [];
            const canReassign = ["hold", "confirmed"].includes(b.status) && candidates.some((room) => room.id !== b.room_id);
            return <div className="partner-list-row booking-row" key={b.id}><div><strong>{b.booking_code}</strong><small>{b.guest_name} · {new Date(b.check_in).toLocaleString("en-IN")}</small><small>Assigned room: {assignedRoom?.room_code ?? "Not found"}</small>{canReassign && <form action={reassignBookingRoom} className="booking-reassign"><input type="hidden" name="booking_id" value={b.id}/><select name="room_id" defaultValue={b.room_id} aria-label={"Assign room for booking " + b.booking_code}>{candidates.map((room) => <option value={room.id} key={room.id}>Room {room.room_code}</option>)}</select><button type="submit">Reassign</button></form>}</div><div className="booking-ops"><span className={"booking-status booking-" + b.status}>{b.status.replace(/_/g," ")} · {money(b.total_amount_paise)}</span>{b.status === "confirmed" && <form action={checkInBooking} className="booking-checkin"><input type="hidden" name="booking_id" value={b.id}/><label><input type="checkbox" name="identity_verified" value="yes" required/> Guest identity checked against original ID</label><button type="submit">Confirm check-in</button></form>}{b.status === "checked_in" && <form action={checkOutBooking} className="booking-checkout"><input type="hidden" name="booking_id" value={b.id}/><input name="checkout_note" placeholder="Optional checkout note" maxLength={300}/><button type="submit">Check out guest</button></form>}{b.checked_in_at && <small>Checked in: {new Date(b.checked_in_at).toLocaleString("en-IN")}</small>}{b.checked_out_at && <small>Checked out: {new Date(b.checked_out_at).toLocaleString("en-IN")}</small>}</div></div>;
          })}{!bookings?.length && <p className="empty-note">No bookings yet. Booking operations will appear here when reservations start.</p>}</div></section>
        </div>
      </>}
      <p className="partner-footnote">Room availability is not advertised as live until physical-room inventory and booking controls are fully operational.</p>
    </div>
  </main>;
}
