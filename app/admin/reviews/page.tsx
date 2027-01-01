import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AdminWorkspaceShell } from "@/components/admin/admin-workspace-shell";
import { moderateHotelReview } from "@/app/actions/admin-reviews";

export default async function AdminReviews({searchParams}:{searchParams:Promise<{error?:string;updated?:string}>}) {
 const params=await searchParams;const supabase=await createClient();
 const {data:claims}=await supabase.auth.getClaims();const uid=claims?.claims?.sub;if(!uid)redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",uid).eq("role","super_admin").is("hotel_id",null).maybeSingle();if(!role)redirect("/admin/login?error=Super%20Admin%20access%20required");
 const {data:reviews,error}=await supabase.from("hotel_reviews").select("id,hotel_id,booking_id,customer_user_id,rating,review_text,moderation_status,moderation_note,created_at,hotels(name,city)").order("created_at",{ascending:false}).limit(300);
 return <AdminWorkspaceShell active="/admin/reviews">
<Link className="text-link" href="/admin/control-center">← Control center</Link><div className="partner-heading"><div><p className="auth-kicker">CUSTOMER EXPERIENCE</p><h1>Hotel reviews</h1><p>Moderate customer-submitted reviews before public display.</p></div></div>{params.error&&<p className="auth-error">{params.error}</p>}{params.updated&&<p className="auth-success">Review moderation saved.</p>}{error&&<p className="auth-error">{error.message}</p>}<section className="partner-panel"><div className="panel-heading"><h2>Review queue</h2><p>Pending reviews can be approved, hidden or rejected. Moderation decisions are audited.</p></div><div className="partner-list">{(reviews??[]).map((r)=><article className="partner-list-row" key={r.id}><div><strong>{r.hotels?.[0]?.name??"Property"} · {"★".repeat(r.rating)}{"☆".repeat(5-r.rating)}</strong><small>{r.hotels?.[0]?.city??"—"} · {new Date(r.created_at).toLocaleString("en-IN")} · {r.moderation_status}</small><p>{r.review_text||"No written review."}</p>{r.moderation_note&&<small>Moderator note: {r.moderation_note}</small>}<small>Booking: {r.booking_id}</small></div>{r.moderation_status==="pending"&&<form action={moderateHotelReview} className="partner-form"><input type="hidden" name="review_id" value={r.id}/><label>Moderation note<input name="moderation_note" maxLength={1000} placeholder="Optional internal reason"/></label><div className="form-two"><button name="moderation_status" value="approved">Approve</button><button name="moderation_status" value="hidden">Hide</button></div><button name="moderation_status" value="rejected">Reject</button></form>}</article>)}{!reviews?.length&&<p className="empty-note">No customer reviews yet.</p>}</div></section>
  </AdminWorkspaceShell>;
}
