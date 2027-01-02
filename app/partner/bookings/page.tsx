import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PartnerWorkspaceShell } from "@/components/partner/partner-workspace-shell";
import { checkInBooking, checkOutBooking, reassignBookingRoom } from "@/app/actions/partner";

type Params = { status?: string; error?: string; q?: string; from?: string; to?: string; page?: string };
const allowedStatuses = ["all", "hold", "confirmed", "checked_in", "checked_out", "cancelled", "expired"];

export default async function PartnerBookings({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const filter = allowedStatuses.includes(params.status ?? "all") ? (params.status ?? "all") : "all";
  const search = (params.q ?? "").trim().replace(/[^\p{L}\p{N}\s@.+_-]/gu, "").slice(0, 80);
  const validDate = (value?: string) => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
  const from = validDate(params.from) ? params.from! : "";
  const to = validDate(params.to) ? params.to! : "";
  const dateRangeValid = !from || !to || from <= to;
  const pageSize = 20;
  const requestedPage = Math.max(1, Math.min(10000, Number.parseInt(params.page ?? "1", 10) || 1));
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

  const [{ data: bookings, error, count }, { data: rooms }] = await Promise.all([
    (() => {
      let q = supabase.from("bookings")
        .select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,room_id,checked_in_at,checked_out_at", { count: "exact" })
        .eq("hotel_id", hotel.id).order("check_in", { ascending: false });
      if (filter !== "all") q = q.eq("status", filter);
      if (search) q = q.or("booking_code.ilike.%"+search+"%,guest_name.ilike.%"+search+"%,guest_phone.ilike.%"+search+"%");
      if (dateRangeValid && from) q = q.gte("check_in", from + "T00:00:00");
      if (dateRangeValid && to) q = q.lte("check_in", to + "T23:59:59.999");
      return q.range((requestedPage - 1) * pageSize, requestedPage * pageSize - 1);
    })(),
    supabase.from("rooms").select("id,room_code,room_category_id,operational_status,active")
      .eq("hotel_id", hotel.id).order("room_code"),
  ]);

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  // The count query above already returns the requested page. Reuse it on
  // normal navigation instead of issuing the same bookings query twice.
  // Only re-fetch when an out-of-range page must be clamped to the last page.
  let pageBookings = bookings;
  let pageError = error;
  if (requestedPage > totalPages) {
    let lastPageQuery = supabase.from("bookings")
      .select("id,booking_code,guest_name,guest_phone,check_in,check_out,status,total_amount_paise,room_id,checked_in_at,checked_out_at")
      .eq("hotel_id", hotel.id).order("check_in", { ascending: false });
    if (filter !== "all") lastPageQuery = lastPageQuery.eq("status", filter);
    if (search) lastPageQuery = lastPageQuery.or("booking_code.ilike.%"+search+"%,guest_name.ilike.%"+search+"%,guest_phone.ilike.%"+search+"%");
    if (dateRangeValid && from) lastPageQuery = lastPageQuery.gte("check_in", from + "T00:00:00");
    if (dateRangeValid && to) lastPageQuery = lastPageQuery.lte("check_in", to + "T23:59:59.999");
    const result = await lastPageQuery.range((page - 1) * pageSize, page * pageSize - 1);
    pageBookings = result.data;
    pageError = result.error;
  }
  const queryString = (nextPage: number) => {
    const values = new URLSearchParams();
    if (filter !== "all") values.set("status", filter);
    if (search) values.set("q", search);
    if (from) values.set("from", from);
    if (to) values.set("to", to);
    values.set("page", String(nextPage));
    return "/partner/bookings?" + values.toString();
  };
  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format((paise ?? 0) / 100);
  const roomLabel = (id: string | null) => rooms?.find((r) => r.id === id)?.room_code ?? "Not assigned";
  const readyRooms = (rooms ?? []).filter((r) => r.active && ["ready", "available"].includes(r.operational_status));

  return <PartnerWorkspaceShell active="/partner/bookings" hotelName={hotel.name} hotelStatus={hotel.status}>
      <Link className="text-link" href="/partner/dashboard">← Property dashboard</Link>
      <div className="partner-heading"><div><p className="auth-kicker">RESERVATION OPERATIONS</p><h1>{hotel.name} · Bookings</h1><p>Review guest reservations and manage check-in/check-out operations.</p></div><span className={"status-pill " + (hotel.status === "approved" ? "approved" : "")}>{hotel.status}</span></div>
      {params.error && <p className="auth-error">{params.error}</p>}
      {!dateRangeValid && <p className="auth-error">Check-in start date must be on or before the end date.</p>}
      <section className="partner-panel">
        <div className="panel-heading"><h2>Find reservations</h2><p>Search by booking code, guest name or phone. Filter by check-in date and status.</p></div>
        <form method="get" action="/partner/bookings" className="partner-form">
          <label>Search<input name="q" defaultValue={search} placeholder="Booking code, guest name or phone"/></label>
          <div className="form-two"><label>Check-in from<input type="date" name="from" defaultValue={from}/></label><label>Check-in to<input type="date" name="to" defaultValue={to}/></label></div>
          <label>Booking status<select name="status" defaultValue={filter}>{allowedStatuses.map(s=><option key={s} value={s}>{s.replace(/_/g," ")}</option>)}</select></label>
          <button type="submit">Apply filters</button><Link className="text-link" href="/partner/bookings">Clear filters</Link>
        </form>
      </section>
      {(error || pageError) && <p className="auth-error">{(error || pageError)?.message}</p>}
      <section className="partner-panel" style={{ marginTop: 16 }}>
        <div className="panel-heading"><h2>Reservations ({total})</h2><p>Page {page} of {totalPages} · {pageBookings?.length ?? 0} shown</p></div>
        <div className="partner-list">
          {(pageBookings ?? []).map((b) => {
            const candidates = readyRooms.filter((r) => r.id !== b.room_id);
            return <article className="partner-list-row booking-row" key={b.id}>
              <div>
                <Link className="text-link" href={"/partner/bookings/" + b.id}><strong>{b.booking_code}</strong></Link>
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
          {!pageBookings?.length && <p className="empty-note">No bookings found for these filters.</p>}
        </div>
        <div className="partner-actions" style={{marginTop:16,alignItems:"center"}}>
          {page > 1 && <Link className="text-link" href={queryString(page - 1)}>← Previous</Link>}
          <span className="partner-chip">Page {page} / {totalPages}</span>
          {page < totalPages && <Link className="text-link" href={queryString(page + 1)}>Next →</Link>}
        </div>
      </section>
  </PartnerWorkspaceShell>;
}
