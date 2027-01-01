import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createBookingHold } from "@/app/actions/booking";
import { SavedGuestFields } from "@/app/components/saved-guest-fields";

type Params = { id: string };
type Query = { check_in?: string; duration?: string; error?: string };

function indiaIso(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value + ":00+05:30");
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export default async function HotelDetailPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Query> }) {
  const { id } = await params;
  const query = await searchParams;
  const supabase = await createClient();
  const { data: hotel } = await supabase.from("hotels")
    .select("id,name,city,address,locality,description,check_in_notes,cancellation_policy,status")
    .eq("id", id).eq("status", "approved").maybeSingle();
  if (!hotel) notFound();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  const { data: savedGuests } = userId ? await supabase.from("customer_saved_guests").select("id,full_name,phone").eq("customer_user_id", userId).order("created_at", { ascending: false }) : { data: [] };

  const [{ data: categories }, { data: rates }, { data: photos }] = await Promise.all([
    supabase.from("room_categories").select("id,name,description,max_guests,amenities").eq("hotel_id", id).eq("active", true).order("created_at"),
    supabase.from("rate_plans").select("id,room_category_id,label,duration_minutes,price_paise,active").eq("hotel_id", id).eq("active", true).order("price_paise"),
    supabase.from("hotel_photos").select("id,storage_path,caption,room_category_id,is_primary").eq("hotel_id", id).order("is_primary", { ascending: false }).order("created_at", { ascending: false })
  ]);

  const checkIn = query.check_in ?? "";
  const checkInIso = indiaIso(checkIn);
  const requestedDuration = query.duration ? Number(query.duration) : null;
  const validDuration = requestedDuration === null || (Number.isInteger(requestedDuration) && requestedDuration >= 60 && requestedDuration <= 4320);
  const activeRates = (rates ?? []).filter((rate) => requestedDuration === null || (validDuration && rate.duration_minutes === requestedDuration));
  const availabilityResults = await Promise.all(activeRates.map(async (rate) => {
    if (!checkInIso) return [rate.id, new Set<string>()] as const;
    const { data, error } = await supabase.rpc("customer_search_available_rooms", {
      p_city: hotel.city,
      p_check_in: checkInIso,
      p_duration_minutes: rate.duration_minutes
    });
    if (error) return [rate.id, new Set<string>()] as const;
    const ids = (data ?? [])
      .filter((item: { hotel_id?: string; rate_plan_id?: string; room_id?: string }) => item.hotel_id === id && item.rate_plan_id === rate.id && item.room_id)
      .map((item: { room_id: string }) => item.room_id);
    return [rate.id, new Set<string>(ids)] as const;
  }));
  const availabilityByRate = new Map<string, Set<string>>(availabilityResults);
  const availableRoomIds = [...new Set(availabilityResults.flatMap(([, ids]) => [...ids]))];
  const { data: availableRooms } = availableRoomIds.length
    ? await supabase.from("rooms").select("id,room_code,room_category_id").eq("hotel_id", id).eq("active", true).in("id", availableRoomIds).order("room_code")
    : { data: [] as { id: string; room_code: string; room_category_id: string }[] };

  const [{ data: reviews }, ...ratingCounts] = await Promise.all([
    supabase.from("hotel_reviews").select("id,rating,review_text,created_at").eq("hotel_id", id).eq("moderation_status", "approved").order("created_at", { ascending: false }).limit(50),
    ...[1, 2, 3, 4, 5].map(rating => supabase.from("hotel_reviews").select("id", { count: "exact", head: true }).eq("hotel_id", id).eq("moderation_status", "approved").eq("rating", rating))
  ]);
  const ratingDistribution = ratingCounts.map((result, index) => ({ rating: index + 1, count: result.count ?? 0 }));
  const reviewCount = ratingDistribution.reduce((sum, item) => sum + item.count, 0);
  const averageRating = reviewCount ? ratingDistribution.reduce((sum, item) => sum + item.rating * item.count, 0) / reviewCount : 0;
  const photoUrls = await Promise.all((photos ?? []).map(async (photo) => {
    const { data } = await supabase.storage.from("hotel-photos").createSignedUrl(photo.storage_path, 3600);
    return { ...photo, url: data?.signedUrl ?? null };
  }));
  const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

  return <main className="search-page">
    <header className="partner-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><Link href="/search?city=" className="partner-signout">Search hotels</Link></header>
    <section className="search-content">
      <p className="auth-kicker">VERIFIED HOTEL PARTNER</p>
      <h1>{hotel.name}</h1>
      <p className="search-intro">{hotel.locality ? hotel.locality + ", " : ""}{hotel.city} · {hotel.address}</p>
      {query.error && <p className="auth-error" role="alert">{query.error}</p>}
      {photoUrls.filter(p => p.url).length > 0 ? <div className="hotel-detail-gallery">{photoUrls.filter(p => p.url).map(photo => <figure key={photo.id}><img src={photo.url!} alt={photo.caption || hotel.name + " property photo"} /><figcaption>{photo.caption || (photo.is_primary ? "Property" : "Hotel gallery")}</figcaption></figure>)}</div> : <div className="empty-listing"><h3>Property photos coming soon</h3><p>The hotel has not uploaded public photos yet.</p></div>}
      {hotel.description && <section className="partner-panel"><h2>About this property</h2><p>{hotel.description}</p></section>}
      <section className="partner-panel"><h2>Guest reviews</h2>{reviewCount > 0 && <p><strong>{averageRating.toFixed(1)} / 5</strong> · {reviewCount} verified review(s) · Latest 50 shown</p>}{ratingDistribution.map(item => <p key={item.rating} className="empty-note">{item.rating} star{"★"} · {item.count} review(s)</p>)}
      {(reviews ?? []).map(review => <article className="partner-list-row" key={review.id}><div><strong>{"★".repeat(review.rating)}{"☆".repeat(5-review.rating)}</strong><small>Verified guest · {new Date(review.created_at).toLocaleDateString("en-IN")}</small><p>{review.review_text || "Rating only"}</p></div></article>)}{!reviewCount && <p className="empty-note">No approved guest reviews yet.</p>}</section>
      <section className="partner-panel"><h2>Room categories & published rates</h2>
        {query.duration && !validDuration && <p className="auth-error" role="alert">Invalid stay duration. Please return to search and choose a supported duration.</p>}
        {query.duration && validDuration && !activeRates.length && <p className="empty-note">No active rates match the selected stay duration. Try another duration from search.</p>}
        {(categories ?? []).map(category => {
          const categoryRates = activeRates.filter(rate => rate.room_category_id === category.id);
          return <article className="hotel-detail-room" key={category.id}>
            <div><h3>{category.name}</h3><p>{category.description || "Room details provided by the hotel partner."}</p><p>Up to {category.max_guests} guests</p><p>{Array.isArray(category.amenities) ? category.amenities.join(" · ") : "Amenities not listed"}</p></div>
            <div className="hotel-detail-rates">{categoryRates.map(rate => {
              const rateRooms = (availableRooms ?? []).filter(room => room.room_category_id === category.id && availabilityByRate.get(rate.id)?.has(room.id));
              return <div key={rate.id}><strong>{money(rate.price_paise)}</strong><span>{rate.label} · {rate.duration_minutes / 60} hours</span>
                <form action={createBookingHold} className="hold-form">
                  <input type="hidden" name="hotel_id" value={hotel.id}/><input type="hidden" name="rate_plan_id" value={rate.id}/><input type="hidden" name="return_to" value={`/hotels/${hotel.id}?check_in=${encodeURIComponent(checkIn)}&duration=${query.duration ?? ""}`}/>
                  <label>Room<select name="room_id" required defaultValue=""><option value="" disabled>Select a room</option>{rateRooms.map(room => <option key={room.id} value={room.id}>Room {room.room_code}</option>)}</select></label>
                  <label>Check-in (India time)<input type="datetime-local" name="check_in" defaultValue={checkIn} required/></label>
                  <SavedGuestFields guests={savedGuests ?? []}/>
                  <button type="submit" disabled={!rateRooms.length}>Check and hold room</button>
                  {!rateRooms.length && <small>No rooms available for this check-in and rate.</small>}
                </form>
              </div>;
            })}</div>
            {!categoryRates.length && <p className="empty-note">No active rates are published for this room category.</p>}
          </article>;
        })}
        {!categories?.length && <p className="empty-note">Room details are being added by the hotel.</p>}
      </section>
      {hotel.check_in_notes && <section className="partner-panel"><h2>Check-in information</h2><p>{hotel.check_in_notes}</p></section>}
      {hotel.cancellation_policy && <section className="partner-panel"><h2>Cancellation policy</h2><p>{hotel.cancellation_policy}</p></section>}
      <p className="search-disclaimer">Submitting a hold checks live physical-room availability on the server. A booking is confirmed only after payment is verified.</p>
      <Link href={"/search?city=" + encodeURIComponent(hotel.city)} className="back-link">← Back to available rooms</Link>
    </section>
  </main>;
}
