import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

type Params={status?:string};
const statuses=["all","hold","confirmed","checked_in","checked_out","cancelled","expired"];
const money=(paise:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format((paise??0)/100);
export default async function CustomerBookings({searchParams}:{searchParams:Promise<Params>}) {
 const params=await searchParams;const filter=statuses.includes(params.status??"all")?(params.status??"all"):"all";
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const [{data:bookings, error:bookingError},{data:cancellations}]=await Promise.all([
  (()=>{let q=supabase.from("bookings").select("id,booking_code,hotel_id,check_in,check_out,status,total_amount_paise,guest_name").eq("customer_user_id",userId).order("check_in",{ascending:false}).limit(100);if(filter!=="all")q=q.eq("status",filter);return q;})(),
  supabase.from("booking_cancellation_requests").select("id,booking_id,status,created_at").eq("customer_user_id",userId).order("created_at",{ascending:false}).limit(100)
 ]);
 const hotelIds=[...new Set((bookings??[]).map(b=>b.hotel_id))];
 const {data:hotels}=hotelIds.length?await supabase.from("hotels").select("id,name,city").in("id",hotelIds):{data:[]};
 const hotelMap=new Map((hotels??[]).map(h=>[h.id,h]));
 const cancelMap=new Map((cancellations??[]).map(c=>[c.booking_id,c]));
 return <main className="auth-page"><section className="auth-card account-card">
  <p className="auth-kicker">YOUR FIXMYSTAY ACCOUNT</p><h1>My bookings</h1><p>Track reservation status and open each Stay Passport for payment and cancellation details.</p>
  <div className="partner-actions"><Link className="text-link" href="/account">← Account</Link><Link className="text-link" href="/account/notifications">Notifications</Link><form action={signOut}><button type="submit" className="secondary-button">Sign out</button></form></div>
  <nav className="partner-actions" aria-label="Filter bookings">{statuses.map(s=><Link key={s} className={filter===s?"search-button":"text-link"} href={s==="all"?"/account/bookings":"/account/bookings?status="+s}>{s.replace(/_/g," ")}</Link>)}</nav>
  {bookingError&&<p className="auth-error">Bookings could not be loaded. Please refresh.</p>}
  <div className="account-bookings">{(bookings??[]).map(b=>{const hotel=hotelMap.get(b.hotel_id);const cancellation=cancelMap.get(b.id);return <article className="account-booking" key={b.id}>
   <div><strong>{hotel?.name??"Property details unavailable"}</strong><span className={"booking-status booking-"+b.status}>{b.status.replace(/_/g," ")}</span></div>
   <p>{hotel?.city?hotel.city+" · ":""}{b.booking_code}</p><p>{new Date(b.check_in).toLocaleString("en-IN")} – {new Date(b.check_out).toLocaleString("en-IN")}</p>
   <div className="account-booking-bottom"><strong>{money(b.total_amount_paise)}</strong><Link href={"/account/bookings/"+b.id}>View booking & payment →</Link></div>
   {cancellation&&<p>Cancellation: <strong>{cancellation.status.replace(/_/g," ")}</strong></p>}
  </article>})}{!bookings?.length&&<p className="empty-note">No bookings found for this filter.</p>}</div>
  <Link className="back-link" href="/search">Find a stay</Link>
 </section></main>;
}
