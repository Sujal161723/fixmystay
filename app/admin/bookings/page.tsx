import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AdminWorkspaceShell } from "@/components/admin/admin-workspace-shell";
import { adminReassignBookingRoom } from "@/app/actions/admin-bookings";
import { approveCancellationAndIssueRefund } from "@/app/actions/admin";

type Booking = { id: string; booking_code: string; guest_name: string; guest_phone: string; check_in: string; check_out: string; status: string; total_amount_paise: number; hotel_id: string; room_id: string; };
type Room = { id: string; hotel_id: string; room_code: string; operational_status: string; active: boolean; };
type Cancellation = { id: string; booking_id: string; reason: string; status: string; created_at: string; };

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
const date = (value: string) => new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

export default async function AdminBookings({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; q?: string; status?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { data: bookings, error } = await supabase.from("bookings")
    .select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,hotel_id,room_id")
    .order("created_at", { ascending: false }).limit(300);
  const bookingRows = (bookings ?? []) as Booking[];
  const hotelIds = [...new Set(bookingRows.map((booking) => booking.hotel_id).filter(Boolean))];
  const roomIds = [...new Set(bookingRows.map((booking) => booking.room_id).filter(Boolean))];
  const bookingIds = bookingRows.map((booking) => booking.id);
  // Load only related records for the recent booking set, rather than every
  // hotel and every active room in the marketplace.
  const [{ data: hotels }, { data: rooms }, { data: cancellations }] = await Promise.all([
    hotelIds.length ? supabase.from("hotels").select("id,name").in("id", hotelIds) : Promise.resolve({ data: [] }),
    roomIds.length ? supabase.from("rooms").select("id,hotel_id,room_code,operational_status,active").in("id", roomIds).eq("active", true).order("room_code") : Promise.resolve({ data: [] }),
    bookingIds.length ? supabase.from("booking_cancellation_requests").select("id,booking_id,reason,status,created_at").in("booking_id", bookingIds).in("status", ["requested", "under_review"]).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const allRows = bookingRows;
  const query = (params.q ?? "").trim().toLowerCase();
  const allowedStatuses = ["hold","confirmed","checked_in","checked_out","cancelled","expired","refunded"];
  const statusFilter = allowedStatuses.includes(params.status ?? "") ? params.status : "";
  const rows = allRows.filter(b => (!statusFilter || b.status === statusFilter) && (!query || [b.booking_code,b.guest_name,b.guest_phone].some(v => v.toLowerCase().includes(query))));
  const roomRows = (rooms ?? []) as Room[];
  const cancelRows = (cancellations ?? []) as Cancellation[];
  const hotelName = (id: string) => hotels?.find(h => h.id === id)?.name ?? "Property";
  const roomName = (id: string) => roomRows.find(r => r.id === id)?.room_code ?? "Unassigned";
  const availableFor = (booking: Booking) => roomRows.filter(r => r.hotel_id === booking.hotel_id && r.id !== booking.room_id && ["ready", "available"].includes(r.operational_status));
  return <AdminWorkspaceShell active="/admin/bookings">

      <div className="partner-heading"><div><p className="auth-kicker">SUPER ADMIN · LIVE RECORDS</p><h1>Booking operations</h1><p>Review bookings, reassign rooms and process eligible cancellation refunds.</p></div><Link className="text-link" href="/admin/control-center">← Control center</Link></div>
      {params.error && <p className="auth-error">{params.error}</p>}
      {params.saved === "reassigned" && <p className="auth-success">Room assignment updated.</p>}
      <section className="partner-metrics"><article><strong>{rows.length}</strong><span>Recent bookings</span></article><article><strong>{rows.filter(b=>b.status==="confirmed").length}</strong><span>Confirmed</span></article><article><strong>{rows.filter(b=>b.status==="checked_in").length}</strong><span>Checked in</span></article><article><strong>{cancelRows.length}</strong><span>Open cancellations</span></article></section>
      <section className="partner-panel"><div className="panel-heading"><h2>Recent bookings</h2><p>Showing up to 300 latest live records. Search and filter within this recent set.</p></div><form method="get" className="partner-form"><div className="form-two"><label>Search booking / guest / mobile<input name="q" defaultValue={params.q??""} placeholder="Booking reference or guest"/></label><label>Status<select name="status" defaultValue={statusFilter}><option value="">All statuses</option><option value="hold">Hold</option><option value="confirmed">Confirmed</option><option value="checked_in">Checked in</option><option value="checked_out">Checked out</option><option value="cancelled">Cancelled</option><option value="expired">Expired</option><option value="refunded">Refunded</option></select></label></div><button type="submit">Apply filters</button><Link className="text-link" href="/admin/bookings">Clear filters</Link></form><p className="partner-footnote">Matching bookings: {rows.length}</p>
        {error && <p className="auth-error">Bookings could not be loaded: {error.message}</p>}
        <div className="partner-list">{rows.map(booking => {
          const cancellation = cancelRows.find(c => c.booking_id === booking.id);
          const choices = availableFor(booking);
          return <article className="partner-list-row booking-row" key={booking.id} style={{alignItems:"flex-start",gap:16,flexWrap:"wrap"}}>
            <div style={{display:"grid",gap:5,flex:"1 1 240px"}}><strong><Link className="text-link" href={"/admin/bookings/"+booking.id}>{booking.booking_code}</Link></strong><small>{booking.guest_name} · {booking.guest_phone}</small><small>{hotelName(booking.hotel_id)} · Room {roomName(booking.room_id)}</small><small>{date(booking.check_in)} – {date(booking.check_out)}</small><strong>{money(Number(booking.total_amount_paise))}</strong></div>
            <div className="booking-ops" style={{minWidth:240}}><span className={"booking-status booking-"+booking.status}>{booking.status.replace(/_/g," ")}</span>
              {["hold","confirmed"].includes(booking.status) && choices.length > 0 && <form action={adminReassignBookingRoom} className="partner-form"><input type="hidden" name="booking_id" value={booking.id}/><label>Reassign to ready room<select name="room_id" required defaultValue=""><option value="" disabled>Select room</option>{choices.map(room=><option key={room.id} value={room.id}>{room.room_code} · {room.operational_status}</option>)}</select></label><button type="submit">Reassign room</button></form>}
              {cancellation && <div className="partner-form"><strong>Cancellation: {cancellation.status}</strong><small>{cancellation.reason}</small>{cancellation.status==="under_review"&&<form action={approveCancellationAndIssueRefund}><input type="hidden" name="cancellation_request_id" value={cancellation.id}/><button type="submit">Approve & initiate full refund</button></form>}</div>}
            </div>
          </article>;
        })}{!rows.length&&!error&&<p className="empty-note">No live bookings found.</p>}</div>
      </section>
      <p className="partner-footnote">Manual booking creation is intentionally not enabled in this release: it must use the existing availability hold, payment and booking confirmation workflow rather than directly inserting a confirmed booking.</p>
  </AdminWorkspaceShell>;
}
