import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { submitPartnerTaxProfile } from "@/app/actions/partner-tax-profile";

type Profile={legal_business_name:string;pan_number:string|null;gstin:string|null;billing_address:string;city:string;state:string;pincode:string;tax_registration_type:string;verification_status:string;review_note:string|null;updated_at:string};
export default async function PartnerTaxProfile({searchParams}:{searchParams:Promise<{error?:string;submitted?:string}>}) {
 const params=await searchParams;const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;
 if(authError||!userId)redirect("/partner/login");
 const {data:hotel}=await supabase.from("hotels").select("name,city").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(1).maybeSingle();
 const {data}=await supabase.rpc("partner_get_own_tax_profile");
 const profile=(data?.[0]??null) as Profile|null;
 return <main className="partner-shell">
  <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">TAX PROFILE</span><Link className="partner-signout" href="/partner/payout-settings">Bank settings</Link><Link className="partner-signout" href="/partner/dashboard">Dashboard</Link></div></header>
  <div className="partner-content">
   <div className="partner-heading"><div><p className="auth-kicker">PARTNER FINANCE · COMPLIANCE</p><h1>GST & tax profile</h1><p>{hotel?.name??"Your property"} · {hotel?.city??"Partner account"}</p></div><span className="status-pill">{profile?.verification_status??"not submitted"}</span></div>
   {params.error&&<p className="auth-error">{params.error}</p>}{params.submitted&&<p className="auth-success">Tax profile submitted for Super Admin review.</p>}
   {profile?.review_note&&<section className="partner-panel"><strong>Admin review note</strong><p>{profile.review_note}</p></section>}
   <section className="partner-panel"><div className="panel-heading"><h2>Business and billing details</h2><p>These details are used for partner finance records and future commission tax documentation. Enter details exactly as shown on your official documents.</p></div>
    <form action={submitPartnerTaxProfile} className="partner-form">
     <label>Legal business / proprietor name<input name="legal_business_name" required minLength={2} maxLength={160} defaultValue={profile?.legal_business_name??""}/></label>
     <label>PAN (optional if not available)<input name="pan_number" maxLength={10} minLength={10} pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]" defaultValue={profile?.pan_number??""} placeholder="ABCDE1234F"/></label>
     <label>GST registration type<select name="tax_registration_type" defaultValue={profile?.tax_registration_type??"unregistered"}><option value="registered">Regular GST registered</option><option value="composition">Composition scheme</option><option value="unregistered">Unregistered</option></select></label>
     <label>GSTIN (required for registered / composition)<input name="gstin" maxLength={15} minLength={15} pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][1-9A-Za-z]Z[0-9A-Za-z]" defaultValue={profile?.gstin??""} placeholder="27ABCDE1234F1Z5"/></label>
     <label className="full-field">Billing address<textarea name="billing_address" required minLength={5} maxLength={300} defaultValue={profile?.billing_address??""}/></label>
     <div className="form-two"><label>City<input name="city" required minLength={2} maxLength={100} defaultValue={profile?.city??hotel?.city??""}/></label><label>State<input name="state" required minLength={2} maxLength={100} defaultValue={profile?.state??""}/></label></div>
     <label>PIN code<input name="pincode" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} defaultValue={profile?.pincode??""}/></label>
     <p className="partner-footnote">Submitting updated details resets verification to Pending. Do not enter Aadhaar number, bank credentials, OTP or passwords. GSTIN/PAN format is checked; authenticity is not automatically verified against government records.</p>
     <button type="submit">Submit tax details for review</button>
    </form>
   </section>
   <section className="partner-panel"><div className="panel-heading"><h2>Verification status</h2><p>Super Admin review is required before these details can be used for tax documentation.</p></div><div className="partner-list-row"><div><strong>{profile?"Last submitted":"No tax profile submitted"}</strong>{profile&&<small>Updated {new Date(profile.updated_at).toLocaleString("en-IN")}</small>}{profile?.gstin&&<small>GSTIN · {profile.gstin}</small>}{profile?.pan_number&&<small>PAN · {profile.pan_number}</small>}</div><span className="status-pill">{profile?.verification_status??"pending"}</span></div></section>
  </div>
 </main>;
}
