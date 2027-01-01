import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { submitPayoutBankProfile, createRazorpayXBeneficiary } from "@/app/actions/partner-payout-settings";

type BankProfile = { account_holder_name: string; bank_name: string; ifsc_code: string; account_last4: string; beneficiary_reference: string | null; verification_status: string; review_note: string | null; updated_at: string };

export default async function PartnerPayoutSettings({ searchParams }: { searchParams: Promise<{ error?: string; submitted?: string; beneficiary?: string }> }) {
 const params = await searchParams;
 const supabase = await createClient();
 const { data: claims, error: authError } = await supabase.auth.getClaims();
 const userId = claims?.claims?.sub;
 if (authError || !userId) redirect("/partner/login");
 const { data: hotel } = await supabase.from("hotels").select("name,city,status").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(1).maybeSingle();
 const [{ data, error }, { data: history, error: historyError }, { data: beneficiaryData }] = await Promise.all([supabase.rpc("partner_get_payout_bank_profile"), supabase.rpc("partner_list_payout_bank_profile_history"), supabase.rpc("partner_get_razorpayx_beneficiary_status")]);
 const beneficiary = beneficiaryData?.[0] ?? null;
 const profile = (data?.[0] ?? null) as BankProfile | null;
 return <main className="partner-shell">
  <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><Link className="partner-signout" href="/partner/dashboard">Partner dashboard</Link><Link className="partner-signout" href="/partner/tax-profile">GST & tax profile</Link></header>
  <div className="partner-content">
   <div className="partner-heading"><div><p className="auth-kicker">PARTNER FINANCE</p><h1>Payout bank settings</h1><p>{hotel?.name ?? "Your property"} · {hotel?.city ?? "Hotel partner"}</p></div></div>
   <section className="partner-panel"><div className="panel-heading"><h2>Bank account verification</h2><p>Submit beneficiary details for admin review. Do not enter your full bank account number here.</p></div>
    {params.error && <p className="auth-error">{params.error}</p>}{params.submitted && <p className="auth-success">Bank profile submitted for Super Admin review.</p>}{params.beneficiary && <p className="auth-success">RazorpayX beneficiary reference created successfully.</p>}{error && <p className="auth-error">{error.message}</p>}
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
    {beneficiary && <p className="partner-footnote">RazorpayX beneficiary: {beneficiary.beneficiary_status.replace(/_/g," ")}{beneficiary.razorpayx_fund_account_id ? ` · Reference ${beneficiary.razorpayx_fund_account_id}` : ""}</p>}{profile?.verification_status === "approved" && beneficiary?.beneficiary_status !== "created" && <div className="partner-panel" style={{marginTop:20}}><div className="panel-heading"><h2>Register RazorpayX beneficiary</h2><p>Full account number is sent to RazorpayX for beneficiary creation and is not saved in FIXMYSTAY. Use only the account matching the approved profile.</p></div><form action={createRazorpayXBeneficiary} className="partner-form"><label>Full bank account number<input name="account_number" required minLength={5} maxLength={35} autoComplete="off" /></label><label>Partner contact phone (10 digits)<input name="contact_phone" required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} /></label><p className="partner-footnote">By submitting, you authorize FIXMYSTAY to send these bank details to RazorpayX to create a payout beneficiary. Do not submit OTP, PIN or banking passwords.</p><button type="submit">Create RazorpayX beneficiary</button></form></div>}
   </section>
   <section className="partner-panel"><div className="panel-heading"><h2>Bank profile change history</h2><p>Previous details and admin decisions are retained for audit. Account numbers are never shown beyond the last four digits.</p></div>{historyError && <p className="auth-error">{historyError.message}</p>}<div className="partner-list">{(history ?? []).map((entry: {event_type:string;previous_snapshot:Record<string,string>|null;current_snapshot:Record<string,string>;created_at:string},i:number)=><article className="partner-list-row" key={i}><div><strong>{entry.event_type.replace(/_/g," ")}</strong><small>{new Date(entry.created_at).toLocaleString("en-IN")}</small><small>{entry.current_snapshot.bank_name} · {entry.current_snapshot.account_holder_name} · •••• {entry.current_snapshot.account_last4} · {entry.current_snapshot.ifsc_code}</small><small>Status: {entry.current_snapshot.verification_status}</small>{entry.current_snapshot.review_note && <small>Review note: {entry.current_snapshot.review_note}</small>}</div></article>)}{!history?.length && <p className="empty-note">No change history yet.</p>}</div></section>
  </div>
 </main>;
}
