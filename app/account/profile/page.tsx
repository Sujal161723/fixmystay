import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { updateCustomerProfile } from "@/app/actions/auth";

export default async function CustomerProfile({searchParams}:{searchParams:Promise<{error?:string;saved?:string}>}) {
 const query=await searchParams;const supabase=await createClient();
 const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;
 if(error||!userId)redirect("/login");
 const [{data:profile},{data:userData}]=await Promise.all([
  supabase.from("profiles").select("display_name,phone").eq("id",userId).maybeSingle(),
  supabase.auth.getUser()
 ]);
 return <main className="auth-page"><section className="auth-card account-card">
  <p className="auth-kicker">YOUR FIXMYSTAY ACCOUNT</p><h1>Personal details</h1><p>Keep your contact details current for booking updates and property communication.</p>
  {query.error&&<p className="auth-error">{query.error}</p>}{query.saved==="1"&&<p className="auth-success">Your profile has been updated.</p>}
  <form action={updateCustomerProfile} className="partner-form">
   <label>Full name<input name="display_name" required minLength={2} maxLength={80} defaultValue={profile?.display_name??""}/></label>
   <label>Mobile number<input name="phone" type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" minLength={10} maxLength={10} required defaultValue={profile?.phone??""}/></label>
   <label>Email address<input type="email" value={userData.user?.email??""} readOnly disabled/></label>
   <button type="submit">Save changes</button>
  </form>
  <p className="empty-note">Email changes are not available here. Your sign-in email remains unchanged.</p>
  <Link className="back-link" href="/account">← Back to account</Link>
 </section></main>;
}
