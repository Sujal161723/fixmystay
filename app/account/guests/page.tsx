import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { addSavedGuest, deleteSavedGuest } from "@/app/actions/customer-guests";

export default async function SavedGuests({searchParams}:{searchParams:Promise<{error?:string;saved?:string;deleted?:string}>}) {
 const query=await searchParams;const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const {data:guests}=await supabase.from("customer_saved_guests").select("id,full_name,phone,created_at").eq("customer_user_id",userId).order("created_at",{ascending:false});
 return <main className="auth-page"><section className="auth-card account-card">
  <p className="auth-kicker">YOUR FIXMYSTAY ACCOUNT</p><h1>Saved guests</h1><p>Store details for people you commonly book stays for. These records are private to your account.</p>
  <Link className="text-link" href="/account">← Back to account</Link>
  {query.error&&<p className="auth-error">{query.error}</p>}{query.saved&&<p className="auth-success">Guest details saved.</p>}{query.deleted&&<p className="auth-success">Saved guest removed.</p>}
  <section className="partner-panel"><div className="panel-heading"><h2>Add a guest</h2><p>Save only the guest name and mobile number required for booking.</p></div>
   <form action={addSavedGuest} className="partner-form">
    <label>Guest full name<input name="full_name" required minLength={2} maxLength={80} placeholder="Full name"/></label>
    <label>Guest mobile number<input name="phone" type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" minLength={10} maxLength={10} required placeholder="10-digit mobile number"/></label>
    <button type="submit">Save guest</button>
   </form>
  </section>
  <h2 className="account-section-title">Saved guest details</h2>
  <div className="account-bookings">{(guests??[]).map(g=><article className="account-booking" key={g.id}><div><strong>{g.full_name}</strong><span>{g.phone}</span></div><small>Added {new Date(g.created_at).toLocaleDateString("en-IN")}</small><form action={deleteSavedGuest}><input type="hidden" name="guest_id" value={g.id}/><button type="submit" className="secondary-button">Remove</button></form></article>)}{!guests?.length&&<p className="empty-note">No saved guests yet.</p>}</div>
  <p className="empty-note">Saved guests are stored securely but are not yet automatically inserted into the booking form. You can use these details when entering guest information.</p>
 </section></main>;
}
