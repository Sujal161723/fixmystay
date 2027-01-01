import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

export default async function CustomerAccount() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/login");

  const [{ data: profile }, { data: userData }, { data: bookings }] = await Promise.all([
    supabase.from("profiles").select("display_name,phone").eq("id", userId).maybeSingle(),
    supabase.auth.getUser(),
    supabase.from("bookings")
      .select("id,booking_code,hotel_id,check_in,check_out,status,total_amount_paise,guest_name")
      .eq("customer_user_id", userId)
      .order("check_in", { ascending: false })
      .limit(30),
  ]);

  const hotelIds = [...new Set((bookings ?? []).map((booking) => booking.hotel_id).filter(Boolean))];
  const { data: hotels } = hotelIds.length
    ? await supabase.from("hotels").select("id,name,city").in("id", hotelIds)
    : { data: [] };
  const hotelById = new Map((hotels ?? []).map((hotel) => [hotel.id, hotel]));
  const money = (paise: number) => new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0,
  }).format(paise / 100);

  return <main className="auth-page">
    <section className="auth-card account-card">
      <p className="auth-kicker">YOUR FIXMYSTAY ACCOUNT</p>
      <h1>Hello{profile?.display_name ? `, ${profile.display_name.split(" ")[0]}` : ""}.</h1>
      <p>Your bookings and digital Stay Passports are available below.</p><p><Link href="/account/profile">Edit personal details →</Link> · <Link href="/account/notifications">View booking notifications →</Link> · <Link href="/account/guests">Saved guests →</Link> · <Link href="/account/reviews">My reviews →</Link> · <Link href="/account/support">Booking help & support →</Link></p>
      <div className="dashboard-stat"><strong>{userData.user?.email}</strong><span>Email</span></div>
      <div className="dashboard-stat"><strong>{profile?.phone ?? "Not added"}</strong><span>Mobile</span></div>
      <h2 className="account-section-title">My bookings</h2><p><Link href="/account/bookings">View all bookings & payment status →</Link></p>
      <div className="account-bookings">
        {bookings?.map((booking) => {
          const hotel = hotelById.get(booking.hotel_id);
          return <article className="account-booking" key={booking.id}>
            <div>
              <strong>{hotel?.name ?? "Property details unavailable"}</strong>
              <span className={"booking-status booking-" + booking.status}>{booking.status.replace(/_/g, " ")}</span>
            </div>
            <p>{hotel?.city ? hotel.city + " · " : ""}{booking.booking_code}</p>
            <p>{new Date(booking.check_in).toLocaleString("en-IN")} – {new Date(booking.check_out).toLocaleString("en-IN")}</p>
            <div className="account-booking-bottom">
              <strong>{money(booking.total_amount_paise)}</strong>
              <Link href={`/account/bookings/${booking.id}`}>Open Stay Passport →</Link>
            </div>
          </article>;
        })}
        {!bookings?.length && <p className="empty-note">No bookings yet. Your reservations will appear here.</p>}
      </div>
      <form action={signOut}><button type="submit">Sign out</button></form>
      <Link className="back-link" href="/">Back to FIXMYSTAY</Link>
    </section>
  </main>;
}
