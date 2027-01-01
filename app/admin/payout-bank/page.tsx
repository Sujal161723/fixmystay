import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { reviewPayoutBankProfile } from "@/app/actions/admin-kyc";

type BeneficiaryRow = { profile_id:string; beneficiary_status:string; razorpayx_contact_id:string|null; razorpayx_fund_account_id:string|null; beneficiary_created_at:string|null; last_error_code:string|null; payout_eligible:boolean; eligibility_reason:string };\ntype BankRow = { id:string; hotel_id:string; hotel_name:string; city:string; account_holder_name:string; bank_name:string; ifsc_code:string; account_last4:string; beneficiary_reference:string|null; verification_status:string; review_note:string|null; created_at:string };

export default async function AdminPayoutBank({ searchParams }: { searchParams: Promise<{ error?:string; updated?:string }> }) {
 const params=await searchParams; const supabase=await createClient();
 const {data:claims}=await supabase.auth.getClaims(); const userId=claims?.claims?.sub;
 if(!userId) redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
 const {data,error}=await supabase.rpc("admin_list_payout_bank_profiles");
 const rows=(data??[]) as BankRow[];\n const {data:beneficiaryRows,error:beneficiaryError}=await supabase.rpc("admin_list_payout_beneficiary_status");\n const beneficiaryByProfile=new Map(((beneficiaryRows??[]) as BeneficiaryRow[]).map(item=>[item.profile_id,item]));
 const historyResults=await Promise.all(rows.map(async row=>{const {data:history}=await supabase.rpc("admin_list_payout_bank_profile_history",{p_profile_id:row.id});return [row.id,history??[]] as const;}));
 const historyByProfile=new Map(historyResults);
 return <main className="partner-shell">
  <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">PAYOUT VERIFICATION</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
  <div className="partner-content">
   <div className="partner-heading"><div><p className="auth-kicker">SUPER ADMIN · FINANCE</p><h1>Payout bank verification</h1><p>Review bank verification and RazorpayX beneficiary readiness before payout approval.</p></div><Link className="text-link" href="/admin/finance">Finance dashboard</Link></div>
   {params.error&&<p className="auth-error">{params.error}</p>}{beneficiaryError&&<p className="auth-error">Beneficiary status unavailable: {beneficiaryError.message}</p>}{params.updated&&<p className="auth-success">Bank profile review saved.</p>}{error&&<p className="auth-error">{error.message}</p>}
   <section className="partner-panel"><div className="panel-heading"><h2>{rows.length} bank profiles</h2><p>Only masked account digits are stored. Approving this profile records an admin decision; it does not create a beneficiary or send a bank transfer.</p></div>
    {rows.length?<div className="partner-list">{rows.map(row=><article className="partner-list-row" key={row.id} style={{alignItems:"flex-start"}}><div style={{flex:1,minWidth:220}}><strong>{row.hotel_name} · {row.city}</strong><small>{row.account_holder_name} · {row.bank_name}</small><small>Account ending {row.account_last4} · IFSC {row.ifsc_code}</small>{row.beneficiary_reference&&<small>Provider reference: {row.beneficiary_reference}</small>}{row.review_note&&<small>Previous note: {row.review_note}</small>}{beneficiaryByProfile.get(row.id)&&<><small>RazorpayX beneficiary: {beneficiaryByProfile.get(row.id)?.beneficiary_status.replace(/_/g," ")}</small>{beneficiaryByProfile.get(row.id)?.razorpayx_fund_account_id&&<small>Fund Account: {beneficiaryByProfile.get(row.id)?.razorpayx_fund_account_id}</small>}<small>Payout eligibility: {beneficiaryByProfile.get(row.id)?.payout_eligible ? "Eligible" : beneficiaryByProfile.get(row.id)?.eligibility_reason}</small></>}<small>Submitted {new Date(row.created_at).toLocaleString("en-IN")}</small></div><div style={{display:"grid",gap:8,minWidth:220}}><span className="status-pill">{row.verification_status.replace(/_/g," ")}</span>{row.verification_status==="pending"&&<form className="partner-form" action={reviewPayoutBankProfile}><input type="hidden" name="profile_id" value={row.id}/><label>Review note<input name="review_note" maxLength={500} placeholder="Reason or internal note"/></label><div className="form-two"><button name="status" value="approved">Approve</button><button name="status" value="on_hold">Hold</button></div><button name="status" value="rejected">Reject with reason</button></form>}{(historyByProfile.get(row.id)??[]).length>0&&<details><summary>Change history ({(historyByProfile.get(row.id)??[]).length})</summary>{(historyByProfile.get(row.id)??[]).map((entry:{event_type:string;current_snapshot:Record<string,string>;created_at:string},i:number)=><small key={i}>{new Date(entry.created_at).toLocaleString("en-IN")} · {entry.event_type.replace(/_/g," ")} · {entry.current_snapshot.bank_name} · •••• {entry.current_snapshot.account_last4} · {entry.current_snapshot.verification_status}</small>)}</details>}</div></article>)}</div>:!error&&<p className="empty-note">No partner bank profiles submitted yet.</p>}
   </section>
  </div>
 </main>;
}
