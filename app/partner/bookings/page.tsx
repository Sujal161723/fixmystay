import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { checkInBooking, checkOutBooking, reassignBookingRoom } from "@/app/actions/partner";

type Params = { status?: string; error?: string };
const allowedStatuses = ["all", "hold", "confirmed", "checked_in", "checked_out", "cancelled", "expired"];

export default async function PartnerBookings({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const filter = allowedStatuses.includes(params.status ?? "all") ? (params.status ?? "all") : "all";
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");

  const { data: owned } = await supabase.from("hotels")
    .select("id,name,status").eq("owner_user_id", userId)
    .order("created_at", { ascending: false }).limit(1);
  let hotel = owned?.[0] ?? null;
  if (!hotel) {
    const { data: assignments } = await supabase.from("user_roles")
      .select("hotel_id").eq("user_id", userId).in("role", ["hotel_owner", "hotel_staff"]).limit(1);
    const hotelId = assignments?.[0]?.hotel_id;
    if (hotelId) {
      const { data } = await supabase.from("hotels").select("id,name,status").eq("id", hotelId).maybeSingle();
      hotel = data;
    }
  }
  if (!hotel) redirect("/partner/apply");

  const [{ data: bookings, error }, { data: rooms }] = await Promise.all([
    (() => {
      let q = supabase.from("bookings")
        .select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,room_id,checked_in_at,checked_out_at")
        .eq("hotel_id", hotel.id).order("check_in", { ascending: false }).limit(100);
      if (filter !== "all") q = q.eq("status", filter);
      return q;
    })(),
    supabase.from("rooms").select("id,room_code,room_category_id,operational_status,active")
      .eq("hotel_id", hotel.id).order("room_code"),
  ]);

  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format((paise ?? 0) / 100);
  const roomLabel = (id: string | null) => rooms?.find((r) => r.id === id)?.room_code ?? "Not assigned";
  const readyRooms = (rooms ?? []).filter((r) => r.active && ["ready", "available"].includes(r.operational_status));

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">PARTNER BOOKINGS</span><Link className="partner-signout" href="/partner/dashboard">Dashboard</Link><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <Link className="text-link" href="/partner/dashboard">← Property dashboard</Link>
      <div className="partner-heading"><div><p className="auth-kicker">RESERVATION OPERATIONS</p><h1>{hotel.name} · Bookings</h1><p>Review guest reservations and manage check-in/check-out operations.</p></div><span className={"status-pill " + (hotel.status === "approved" ? "approved" : "")}>{hotel.status}</span></div>
      {params.error && <p className="auth-error">{params.error}</p>}
      <section className="partner-panel">
        <div className="panel-heading"><h2>Filter reservations</h2><p>Showing up to 100 most recent bookings for this property.</p></div>
        <nav className="partner-actions">{allowedStatuses.map((s) => <Link key={s} className={filter === s ? "partner-chip" : "text-link"} href={s === "all" ? "/partner/bookings" : "/partner/bookings?status=" + s}>{s.replace(/_/g, " ")}</Link>)}</nav>
      </section>
      {error && <p className="auth-error">{error.message}</p>}
      <section className="partner-panel" style={{ marginTop: 16 }}>
        <div className="panel-heading"><h2>Reservations ({bookings?.length ?? 0})</h2></div>
        <div className="partner-list">
          {(bookings ?? []).map((b) => {
            const candidates = readyRooms.filter((r) => r.id !== b.room_id);
            return <article className="partner-list-row booking-row" key={b.id}>
              <div>
                <strong>{b.booking_code}</strong>
                <small>{b.guest_name} · {b.guest_phone}</small>
                <small>Check-in: {new Date(b.check_in).toLocaleString("en-IN")} · Check-out: {new Date(b.check_out).toLocaleString("en-IN")}</small>
                <small>Room: {roomLabel(b.room_id)} · Amount: {money(b.total_amount_paise)}</small>
                {["hold", "confirmed"].includes(b.status) && candidates.length > 0 && <form action={reassignBookingRoom} className="booking-reassign"><input type="hidden" name="booking_id" value={b.id}/><select name="room_id" defaultValue={candidates[0].id} aria-label={"Reassign " + b.booking_code}>{candidates.map((r) => <option key={r.id} value={r.id}>Room {r.room_code}</option>)}</select><button type="submit">Reassign room</button></form>}
              </div>
              <div className="booking-ops">
                <span className={"booking-status booking-" + b.status}>{b.status.replace(/_/g, " ")}</span>
                {b.status === "confirmed" && <form action={checkInBooking} className="booking-checkin"><input type="hidden" name="booking_id" value={b.id}/><label><input type="checkbox" name="identity_verified" value="yes" required/> Guest identity checked against original ID</label><button type="submit">Confirm check-in</button></form>}
                {b.status === "checked_in" && <form action={checkOutBooking} className="booking-checkout"><input type="hidden" name="booking_id" value={b.id}/><input name="checkout_note" placeholder="Optional checkout note" maxLength={300}/><button type="submit">Check out guest</button></form>}
                {b.checked_in_at && <small>Checked in: {new Date(b.checked_in_at).toLocaleString("en-IN")}</small>}
                {b.checked_out_at && <small>Checked out: {new Date(b.checked_out_at).toLocaleString("en-IN")}</small>}
              </div>
            </article>;
          })}
          {!bookings?.length && <p className="empty-note">No bookings found for this filter.</p>}
        </div>
      </section>
    </div>
  </main>;
}
