import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format((paise || 0) / 100);
const DAY = 86400000;

export default async function PartnerReports() {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");
  const { data: owned } = await supabase.from("hotels").select("id,name,status")
    .eq("owner_user_id", userId).order("created_at", { ascending: false }).limit(1);
  let hotel = owned?.[0] ?? null;
  if (!hotel) {
    const { data: roles } = await supabase.from("user_roles").select("hotel_id")
      .eq("user_id", userId).in("role", ["hotel_owner", "hotel_staff"]).limit(1);
    if (roles?.[0]?.hotel_id) {
      const { data } = await supabase.from("hotels").select("id,name,status").eq("id", roles[0].hotel_id).maybeSingle();
      hotel = data;
    }
  }
  if (!hotel) redirect("/partner/apply");

  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = new Date(end.getTime() - 30 * DAY);
  const [{ data: rooms, error: roomError }, { data: bookings, error: bookingError }] = await Promise.all([
    supabase.from("rooms").select("id,active").eq("hotel_id", hotel.id),
    supabase.from("bookings").select("id,booking_code,check_in,check_out,status,total_amount_paise,created_at,room_id")
      .eq("hotel_id", hotel.id).lt("check_in", end.toISOString()).gt("check_out", start.toISOString())
      .order("check_in", { ascending: false }).limit(2000),
  ]);
  const roomCount = (rooms ?? []).filter(r => r.active).length;
  const rows = bookings ?? [];
  const paidStates = ["confirmed", "checked_in", "checked_out"];
  const startedInWindow = rows.filter(b => new Date(b.check_in).getTime() >= start.getTime() && new Date(b.check_in).getTime() < end.getTime());
  const revenue = startedInWindow.filter(b => paidStates.includes(b.status)).reduce((sum,b)=>sum+(b.total_amount_paise ?? 0),0);
  const completed = startedInWindow.filter(b=>b.status==="checked_out").length;
  const cancelled = startedInWindow.filter(b=>b.status==="cancelled").length;
  const pending = startedInWindow.filter(b=>["hold","confirmed"].includes(b.status)).length;
  // Count distinct room-nights, not booking durations: this avoids double-counting
  // overlapping records and includes stays that began before the reporting window.
  const occupiedNights = new Set<string>();
  for (const booking of rows) {
    if (!paidStates.includes(booking.status) || !booking.room_id) continue;
    const firstNight = Math.max(start.getTime(), new Date(booking.check_in).getTime());
    const lastNight = Math.min(end.getTime(), new Date(booking.check_out).getTime());
    for (let night = new Date(firstNight); night.getTime() < lastNight; night = new Date(night.getTime() + DAY)) {
      occupiedNights.add(booking.room_id + ":" + night.toISOString().slice(0, 10));
    }
  }
  const occupiedRoomDays = occupiedNights.size;
  const occupancy = roomCount ? Math.min(100,Math.round(occupiedRoomDays/(roomCount*30)*100)) : 0;
  const moneyLabel = money(revenue);
  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">PERFORMANCE REPORTS</span><Link className="partner-signout" href="/partner/dashboard">Dashboard</Link><Link className="partner-signout" href="/partner/bookings">Bookings</Link><Link className="partner-signout" href="/partner/calendar">Calendar</Link><Link className="partner-signout" href="/partner/payouts">Payouts</Link><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <Link className="text-link" href="/partner/dashboard">← Property dashboard</Link>
      <div className="partner-heading"><div><p className="auth-kicker">BUSINESS PERFORMANCE</p><h1>{hotel.name} · Reports</h1><p>Rolling 30-day booking and room performance summary.</p></div><span className={"status-pill "+(hotel.status==="approved"?"approved":"")}>{hotel.status}</span></div>
      {(roomError || bookingError) && <p className="auth-error">Some report data could not be loaded. Check your access or refresh.</p>}
      <section className="partner-metrics">
        <article><strong>{startedInWindow.length}</strong><span>Bookings started in window</span></article>
        <article><strong>{moneyLabel}</strong><span>Booking value · confirmed / stayed</span></article>
        <article><strong>{occupancy}%</strong><span>Estimated room occupancy</span></article>
        <article><strong>{completed}</strong><span>Completed stays</span></article>
      </section>
      <section className="partner-metrics">
        <article><strong>{pending}</strong><span>Hold / confirmed</span></article>
        <article><strong>{cancelled}</strong><span>Cancelled</span></article>
        <article><strong>{roomCount}</strong><span>Active rooms</span></article>
        <article><strong>{startedInWindow.filter(b=>paidStates.includes(b.status)).length ? money(Math.round(revenue/startedInWindow.filter(b=>paidStates.includes(b.status)).length)) : money(0)}</strong><span>Average booking value (₹)</span></article>
      </section>
      <section className="partner-panel">
        <div className="panel-heading"><div><p className="auth-kicker">RECENT ACTIVITY</p><h2>Latest reservations</h2><p>Reservations overlapping the last 30 days. Revenue and booking counts above include check-ins that started within the reporting window; revenue is booking value, not a bank-settled payout figure.</p></div></div>
        <div className="partner-list">{rows.slice(0,25).map(b=><article className="partner-list-row" key={b.id}><div><strong>{b.booking_code}</strong><small>Check-in {new Date(b.check_in).toLocaleDateString("en-IN")} · Check-out {new Date(b.check_out).toLocaleDateString("en-IN")}</small></div><div className="booking-ops"><span className={"booking-status booking-"+b.status}>{b.status.replace(/_/g," ")}</span><strong>{money(b.total_amount_paise)}</strong></div></article>)}{!rows.length && <p className="empty-note">No reservations in this reporting window.</p>}</div>
      </section>
      <p className="empty-note">Occupancy is based on distinct room-nights from room-assigned confirmed, checked-in and checked-out bookings, including stays that began before the window. It is not a financial settlement report; refer to payout statements for net payable amounts.</p>
    </div>
  </main>;
}
