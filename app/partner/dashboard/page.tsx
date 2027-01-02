import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PartnerWorkspaceShell } from "@/components/partner/partner-workspace-shell";
import { updatePartnerProperty, updatePartnerAmenities, uploadPartnerHotelPhoto, deletePartnerHotelPhoto, setPartnerPrimaryPhoto } from "@/app/actions/partner-property";
import { createPhysicalRoom, createRatePlan, createRoomCategory, updateRoomOperationalStatus, reassignBookingRoom, checkInBooking, checkOutBooking, reviewCancellationRequest } from "@/app/actions/partner";

type Params = { submitted?: string; saved?: string; error?: string };

export default async function PartnerDashboard({ searchParams }: { searchParams: Promise<Params> }) {
  const { submitted, saved, error: message } = await searchParams;
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");

  // These bootstrap reads are independent; run them together to avoid
  // serializing two Supabase round trips on every partner dashboard visit.
  const [{ data: roleRows }, { data: ownedHotels }] = await Promise.all([
    supabase.from("user_roles").select("role,hotel_id").eq("user_id", userId),
    supabase.from("hotels")
      .select("id,name,status,city,state,pincode,address,locality,description,check_in_notes,cancellation_policy,owner_user_id,partner_review_note")
      .eq("owner_user_id", userId).order("created_at", { ascending: false }).limit(1),
  ]);
  let hotel = ownedHotels?.[0] ?? null;
  if (!hotel && roleRows?.length) {
    const hotelId = roleRows.find((r) => ["hotel_owner","hotel_staff"].includes(r.role))?.hotel_id;
    if (hotelId) {
      const { data } = await supabase.from("hotels").select("id,name,status,city,state,pincode,address,locality,description,check_in_notes,cancellation_policy,owner_user_id,partner_review_note").eq("id", hotelId).maybeSingle();
      hotel = data;
    }
  }
  if (!hotel) {
    return <PartnerWorkspaceShell active="/partner/dashboard" hotelName="Set up your property" hotelStatus="Onboarding" hasHotel={false}>
      <div className="partner-content">
        <div className="partner-heading"><div><p className="auth-kicker">WELCOME TO FIXMYSTAY PARTNER</p><h1>Your hotel workspace</h1><p>Your partner account is active. Start by submitting your hotel details and KYC documents.</p></div><span className="status-pill">Setup required</span></div>
        {message && <p className="auth-error">{message}</p>}
        <section className="partner-pending">
          <h2>Complete your property onboarding</h2>
          <p>You can sign in and use this dashboard before verification. Your property will remain private and cannot receive bookings until the required KYC documents and hotel listing are approved by FIXMYSTAY.</p>
          <div className="pending-steps"><span>01 · Partner account verified</span><span>02 · Submit hotel details</span><span>03 · Upload KYC documents</span><span>04 · Admin approval</span><span>05 · Configure rooms and pricing</span><span>06 · Go live</span></div>
          <p><Link className="primary-button" href="/partner/apply">Start hotel registration →</Link></p>
        </section>
      </div>
    </PartnerWorkspaceShell>;
  }

  const approved = hotel.status === "approved";
  const canManage = hotel.owner_user_id === userId || (roleRows ?? []).some((r) => r.hotel_id === hotel.id && r.role === "hotel_owner");
  const [{ data: categories }, { data: rooms }, { data: rates }, { data: bookings }, { data: cancellationRequests }, { data: photos }] = await Promise.all([
    supabase.from("room_categories").select("id,name,max_guests,amenities").eq("hotel_id", hotel.id).order("created_at"),
    supabase.from("rooms").select("id,room_code,operational_status,room_category_id,active").eq("hotel_id", hotel.id).order("room_code"),
    supabase.from("rate_plans").select("id,label,duration_minutes,price_paise,room_category_id,active").eq("hotel_id", hotel.id).order("duration_minutes"),
    supabase.from("bookings").select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,room_id,checked_in_at,checked_out_at,guest_id_verified_at").eq("hotel_id", hotel.id).order("check_in", { ascending: false }).limit(8),
    supabase.from("booking_cancellation_requests").select("id,booking_id,reason,status,created_at").eq("hotel_id", hotel.id).in("status", ["requested","under_review","approved_pending_refund"]).order("created_at", { ascending: false }).limit(20),
    supabase.from("hotel_photos").select("id,storage_path,caption,room_category_id,is_primary").eq("hotel_id", hotel.id).order("is_primary", { ascending: false }).order("created_at", { ascending: false }),
  ]);

  const photoUrls = await Promise.all((photos ?? []).map(async (p) => { const { data } = await supabase.storage.from("hotel-photos").createSignedUrl(p.storage_path, 3600); return { ...p, url: data?.signedUrl ?? null }; }));
  const status = hotel.status === "pending_review" ? "Pending review" : hotel.status === "rejected" ? "Needs changes / rejected" : hotel.status;
  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
  const categoryName = (id: string) => categories?.find((c) => c.id === id)?.name ?? "Room category";
  const readiness = [
    { label: "Property profile", detail: "Name, address, city and description", done: !!(hotel.name?.trim() && hotel.address?.trim() && hotel.city?.trim() && hotel.description?.trim()) },
    { label: "Room category", detail: "At least one room category created", done: (categories?.length ?? 0) > 0 },
    { label: "Physical room inventory", detail: "At least one active physical room", done: (rooms ?? []).some((room) => room.active) },
    { label: "Active rate plan", detail: "At least one active rate plan", done: (rates ?? []).some((rate) => rate.active) },
    { label: "Property photos", detail: "Upload at least one listing photo", done: (photos?.length ?? 0) > 0 },
    { label: "Room amenities", detail: "Add amenities to at least one room category", done: (categories ?? []).some((cat) => Array.isArray(cat.amenities) && cat.amenities.length > 0) },
  ];
  const readinessComplete = readiness.filter((item) => item.done).length;

  return <PartnerWorkspaceShell active="/partner/dashboard" hotelName={hotel.name} hotelStatus={status}>
      <div className="partner-content">
          
      <div className="partner-heading"><div><p className="auth-kicker">PROPERTY OPERATIONS</p><h1>{hotel.name}</h1><p>{hotel.city} · Property management workspace</p></div><span className={approved ? "status-pill approved" : "status-pill"}>{status}</span>{approved && <Link className="partner-signout" href={`/hotels/${hotel.id}`} target="_blank">Preview customer listing ↗</Link>}</div>
      {submitted === "1" && <p className="auth-success">Your property application was submitted for review.</p>}
      {saved && <p className="auth-success">{saved === "category" ? "Room category added." : saved === "room" ? "Physical room added." : saved === "rate" ? "Rate plan saved." : saved === "assignment" ? "Booking room reassigned." : saved === "checkin" ? "Guest checked in. Identity verification was logged." : saved === "checkout" ? "Guest checked out. Housekeeping can now process the room." : saved === "profile" ? "Property profile updated." : saved === "amenities" ? "Room amenities updated." : saved === "photo_deleted" ? "Photo deleted." : saved === "photo" ? "Photo settings saved." : "Housekeeping status updated."}</p>}
      {message && <p className="auth-error">{message}</p>}
      {approved && <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">GO-LIVE CHECKLIST</p><h2>Property readiness</h2><p>Complete these setup tasks to prepare your listing for customers. This tracker is guidance and does not override admin approval or booking availability checks.</p></div><strong>{readinessComplete}/{readiness.length} complete</strong></div><div className="partner-metrics"><article><strong>{Math.round(readinessComplete / readiness.length * 100)}%</strong><span>Setup progress</span></article><article><strong>{readiness.length-readinessComplete}</strong><span>Items remaining</span></article></div><div className="partner-list">{readiness.map((item) => <article className="partner-list-row" key={item.label}><div><strong>{item.label}</strong><small>{item.detail}</small></div><span className={item.done ? "status-pill approved" : "status-pill"}>{item.done ? "Complete" : "To do"}</span></article>)}</div></section>}
      {!approved ? <section className="partner-pending"><h2>{hotel.status === "rejected" ? "Changes required before approval" : "Property verification in progress"}</h2><p>{hotel.status === "rejected" ? "FIXMYSTAY has reviewed your application. Please follow the feedback below, update your documents in KYC, and resubmit for review." : "Room inventory and pricing setup unlock after FIXMYSTAY approves your property. This prevents unverified listings from becoming bookable."}</p>{hotel.status === "rejected" && hotel.partner_review_note && <div className="partner-panel"><strong>Admin review feedback</strong><p>{hotel.partner_review_note}</p><Link className="text-link" href="/partner/kyc">Open KYC & resubmit →</Link></div>}<div className="pending-steps"><span>01 · Application received</span><span>02 · Property verification</span><span>03 · Inventory setup</span><span>04 · Go live</span></div></section> : <>
        <section id="profile" className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">PROPERTY PROFILE</p><h2>Manage hotel details</h2><p>Keep public listing information accurate. Only property owners can edit.</p></div></div>{canManage ? <form action={updatePartnerProperty} className="partner-form"><label>Hotel name<input name="name" defaultValue={hotel.name} minLength={3} required/></label><label>Address<input name="address" defaultValue={hotel.address ?? ""} minLength={8} required/></label><div className="form-two"><label>Locality<input name="locality" defaultValue={hotel.locality ?? ""}/></label><label>City<input name="city" defaultValue={hotel.city} minLength={2} required/></label></div><div className="form-two"><label>State<input name="state" defaultValue={hotel.state} minLength={2} required/></label><label>PIN code<input name="pincode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} defaultValue={hotel.pincode ?? ""} placeholder="6-digit PIN code"/></label></div><label>Description<textarea name="description" rows={4} maxLength={3000} defaultValue={hotel.description ?? ""}/></label><label>Check-in instructions<textarea name="check_in_notes" rows={2} maxLength={1000} defaultValue={hotel.check_in_notes ?? ""}/></label><label>Cancellation policy<textarea name="cancellation_policy" rows={2} maxLength={2000} defaultValue={hotel.cancellation_policy ?? ""}/></label><button type="submit">Save property profile</button></form> : <p className="empty-note">Only the hotel owner can edit property details.</p>}</section>
        <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">PROPERTY MEDIA</p><h2>Hotel & room photos</h2><p>Upload JPG, PNG or WebP images up to 10 MB. Optionally link a photo to a room category.</p></div></div>{canManage ? <form action={uploadPartnerHotelPhoto} className="partner-form" encType="multipart/form-data"><label>Photo<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required/></label><label>Room category (optional)<select name="room_category_id" defaultValue=""><option value="">Hotel / common area</option>{categories?.map(cat=><option value={cat.id} key={cat.id}>{cat.name}</option>)}</select></label><label>Caption<input name="caption" maxLength={200} placeholder="Exterior, lobby, Deluxe room..."/></label><button type="submit">Upload photo</button></form> : <p className="empty-note">Hotel staff can view media but cannot upload or delete it.</p>}<div className="partner-list">{photoUrls.map(photo=><div className="partner-list-row" key={photo.id}><div><strong>{photo.caption || "Hotel photo"}</strong><small>{photo.room_category_id ? categoryName(photo.room_category_id) : "Hotel / common area"} · {photo.is_primary ? "Primary listing photo" : "Gallery photo"}</small>{photo.url && <a className="text-link" href={photo.url} target="_blank" rel="noreferrer">View image</a>}</div>{canManage && <div className="partner-actions">{!photo.is_primary && <form action={setPartnerPrimaryPhoto}><input type="hidden" name="photo_id" value={photo.id}/><button type="submit">Set primary</button></form>}<form action={deletePartnerHotelPhoto}><input type="hidden" name="photo_id" value={photo.id}/><button type="submit" className="secondary-button">Delete</button></form></div>}</div>)}{!photoUrls.length && <p className="empty-note">No property photos uploaded yet.</p>}</div></section>
        <section className="partner-panel"><div className="panel-heading"><div><p className="auth-kicker">ROOM FEATURES</p><h2>Amenities by room category</h2><p>Enter comma-separated features, for example AC, Wi-Fi, attached bathroom, TV.</p></div></div>{categories?.map(cat=><form action={updatePartnerAmenities} className="partner-form" key={cat.id}><input type="hidden" name="room_category_id" value={cat.id}/><label>{cat.name} amenities<input name="amenities" defaultValue={Array.isArray(cat.amenities) ? cat.amenities.join(", ") : ""} placeholder="AC, Wi-Fi, TV, attached bathroom"/></label><button type="submit" disabled={!canManage}>Save amenities</button></form>)}{!categories?.length && <p className="empty-note">Create a room category first to add amenities.</p>}</section>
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
    </PartnerWorkspaceShell>;
}
