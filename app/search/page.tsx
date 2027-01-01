import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createBookingHold } from "@/app/actions/booking";
import { SavedGuestFields } from "@/app/components/saved-guest-fields";

type SearchParams = { city?: string; check_in?: string; duration?: string; error?: string };
type AvailableRoom = { room_id: string; rate_plan_id: string; hotel_id: string; hotel_name: string; locality: string | null; city: string; room_category_name: string; max_guests: number; rate_label: string; duration_minutes: number; price_paise: number };

function indiaIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;

  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const calendarDate = new Date(Date.UTC(year, month - 1, day, hour, minute));

  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) return null;

  const date = new Date(value + ":00+05:30");
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const city = (params.city ?? "Nagpur").trim().slice(0, 80);
  const checkInInput = params.check_in ?? "";
  const duration = Number(params.duration ?? "720");
  const checkIn = indiaIso(checkInInput);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  const signedIn = Boolean(userId);
  const { data: savedGuests } = userId ? await supabase.from("customer_saved_guests").select("id,full_name,phone").eq("customer_user_id", userId).order("created_at", { ascending: false }) : { data: [] };

  let rooms: AvailableRoom[] = [];
  let searchError = params.error ?? "";
  if (checkIn && Number.isInteger(duration) && duration >= 60 && duration <= 4320) {
    const { data, error } = await supabase.rpc("public_search_available_rooms", {
      p_city: city, p_check_in: checkIn, p_duration_minutes: duration,
    });
    if (error) searchError = "Availability could not be checked. Please refresh and try again.";
    else rooms = (data ?? []) as AvailableRoom[];
  } else if (checkInInput) searchError = "Choose a valid future check-in date and stay duration.";

  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
  const searchQuery = new URLSearchParams({ city, check_in: checkInInput, duration: String(duration) }).toString();
  return <main className="search-page">
    <header className="partner-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><Link href={signedIn ? "/account" : "/login"} className="partner-signout">{signedIn ? "My account" : "Sign in"}</Link></header>
    <section className="search-content">
      <p className="auth-kicker">LIVE HOTEL AVAILABILITY</p><h1>Find your room.</h1>
      <p className="search-intro">Search approved hotels using their active room inventory and published rates. Availability is checked against physical room bookings.</p>
      <form className="search-filters" method="get">
        <label>City<input name="city" defaultValue={city} required maxLength={80}/></label>
        <label>Check-in (India time)<input name="check_in" type="datetime-local" defaultValue={checkInInput} required/></label>
        <label>Stay duration<select name="duration" defaultValue={String(duration)}><option value="180">3 hours</option><option value="360">6 hours</option><option value="540">9 hours</option><option value="720">12 hours</option><option value="1440">24 hours</option></select></label>
        <button type="submit">Search available rooms</button>
      </form>
      {searchError && <p className="auth-error" role="alert">{searchError}</p>}
      {checkIn && !searchError && <p className="search-result-count">{rooms.length} available room option(s) found for {city}.</p>}
      <div className="search-results">
        {rooms.map((room) => <article className="search-result-card" key={room.room_id + room.rate_plan_id}>
          <div><span className="status-pill approved">Available to request</span><h2><Link href={`/hotels/${room.hotel_id}?check_in=${encodeURIComponent(checkInInput)}&duration=${duration}`}>{room.hotel_name}</Link></h2><p>{room.locality ? room.locality + ", " : ""}{room.city}</p><h3>{room.room_category_name}</h3><p>Up to {room.max_guests} guests · {room.rate_label} · {room.duration_minutes / 60} hours</p></div>
          <div className="search-price"><strong>{money(room.price_paise)}</strong><small>Stay total</small>
            {signedIn ? <form action={createBookingHold} className="hold-form">
              <input type="hidden" name="hotel_id" value={room.hotel_id}/><input type="hidden" name="room_id" value={room.room_id}/><input type="hidden" name="rate_plan_id" value={room.rate_plan_id}/><input type="hidden" name="check_in" value={checkInInput}/>
              <SavedGuestFields guests={savedGuests ?? []}/>
              <button type="submit">Hold this room for 10 minutes</button>
            </form> : <div className="search-auth-cta"><p>Sign in to reserve this room. A temporary hold is created only after you submit guest details.</p><Link className="search-button" href={`/login?next=${encodeURIComponent("/search?" + searchQuery)}`}>Sign in to book</Link><Link href="/signup">Create account</Link></div>}
          </div>
        </article>)}
      </div>
      {checkIn && rooms.length === 0 && !searchError && <div className="empty-listing"><h3>No matching rooms found</h3><p>There are currently no approved rooms with matching live inventory and rates for this destination, time and duration. Try another date or city.</p><Link href="/partner/signup" className="text-link">Are you a hotel owner? List your property <span>→</span></Link></div>}
      {!checkIn && <p className="empty-note">Enter your destination and check-in time to search live room availability.</p>}
      <p className="search-disclaimer">A room hold is temporary and expires after 10 minutes. A booking is confirmed only after payment is verified by the server.</p>
      <Link href="/" className="back-link">← Back to home</Link>
    </section>
  </main>;
}
