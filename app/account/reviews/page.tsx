import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { submitHotelReview } from "@/app/actions/customer-reviews";

export default async function CustomerReviews({searchParams}:{searchParams:Promise<{error?:string;submitted?:string}>}) {
 const query=await searchParams;const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const [{data:bookings},{data:reviews}]=await Promise.all([
  supabase.from("bookings").select("id,booking_code,hotel_id,check_in,check_out,status").eq("customer_user_id",userId).eq("status","checked_out").order("check_out",{ascending:false}).limit(100),
  supabase.from("hotel_reviews").select("id,booking_id,rating,review_text,moderation_status,moderation_note,created_at").eq("customer_user_id",userId).order("created_at",{ascending:false}).limit(100)
 ]);
 const hotelIds=[...new Set((bookings??[]).map(b=>b.hotel_id))];const {data:hotels}=hotelIds.length?await supabase.from("hotels").select("id,name,city").in("id",hotelIds):{data:[]};
 const hotelMap=new Map((hotels??[]).map(h=>[h.id,h]));const reviewed=new Set((reviews??[]).map(r=>r.booking_id));
 const eligible=(bookings??[]).filter(b=>!reviewed.has(b.id));
 return <main className="auth-page"><section className="auth-card account-card">
  <p className="auth-kicker">VERIFIED GUEST FEEDBACK</p><h1>My reviews</h1><p>Review a stay after checkout. Every review is linked to a completed booking and checked by the moderation team before publication.</p>
  <Link className="text-link" href="/account">← Back to account</Link>
  {query.error&&<p className="auth-error">{query.error}</p>}{query.submitted&&<p className="auth-success">Your review was submitted for moderation.</p>}
  <h2 className="account-section-title">Stays available to review</h2>
  <div className="account-bookings">{eligible.map(b=>{const hotel=hotelMap.get(b.hotel_id);return <article className="account-booking" key={b.id}>
   <strong>{hotel?.name??"Hotel"} · {b.booking_code}</strong><p>{hotel?.city??""} · Checked out {new Date(b.check_out).toLocaleDateString("en-IN")}</p>
   <form action={submitHotelReview} className="partner-form"><input type="hidden" name="booking_id" value={b.id}/><label>Your rating<select name="rating" defaultValue="5"><option value="5">5 — Excellent</option><option value="4">4 — Very good</option><option value="3">3 — Average</option><option value="2">2 — Poor</option><option value="1">1 — Very poor</option></select></label><label>Review (optional)<textarea name="review_text" rows={3} maxLength={2000} placeholder="Share your experience"/></label><button type="submit">Submit review</button></form>
  </article>})}{!eligible.length&&<p className="empty-note">No completed stays are waiting for a review.</p>}</div>
  <h2 className="account-section-title">Submitted reviews</h2>
  <div className="account-bookings">{(reviews??[]).map(r=><article className="account-booking" key={r.id}><div><strong>{"★".repeat(r.rating)}{"☆".repeat(5-r.rating)}</strong><span className={"booking-status booking-"+r.moderation_status}>{r.moderation_status}</span></div><p>{r.review_text||"Rating only"}</p>{r.moderation_note&&<small>Moderation note: {r.moderation_note}</small>}<small>Submitted {new Date(r.created_at).toLocaleDateString("en-IN")}</small></article>)}{!reviews?.length&&<p className="empty-note">You have not submitted any reviews yet.</p>}</div>
 </section></main>;
}
