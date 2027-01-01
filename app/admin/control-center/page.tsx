import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

type HotelRow = { id: string; name: string; city: string; status: string };
type BookingRow = {
  id: string; booking_code: string; guest_name: string; guest_phone: string;
  total_amount_paise: number; status: string; hotel_id: string;
  check_in: string; check_out: string; created_at: string;
};
type RoomRow = { id: string; hotel_id: string; room_code: string; operational_status: string; active: boolean };
type TicketRow = { id: string; ticket_code: string; subject: string; priority: string; status: string; created_at: string };

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
const shortDate = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
const fullDate = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export default async function SuperadminControlCenter() {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: roles } = await supabase.from("user_roles").select("role,hotel_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).limit(1);
  if (!roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const now = new Date();
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart); dayEnd.setDate(dayEnd.getDate() + 1);
  const weekStart = new Date(dayStart); weekStart.setDate(weekStart.getDate() - 6);

  const [hotelR, bookingCountR, recentR, todayR, trendR, roomR, kycR, payoutR, ticketR, arrivalsR, departuresR] = await Promise.all([
    supabase.from("hotels").select("id,name,city,status").order("created_at", { ascending: false }),
    supabase.from("bookings").select("id", { count: "exact", head: true }),
    supabase.from("bookings").select("id,booking_code,guest_name,guest_phone,total_amount_paise,status,hotel_id,check_in,check_out,created_at").order("created_at", { ascending: false }).limit(8),
    supabase.from("bookings").select("id,total_amount_paise,status,created_at").gte("created_at", dayStart.toISOString()).lt("created_at", dayEnd.toISOString()).limit(1000),
    supabase.from("bookings").select("id,total_amount_paise,status,created_at").gte("created_at", weekStart.toISOString()).lt("created_at", dayEnd.toISOString()).limit(2000),
    supabase.from("rooms").select("id,hotel_id,room_code,operational_status,active").eq("active", true).order("room_code").limit(2000),
    supabase.from("hotel_kyc_documents").select("id", { count: "exact", head: true }).eq("verification_status", "pending"),
    supabase.from("hotel_payouts").select("id,net_payable_paise,commission_paise,status").in("status", ["draft", "approved", "processing", "on_hold"]).limit(500),
    supabase.from("support_tickets").select("id,ticket_code,subject,priority,status,created_at").in("status", ["open", "in_progress", "waiting_customer"]).order("created_at", { ascending: false }).limit(6),
    supabase.from("bookings").select("id,booking_code,guest_name,guest_phone,total_amount_paise,status,hotel_id,check_in,check_out,created_at").gte("check_in", dayStart.toISOString()).lt("check_in", dayEnd.toISOString()).in("status", ["confirmed", "checked_in"]).order("check_in").limit(8),
    supabase.from("bookings").select("id,booking_code,guest_name,guest_phone,total_amount_paise,status,hotel_id,check_in,check_out,created_at").gte("check_out", dayStart.toISOString()).lt("check_out", dayEnd.toISOString()).in("status", ["checked_in", "checked_out"]).order("check_out").limit(8),
  ]);

  const hotels = (hotelR.data ?? []) as HotelRow[];
  const bookings = (recentR.data ?? []) as BookingRow[];
  const today = todayR.data ?? [];
  const trend = trendR.data ?? [];
  const rooms = (roomR.data ?? []) as RoomRow[];
  const payouts = payoutR.data ?? [];
  const tickets = (ticketR.data ?? []) as TicketRow[];
  const arrivals = (arrivalsR.data ?? []) as BookingRow[];
  const departures = (departuresR.data ?? []) as BookingRow[];
  const pendingHotels = hotels.filter(h => ["draft", "pending_review"].includes(h.status)).length;
  const approvedHotels = hotels.filter(h => h.status === "approved").length;
  const suspendedHotels = hotels.filter(h => h.status === "suspended").length;
  const confirmedToday = today.filter(b => ["confirmed", "checked_in", "checked_out"].includes(b.status));
  const revenueToday = confirmedToday.reduce((sum, b) => sum + Number(b.total_amount_paise), 0);
  const readyRooms = rooms.filter(r => ["ready", "available"].includes(r.operational_status)).length;
  const occupancyRate = rooms.length ? Math.round(occupiedRooms / rooms.length * 100) : 0;
  const cleanReadyRate = rooms.length ? Math.round(readyRooms / rooms.length * 100) : 0;
  const occupiedRooms = rooms.filter(r => r.operational_status === "occupied").length;
  const cleaningRooms = rooms.filter(r => r.operational_status === "cleaning").length;
  const maintenanceRooms = rooms.filter(r => r.operational_status === "maintenance").length;
  const openPayout = payouts.reduce((sum, p) => sum + Number(p.net_payable_paise), 0);
  const commission = payouts.reduce((sum, p) => sum + Number(p.commission_paise), 0);
  const errors = [hotelR.error, bookingCountR.error, recentR.error, todayR.error, trendR.error, roomR.error, kycR.error, payoutR.error, ticketR.error, arrivalsR.error, departuresR.error].filter(Boolean);
  const hotelName = (id: string) => hotels.find(h => h.id === id)?.name ?? "Property";
  const dayPoints = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart); date.setDate(weekStart.getDate() + index);
    const key = date.toISOString().slice(0, 10);
    const rows = trend.filter(b => new Date(b.created_at).toISOString().slice(0, 10) === key);
    return { label: date.toLocaleDateString("en-IN", { weekday: "short" }), count: rows.length, revenue: rows.filter(b => ["confirmed", "checked_in", "checked_out"].includes(b.status)).reduce((sum, b) => sum + Number(b.total_amount_paise), 0) };
  });
  const maxCount = Math.max(1, ...dayPoints.map(p => p.count));
  const maxRevenue = Math.max(1, ...dayPoints.map(p => p.revenue));
  const navGroups = [
    { label: "WORKSPACE", items: [{ label: "Dashboard", href: "/admin/control-center", icon: "▦" }] },
    { label: "OPERATIONS", items: [
      { label: "Hotels & properties", href: "/admin/hotels", icon: "⌂" },
      { label: "Partner onboarding", href: "/admin/partner-onboarding", icon: "◷" },
      { label: "Partner verification", href: "/admin/partner-verification", icon: "▣" },
      { label: "Bookings", href: "/admin/bookings", icon: "▤" },
      { label: "Rooms & inventory", href: "/admin/hotels", icon: "▥" },
      { label: "Guests & customers", href: "/admin/customers", icon: "♙" },
      { label: "Rates & occupancy", href: "/admin/hotels", icon: "◫" },
      { label: "Housekeeping", href: "/admin/hotels", icon: "✓" },
      { label: "Analytics & reports", href: "/admin/finance", icon: "▥" },
      { label: "Reviews & feedback", href: "/admin/reviews", icon: "☆" },
    ] },
    { label: "FINANCE & SUPPORT", items: [
      { label: "Payments & reconciliation", href: "/admin/payment-reconciliation", icon: "₹" },
      { label: "Finance & payouts", href: "/admin/finance", icon: "⇄" },
      { label: "GST & invoices", href: "/admin/gst-reconciliation", icon: "▤" },
      { label: "Cancellation & refunds", href: "/admin/cancellations", icon: "↩" },
      { label: "Support desk", href: "/admin/support", icon: "◉" },
      { label: "Notifications", href: "/admin/notifications", icon: "♧" },
    ] },
    { label: "ADMINISTRATION", items: [
      { label: "Staff & permissions", href: "/admin/staff", icon: "♙" },
      { label: "Audit logs", href: "/admin/audit-logs", icon: "≡" },
      { label: "Platform settings", href: "/admin/settings", icon: "⚙" },
    ] },
  ];

  return <main className="admin-console admin-console-v2">
    <aside className="admin-sidebar">
      <Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>SUPER ADMIN</small></span></Link>
      <nav aria-label="Admin navigation" className="admin-side-nav">
        {navGroups.map(group => <section key={group.label}><div className="admin-nav-label">{group.label}</div>{group.items.map(item => <Link key={item.label} className={"admin-nav" + (item.label === "Dashboard" ? " active" : "")} href={item.href}><span>{item.icon}</span>{item.label}{item.label === "Bookings" && bookingCountR.count ? <i>{bookingCountR.count}</i> : null}</Link>)}</section>)}
      </nav>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot" /> Supabase connected<small>Restricted Super Admin workspace</small></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar admin-topbar-v2">
        <form action="/admin/bookings" method="get" className="admin-global-search"><span>⌕</span><input name="q" aria-label="Search bookings and guests" placeholder="Search bookings, guests or mobile…" /><kbd>Enter</kbd></form>
        <div className="admin-top-actions"><Link className="admin-top-icon" href="/admin/notifications" aria-label="Notifications">♧</Link><span className="admin-date-chip">Today · {now.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span><Link className="admin-top-action" href="/admin/bookings">View bookings</Link><div className="admin-user"><span>SA</span><div><strong>Super Admin</strong><small>Platform administrator</small></div></div><form action={signOut}><button className="admin-logout">Sign out</button></form></div>
      </header>
      <div className="admin-page admin-page-v2">
        <div className="admin-page-heading"><div><p>FIXMYSTAY · PLATFORM OPERATIONS</p><h1>Admin Dashboard</h1><span>Live overview of properties, bookings, rooms and platform operations.</span></div><Link className="admin-primary-link" href="/admin/hotels">Manage properties ↗</Link></div>
        {errors.length > 0 && <div className="admin-alert">Some live data could not be loaded. Figures may be incomplete. {errors.map(e => e?.message).join(" · ")}</div>}
        <section className="admin-kpis admin-kpis-v2">
          <article className="admin-kpi"><div><span>Total bookings</span><b>▤</b></div><strong>{bookingCountR.count ?? 0}</strong><small>All recorded bookings</small></article>
          <article className="admin-kpi"><div><span>Room occupancy</span><b>◫</b></div><strong>{occupancyRate}%</strong><small>{occupiedRooms} occupied of {rooms.length} active rooms</small></article>
          <article className="admin-kpi"><div><span>Today's confirmed revenue</span><b>₹</b></div><strong>{money(revenueToday)}</strong><small>{confirmedToday.length} confirmed / stay bookings today</small></article>
          <article className="admin-kpi"><div><span>Arrivals & departures</span><b>⇄</b></div><strong>{arrivals.length} · {departures.length}</strong><small>Check-ins · Check-outs scheduled today</small></article>
          <article className="admin-kpi"><div><span>Clean & ready</span><b>✓</b></div><strong>{cleanReadyRate}%</strong><small>{readyRooms} ready · {cleaningRooms} cleaning · {maintenanceRooms} maintenance</small></article>
        </section>
        <section className="admin-dashboard-grid">
          <div className="admin-surface admin-trend-panel">
            <div className="admin-surface-head"><div><p>LAST 7 DAYS · LIVE RECORDS</p><h2>Booking & revenue trends</h2></div><Link href="/admin/bookings">All bookings ↗</Link></div>
            <div className="admin-chart-legend"><span><i className="legend-bookings" /> Bookings</span><span><i className="legend-revenue" /> Confirmed revenue</span></div>
            <div className="admin-trend-chart">{dayPoints.map(point => <div className="admin-trend-day" key={point.label}><div className="admin-trend-bars"><span className="trend-booking-bar" style={{ height: (point.count / maxCount * 100) + "%" }} title={point.count + " bookings"} /><span className="trend-revenue-bar" style={{ height: (point.revenue / maxRevenue * 100) + "%" }} title={money(point.revenue)} /></div><small>{point.label}</small><b>{point.count}</b></div>)}</div>
            <div className="admin-chart-footnote">Bar heights are scaled independently for booking count and confirmed revenue. No sample values.</div>
          </div>
          <div className="admin-surface admin-room-panel">
            <div className="admin-surface-head"><div><p>LIVE INVENTORY</p><h2>Room status & availability</h2></div><Link href="/admin/hotels">Manage ↗</Link></div>
            <div className="admin-room-total"><strong>{rooms.length}</strong><span>Active rooms across properties</span></div>
            <div className="admin-room-status-list">
              <div><i className="room-ready" /><span>Ready / available</span><b>{readyRooms}</b></div>
              <div><i className="room-occupied" /><span>Occupied</span><b>{occupiedRooms}</b></div>
              <div><i className="room-cleaning" /><span>Cleaning</span><b>{cleaningRooms}</b></div>
              <div><i className="room-maintenance" /><span>Maintenance</span><b>{maintenanceRooms}</b></div>
            </div>
            <div className="admin-room-note">Room readiness is based on current operational status, not a calculated occupancy forecast.</div>
          </div>
        </section>
        <section className="admin-dashboard-grid admin-dashboard-grid-lower">
          <div className="admin-surface admin-recent-panel">
            <div className="admin-surface-head"><div><p>BOOKING ACTIVITY</p><h2>Recent bookings</h2></div><Link href="/admin/bookings">View all ↗</Link></div>
            <div className="admin-table-wrap"><table className="admin-booking-table"><thead><tr><th>Booking / Guest</th><th>Property</th><th>Stay dates</th><th>Status</th><th>Amount</th></tr></thead><tbody>
              {bookings.map(b => <tr key={b.id}><td><Link href={"/admin/bookings/" + b.id}>{b.booking_code}</Link><small>{b.guest_name}</small></td><td>{hotelName(b.hotel_id)}</td><td>{shortDate(b.check_in)} – {shortDate(b.check_out)}</td><td><span className={"booking-status booking-" + b.status}>{b.status.replace(/_/g, " ")}</span></td><td>{money(Number(b.total_amount_paise))}</td></tr>)}
              {!bookings.length && <tr><td colSpan={5} className="admin-table-empty">No bookings recorded yet. New customer bookings will appear here.</td></tr>}
            </tbody></table></div>
          </div>
          <div className="admin-right-stack">
            <div className="admin-surface">
              <div className="admin-surface-head"><div><p>ROOM OPERATIONS</p><h2>Housekeeping & tasks</h2></div><Link href="/admin/hotels">Room inventory ↗</Link></div>
              {[{label:"Rooms needing cleaning",count:cleaningRooms,tone:"amber"},{label:"Rooms under maintenance",count:maintenanceRooms,tone:"rose"},{label:"Rooms occupied",count:occupiedRooms,tone:"blue"}].map(item => <div className="admin-task-row" key={item.label}><i className={"task-dot " + item.tone} /><span>{item.label}</span><b>{item.count}</b></div>)}
              <p className="admin-room-note">Housekeeping figures reflect room operational statuses. Task assignment is managed in the partner room workflow.</p>
            </div>
            <div className="admin-surface">
              <div className="admin-surface-head"><div><p>ARRIVALS</p><h2>Upcoming arrivals today</h2></div><Link href="/admin/bookings">Bookings ↗</Link></div>
              {arrivals.map(a => <div className="admin-arrival-row" key={a.id}><div><strong>{a.guest_name}</strong><small>{a.booking_code} · {hotelName(a.hotel_id)}</small></div><span>{new Date(a.check_in).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span></div>)}
              {!arrivals.length && <p className="admin-empty">No confirmed arrivals scheduled today.</p>}
            </div>
            <div className="admin-surface">
              <div className="admin-surface-head"><div><p>NEEDS ATTENTION</p><h2>Operations queue</h2></div><Link href="/admin/support">Support ↗</Link></div>
              <div className="admin-task-row"><i className="task-dot amber" /><span>Pending partner KYC</span><b>{kycR.count ?? 0}</b></div>
              <div className="admin-task-row"><i className="task-dot rose" /><span>Open support tickets</span><b>{tickets.length}</b></div>
              <div className="admin-task-row"><i className="task-dot green" /><span>Open payout value</span><b>{money(openPayout)}</b></div>
              <div className="admin-task-row"><i className="task-dot blue" /><span>Commission in open batches</span><b>{money(commission)}</b></div>
              <div className="admin-quick-links"><Link href="/admin/partner-verification">Review KYC</Link><Link href="/admin/finance">Open finance</Link></div>
            </div>
          </div>
        </section>
        <div className="admin-footer-note">Live Supabase records only. No fabricated bookings, revenue, occupancy or housekeeping tasks.</div>
      </div>
    </section>
  </main>;
}
