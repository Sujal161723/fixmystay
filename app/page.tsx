import Link from "next/link";
import { ArrowRight, CalendarDays, CheckCircle2, Clock3, MapPin, Search, ShieldCheck, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

type Hotel = { id: string; name: string; city: string; locality: string | null; description: string | null; verified_at: string | null };
type Rate = { hotel_id: string; price_paise: number; duration_minutes: number };
type CmsBlock = { id: string; block_type: "banner" | "offer" | "featured_city" | "announcement"; title: string; payload: Record<string, unknown>; sort_order: number };
type FeaturedSlot = { hotel_id: string; starts_at: string; expires_at: string };

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

export default async function Home() {
  const supabase = await createClient();
  const now = new Date().toISOString();
  const [
    { data: hotelsData, error: hotelsError },
    { data: ratesData, error: ratesError },
    { data: cmsData },
    { data: slotsData },
  ] = await Promise.all([
    supabase.from("hotels").select("id,name,city,locality,description,verified_at").eq("status", "approved").order("verified_at", { ascending: false }).limit(12),
    supabase.from("rate_plans").select("hotel_id,price_paise,duration_minutes").eq("active", true).order("price_paise", { ascending: true }).limit(100),
    supabase.from("cms_blocks").select("id,block_type,title,payload,sort_order").eq("active", true).or(`starts_at.is.null,starts_at.lte.${now}`).or(`expires_at.is.null,expires_at.gt.${now}`).order("sort_order", { ascending: true }).limit(30),
    supabase.from("hotel_featured_slots").select("hotel_id,starts_at,expires_at").eq("status", "active").lte("starts_at", now).gt("expires_at", now),
  ]);
  const inventoryLoadFailed = Boolean(hotelsError || ratesError);
  const hotels = (hotelsData ?? []) as Hotel[];
  const rates = (ratesData ?? []) as Rate[];
  const cmsBlocks = (cmsData ?? []) as CmsBlock[];
  const featuredIds = new Set(((slotsData ?? []) as FeaturedSlot[]).map((slot) => slot.hotel_id));
  const hotelIds = hotels.map((hotel) => hotel.id);
  const { data: photoRows } = hotelIds.length ? await supabase.from("hotel_photos").select("hotel_id,storage_path,is_primary,created_at").in("hotel_id",hotelIds).order("is_primary",{ascending:false}).order("created_at",{ascending:false}) : { data: [] };
  const photoByHotel = new Map<string,string>();
  for (const photo of photoRows ?? []) {
    if (photoByHotel.has(photo.hotel_id)) continue;
    const { data } = await supabase.storage.from("hotel-photos").createSignedUrl(photo.storage_path,3600);
    if (data?.signedUrl) photoByHotel.set(photo.hotel_id,data.signedUrl);
  }
  const listed = hotels.filter((hotel) => rates.some((rate) => rate.hotel_id === hotel.id)).sort((a, b) => Number(featuredIds.has(b.id)) - Number(featuredIds.has(a.id)));
  const lowestRate = (hotelId: string) => rates.filter((rate) => rate.hotel_id === hotelId).sort((a,b) => a.price_paise-b.price_paise)[0];

  return <main>
    <header className="topbar"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><nav><a href="#explore">Explore stays</a><a href="#hourly">Hourly stays</a><a href="#why">Why FIXMYSTAY</a></nav><div className="top-actions"><Link className="partner-link" href="/partner/signup">List your hotel</Link><Link className="login-link" href="/login">Sign in</Link></div></header>
    <section className="hero"><div className="hero-shade"/><div className="hero-content"><div className="eyebrow"><Sparkles size={15}/> A better way to stay</div><h1>Stay your way.<br/><em>Every time.</em></h1><p>Discover real hotel rooms, transparent rates and flexible stays. Search live partner inventory before you book.</p>
      <form className="search-panel" id="booking" action="/search" method="get"><label className="search-field"><MapPin/><div><small>DESTINATION</small><input name="city" defaultValue="Nagpur" aria-label="Destination city" required/></div></label><label className="search-field"><CalendarDays/><div><small>CHECK-IN</small><input name="check_in" type="datetime-local" required aria-label="Check-in date and time"/></div></label><label className="search-field"><Clock3/><div><small>STAY TYPE</small><select name="duration" defaultValue="720" aria-label="Stay duration"><option value="180">3 hours</option><option value="360">6 hours</option><option value="540">9 hours</option><option value="720">12 hours</option><option value="1440">24 hours</option></select></div></label><button className="search-button" type="submit"><Search size={18}/> Search stays</button></form>
      <div className="hero-trust"><span><CheckCircle2/> Approved hotel partners</span><span><ShieldCheck/> Server-verified availability</span></div></div></section>
    {cmsBlocks.filter((block) => block.block_type === "banner" || block.block_type === "offer" || block.block_type === "announcement").map((block) => { const description = typeof block.payload.description === "string" ? block.payload.description : ""; const link = typeof block.payload.link_url === "string" && (/^\/(?!\/)/.test(block.payload.link_url) || /^https:\/\//i.test(block.payload.link_url)) ? block.payload.link_url : null; return <section className="section" key={block.id} aria-label={block.block_type}><div className="section-head"><div><div className="eyebrow dark">{block.block_type.replace("_", " ").toUpperCase()}</div><h2>{block.title}</h2>{description && <p>{description}</p>}</div>{link && <Link className="text-link" href={link}>Explore <ArrowRight size={16}/></Link>}</div></section>; })}
    <section className="quick-strip"><div><strong>Flexible stays</strong><span>Choose a duration that works</span></div><div><strong>Live partner inventory</strong><span>Availability from actual room stock</span></div><div><strong>Local-first launch</strong><span>Starting with Nagpur</span></div></section>
    <section className="section" id="hourly"><div className="section-head"><div><div className="eyebrow dark">FLEXIBLE BY DESIGN</div><h2>A stay that fits <em>your plans.</em></h2><p>Choose a duration published by a participating hotel.</p></div><a className="text-link" href="#booking">Search availability <ArrowRight size={17}/></a></div><div className="duration-grid">{[["3 hours","A quick reset"],["6 hours","Time to recharge"],["9 hours","A longer day stay"],["12 hours","More room to unwind"],["24 hours","Overnight stay"],["Flexible","Hotel-specific rates"]].map(([a,b])=><div className="duration-card" key={a}><Clock3/><strong>{a}</strong><span>{b}</span></div>)}</div><p className="fineprint">Only durations configured by each approved hotel can be booked.</p></section>
    <section className="section hotels-section" id="explore"><div className="section-head"><div><div className="eyebrow dark">LIVE PARTNER INVENTORY</div><h2>Find a place to <em>feel at ease.</em></h2><p>These listings come from approved FIXMYSTAY hotel partners.</p></div><span className="coming-note">{listed.length} bookable partner {listed.length === 1 ? "hotel" : "hotels"}</span></div>
      {inventoryLoadFailed ? <div className="empty-listing" role="status"><div className="empty-listing-icon"><Clock3/></div><h3>Live listings are temporarily unavailable</h3><p>We could not load hotel inventory right now. Please try searching again in a moment. Your booking search will check current availability before a reservation hold is created.</p><Link className="search-button" href="/search?city=Nagpur">Try hotel search</Link></div> : listed.length ? <div className="hotel-grid">{listed.map((hotel) => { const rate = lowestRate(hotel.id); return <article className="hotel-card" key={hotel.id}><div className="hotel-image hotel-image-live">{photoByHotel.get(hotel.id) ? <img src={photoByHotel.get(hotel.id)} alt={`${hotel.name} property`} loading="lazy"/> : <MapPin size={32}/>}<span>{featuredIds.has(hotel.id) ? "Featured partner" : "Verified partner"}</span></div><div className="hotel-info"><div className="hotel-title"><h3>{hotel.name}</h3><span className="live-tag">LIVE</span></div><p><MapPin size={14}/> {hotel.locality ? hotel.locality + ", " : ""}{hotel.city}</p>{hotel.description && <p>{hotel.description}</p>}<div className="hotel-bottom"><div><small>Published rate from</small><strong>{rate ? money(rate.price_paise) : "Check rates"}</strong></div><Link className="text-link" href={`/search?city=${encodeURIComponent(hotel.city)}`}>Check availability <ArrowRight size={15}/></Link></div></div></article>; })}</div> : <div className="empty-listing"><div className="empty-listing-icon"><MapPin/></div><h3>Hotel partners are being onboarded</h3><p>No approved hotel with an active room rate is bookable yet. We will show a property here only after its owner submits it, the FIXMYSTAY team verifies it, and live room pricing is configured.</p><Link className="search-button" href="/partner/signup">List your hotel</Link></div>}
      <p className="fineprint">No demo hotels, invented ratings or placeholder prices are shown. Listings appear only when partner data is live.</p></section>
    <section className="feature-band" id="why"><div className="feature-copy"><div className="eyebrow">THE FIXMYSTAY PROMISE</div><h2>Clarity before<br/><em>you check in.</em></h2><p>We are building a transparent booking experience with verified property details, real room inventory and clear stay rules.</p><Link className="light-button" href="/partner/signup">Partner with us <ArrowRight size={17}/></Link></div><div className="feature-list"><div><ShieldCheck/><div><strong>Verified properties</strong><p>Only approved hotels can publish bookable rooms.</p></div></div><div><CalendarDays/><div><strong>Live availability</strong><p>Room conflicts are checked before a temporary booking hold is created.</p></div></div><div><Sparkles/><div><strong>Stay Passport</strong><p>Booking details and check-in information stay together in your account.</p></div></div></div></section>
    <footer><Link className="brand footer-brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><p>Find your stay, your way.</p><div><Link href="/partner/login">Hotel Partner Login</Link><Link href="/admin/login">Admin Login</Link></div><small>© 2027 FIXMYSTAY. Built for better stays.</small></footer>
  </main>;
}
