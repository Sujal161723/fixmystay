import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBookingHold } from "@/app/actions/booking";

type SearchParams = { city?: string; check_in?: string; duration?: string; error?: string };\ntype AvailableRoom = { room_id: string; rate_plan_id: string; hotel_id: string; hotel_name: string; locality: string | null; city: string; room_category_name: string; max_guests: number; rate_label: string; duration_minutes: number; price_paise: number };

function indiaIso(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(value + ":00+05:30");
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const city = (params.city ?? "Nagpur").trim();
  const checkInInput = params.check_in ?? "";
  const duration = Number(params.duration ?? "720");
  const checkIn = indiaIso(checkInInput);
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  if (authError || !claims?.claims?.sub) redirect("/login?next=%2Fsearch");

  let rooms: AvailableRoom[] = [];
  let searchError = params.error ?? "";
  if (checkIn && Number.isInteger(duration) && duration >= 60 && duration <= 4320) {
    const { data, error } = await supabase.rpc("customer_search_available_rooms", {
      p_city: city, p_check_in: checkIn, p_duration_minutes: duration,
    });
    if (error) searchError = error.message;
    else rooms = data ?? [];
  }

  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
  return <main className="search-page">
    <header className="partner-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><Link href="/account" className="partner-signout">My account</Link></header>
    <section className="search-content">
      <p className="auth-kicker">LIVE INVENTORY SEARCH</p><h1>Find your room.</h1>
      <p className="search-intro">Only approved properties, active rate plans and ready rooms are returned. Availability is checked against physical room bookings.</p>
      <form className="search-filters" method="get">
        <label>City<input name="city" defaultValue={city} required /></label>
        <label>Check-in (India time)<input name="check_in" type="datetime-local" defaultValue={checkInInput} required /></label>
        <label>Stay duration<select name="duration" defaultValue={String(duration)}><option value="180">3 hours</option><option value="360">6 hours</option><option value="540">9 hours</option><option value="720">12 hours</option><option value="1440">24 hours</option></select></label>
        <button type="submit">Search available rooms</button>
      </form>
      {searchError && <p className="auth-error">{searchError}</p>}
      {checkIn && <p className="search-result-count">{rooms.length} available room option(s) found for {city}.</p>}
      <div className="search-results">
        {rooms.map((room) => <article className="search-result-card" key={room.room_id + room.rate_plan_id}>
          <div><span className="status-pill approved">Available to request</span><h2>{room.hotel_name}</h2><p>{room.locality ? room.locality + ", " : ""}{room.city}</p><h3>{room.room_category_name}</h3><p>Up to {room.max_guests} guests · {room.rate_label} · {room.duration_minutes / 60} hours</p></div>
          <div className="search-price"><strong>{money(room.price_paise)}</strong><small>Stay total</small>
            <form action={createBookingHold} className="hold-form">
              <input type="hidden" name="hotel_id" value={room.hotel_id}/><input type="hidden" name="room_id" value={room.room_id}/><input type="hidden" name="rate_plan_id" value={room.rate_plan_id}/><input type="hidden" name="check_in" value={checkInInput}/>
              <label>Guest name<input name="guest_name" required minLength={2} defaultValue=""/></label>
              <label>Mobile number<input name="guest_phone" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} required/></label>
              <button type="submit">Hold this room for 10 minutes</button>
            </form>
          </div>
        </article>)}
      </div>
      {checkIn && rooms.length === 0 && !searchError && <p className="empty-note">No matching rooms are currently available. Try another time or duration.</p>}
      <p className="search-disclaimer">A room hold is temporary and expires after 10 minutes. Your booking is confirmed only after Razorpay payment is verified by the server; never rely on the checkout success screen alone.</p>
      <Link href="/" className="back-link">← Back to home</Link>
    </section>
  </main>;
}
