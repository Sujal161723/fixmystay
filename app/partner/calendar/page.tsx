import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

type Params = { date?: string };
const DAY = 24 * 60 * 60 * 1000;
const isoDay = (value: Date) => value.toISOString().slice(0, 10);

export default async function PartnerCalendar({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const parsedDate = params.date && /^\\d{4}-\\d{2}-\\d{2}$/.test(params.date) ? new Date(params.date + "T00:00:00.000Z") : null;
  const requested = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
  const start = new Date(Date.UTC(requested.getUTCFullYear(), requested.getUTCMonth(), requested.getUTCDate()));
  const end = new Date(start.getTime() + 14 * DAY);
  const startIso = start.toISOString();
  const endIso = end.toISOString();

  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");

  const { data: owned } = await supabase.from("hotels").select("id,name,status")
    .eq("owner_user_id", userId).order("created_at", { ascending: false }).limit(1);
  let hotel = owned?.[0] ?? null;
  if (!hotel) {
    const { data: assignments } = await supabase.from("user_roles").select("hotel_id")
      .eq("user_id", userId).in("role", ["hotel_owner", "hotel_staff"]).limit(1);
    if (assignments?.[0]?.hotel_id) {
      const { data } = await supabase.from("hotels").select("id,name,status")
        .eq("id", assignments[0].hotel_id).maybeSingle();
      hotel = data;
    }
  }
  if (!hotel) redirect("/partner/apply");

  const [{ data: rooms, error: roomError }, { data: bookings, error: bookingError }] = await Promise.all([
    supabase.from("rooms").select("id,room_code,room_category_id,operational_status,active")
      .eq("hotel_id", hotel.id).eq("active", true).order("room_code"),
    supabase.from("bookings").select("id,booking_code,guest_name,check_in,check_out,status,room_id,hold_expires_at")
      .eq("hotel_id", hotel.id).in("status", ["hold", "confirmed", "checked_in"])
      .lt("check_in", endIso).gt("check_out", startIso).order("check_in"),
  ]);

  const days = Array.from({ length: 14 }, (_, i) => new Date(start.getTime() + i * DAY));
  const activeRooms = rooms ?? [];
  const now = Date.now();\n  const activeBookings = (bookings ?? []).filter((booking) => booking.status !== "hold" || (booking.hold_expires_at && new Date(booking.hold_expires_at).getTime() > now));
  const occupiedCell = (roomId: string, day: Date) => activeBookings.find((booking) =>
    booking.room_id === roomId &&
    new Date(booking.check_in).getTime() < day.getTime() + DAY &&
    new Date(booking.check_out).getTime() > day.getTime()
  );
  const occupied = activeRooms.reduce((sum, room) => sum + days.filter((day) => !!occupiedCell(room.id, day)).length, 0);
  const capacity = activeRooms.length * days.length;
  const percent = capacity ? Math.round((occupied / capacity) * 100) : 0;
  const move = (offset: number) => "/partner/calendar?date=" + isoDay(new Date(start.getTime() + offset * DAY));
  const dateLabel = (date: Date) => date.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">ROOM CALENDAR</span><Link className="partner-signout" href="/partner/dashboard">Dashboard</Link><Link className="partner-signout" href="/partner/bookings">Bookings</Link><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <Link className="text-link" href="/partner/dashboard">← Property dashboard</Link>
      <div className="partner-heading"><div><p className="auth-kicker">INVENTORY PLANNING</p><h1>{hotel.name} · Room calendar</h1><p>14-day room-level view based on active holds, confirmed reservations and checked-in stays.</p></div><span className={"status-pill " + (hotel.status === "approved" ? "approved" : "")}>{hotel.status}</span></div>
      <section className="partner-metrics">
        <article><strong>{activeRooms.length}</strong><span>Active rooms</span></article>
        <article><strong>{occupied}</strong><span>Occupied room-days</span></article>
        <article><strong>{capacity - occupied}</strong><span>Unoccupied room-days</span></article>
        <article><strong>{percent}%</strong><span>14-day occupancy</span></article>
      </section>
      <section className="partner-panel">
        <div className="panel-heading"><div><p className="auth-kicker">AVAILABILITY WINDOW</p><h2>{dateLabel(start)} – {dateLabel(new Date(end.getTime() - DAY))}</h2><p>Each cell shows the booking occupying that room for any part of the day. Check-in and check-out dates follow the booking interval.</p></div></div>
        <div className="partner-actions" style={{ marginBottom: 18, alignItems: "center" }}>
          <Link className="text-link" href={move(-14)}>← Previous 14 days</Link>
          <Link className="text-link" href="/partner/calendar">Today</Link>
          <Link className="text-link" href={move(14)}>Next 14 days →</Link>
        </div>
        {(roomError || bookingError) && <p className="auth-error">Could not load complete room availability. Refresh or contact support.</p>}
        {!activeRooms.length ? <p className="empty-note">No active physical rooms are configured yet. Add rooms from the property dashboard.</p> : <div style={{ overflowX: "auto", width: "100%" }}>
          <table style={{ width: "100%", minWidth: 980, borderCollapse: "separate", borderSpacing: 4, fontSize: 11 }}>
            <thead><tr><th style={{ textAlign: "left", padding: 10, position: "sticky", left: 0, background: "white" }}>Room</th>{days.map((day) => <th key={isoDay(day)} style={{ padding: 8, background: "#f3f6f1", borderRadius: 6 }}>{dateLabel(day)}</th>)}</tr></thead>
            <tbody>{activeRooms.map((room) => <tr key={room.id}>
              <th style={{ textAlign: "left", padding: 10, whiteSpace: "nowrap", position: "sticky", left: 0, background: "white" }}>Room {room.room_code}<small style={{ display: "block", color: "#68736e", fontWeight: 400 }}>{room.operational_status.replace(/_/g, " ")}</small></th>
              {days.map((day) => {
                const booking = occupiedCell(room.id, day);
                const blocked = ["cleaning", "inspection", "maintenance"].includes(room.operational_status);
                const label = booking ? booking.status === "hold" ? "Hold" : booking.status === "checked_in" ? "In stay" : "Booked" : blocked ? room.operational_status : "Free";
                const bg = booking ? booking.status === "hold" ? "#fff1d6" : booking.status === "checked_in" ? "#dceee6" : "#e7eefb" : blocked ? "#f2e8e5" : "#f1f5ef";
                return <td key={isoDay(day)} title={booking ? booking.booking_code + " · " + booking.guest_name : label} style={{ minWidth: 62, textAlign: "center", padding: "11px 5px", background: bg, borderRadius: 5, color: "#26352e" }}>{label}</td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>}
        <p className="empty-note" style={{ marginTop: 14 }}>Note: This is an operational occupancy view, not a live sellable-inventory guarantee. New bookings are still validated by the server-side availability and database overlap controls.</p>
      </section>
    </div>
  </main>;
}
