import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { submitPayoutBankProfile } from "@/app/actions/partner-payout-settings";

type BankProfile = { account_holder_name: string; bank_name: string; ifsc_code: string; account_last4: string; beneficiary_reference: string | null; verification_status: string; review_note: string | null; updated_at: string };

export default async function PartnerPayoutSettings({ searchParams }: { searchParams: Promise<{ error?: string; submitted?: string }> }) {
 const params = await searchParams;
 const supabase = await createClient();
 const { data: claims, error: authError } = await supabase.auth.getClaims();
 const userId = claims?.claims?.sub;
 if (authError || !userId) redirect("/partner/login");
 const { data: hotel } = await supabase.from("hotels").select("name,city,status").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(1).maybeSingle();
 const { data, error } = await supabase.rpc("partner_get_payout_bank_profile");
 const profile = (data?.[0] ?? null) as BankProfile | null;
 return <main className="partner-shell">
  <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><Link className="partner-signout" href="/partner/dashboard">Partner dashboard</Link></header>
  <div className="partner-content">
   <div className="partner-heading"><div><p className="auth-kicker">PARTNER FINANCE</p><h1>Payout bank settings</h1><p>{hotel?.name ?? "Your property"} · {hotel?.city ?? "Hotel partner"}</p></div></div>
   <section className="partner-panel"><div className="panel-heading"><h2>Bank account verification</h2><p>Submit beneficiary details for admin review. Do not enter your full bank account number here.</p></div>
    {params.error && <p className="auth-error">{params.error}</p>}{params.submitted && <p className="auth-success">Bank profile submitted for Super Admin review.</p>}{error && <p className="auth-error">{error.message}</p>}
    {profile && <div className="partner-list-row"><div><strong>{profile.bank_name} · •••• {profile.account_last4}</strong><small>{profile.account_holder_name} · IFSC {profile.ifsc_code}</small>{profile.beneficiary_reference && <small>Provider beneficiary reference: {profile.beneficiary_reference}</small>}{profile.review_note && <small>Admin note: {profile.review_note}</small>}<small>Updated {new Date(profile.updated_at).toLocaleString("en-IN")}</small></div><span className="status-pill">{profile.verification_status.replace(/_/g," ")}</span></div>}
    <form action={submitPayoutBankProfile} className="partner-form">
     <label>Account holder name<input name="account_holder_name" required minLength={2} maxLength={120} defaultValue={profile?.account_holder_name ?? ""}/></label>
     <label>Bank name<input name="bank_name" required minLength={2} maxLength={120} defaultValue={profile?.bank_name ?? ""}/></label>
     <label>IFSC code<input name="ifsc_code" required minLength={11} maxLength={11} pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" defaultValue={profile?.ifsc_code ?? ""}/></label>
     <label>Last 4 digits of account number<input name="account_last4" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} defaultValue={profile?.account_last4 ?? ""}/></label>
     <label>RazorpayX / payout provider beneficiary reference (if already created)<input name="beneficiary_reference" maxLength={160} defaultValue={profile?.beneficiary_reference ?? ""}/></label>
     <p className="partner-footnote">Only the last four digits are stored. Full account number, CVV, OTP and internet banking credentials are never requested. Submitting changes the profile to Pending review.</p>
     <button type="submit">Submit bank details for review</button>
    </form>
   </section>
  </div>
 </main>;
}
