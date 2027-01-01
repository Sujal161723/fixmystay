import Link from "next/link";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
import {signOut} from "@/app/actions/auth";
type Row={hotel_id:string;hotel_name:string;city:string;owner_user_id:string;owner_name:string;owner_phone:string|null;property_status:string;required_kyc_approved:number;required_kyc_missing:string[];pending_kyc:number;active_categories:number;active_rooms:number;active_rate_plans:number;photo_count:number;progress_percent:number;onboarding_stage:string;submitted_at:string;review_note:string|null};
const label=(s:string)=>s.replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());
export default async function PartnerOnboarding({searchParams}:{searchParams:Promise<{stage?:string}>}){
 const params=await searchParams;const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const uid=claims?.claims?.sub;
 if(error||!uid)redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",uid).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role)redirect("/admin/login?error=Super%20Admin%20access%20required");
 const {data,error:reportError}=await supabase.rpc("admin_get_partner_onboarding_overview");
 const all=(data??[]) as Row[];
 const stages=["all","documents_pending","setup_incomplete","ready_for_review","live","rejected","suspended"];
 const selected=stages.includes(params.stage??"")?params.stage??"all":"all";
 const rows=all.filter(r=>selected==="all"||r.onboarding_stage===selected);
 const count=(s:string)=>all.filter(r=>r.onboarding_stage===s).length;
 const ready=count("ready_for_review"),pending=count("documents_pending")+count("setup_incomplete");
 return <main className="partner-shell"><header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">PARTNER ONBOARDING</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header><div className="partner-content">
 <div className="partner-heading"><div><p className="auth-kicker">SUPER ADMIN · PARTNER OPERATIONS</p><h1>Partner onboarding pipeline</h1><p>Track each property from application submission through KYC, inventory setup and approval.</p></div><Link className="text-link" href="/admin/control-center">← Control center</Link></div>
 {reportError&&<p className="auth-error">Onboarding report unavailable: {reportError.message}</p>}
 <section className="partner-metrics"><article><strong>{all.length}</strong><span>Total applications</span></article><article><strong>{pending}</strong><span>Needs partner setup</span></article><article><strong>{ready}</strong><span>Ready for review</span></article><article><strong>{count("live")}</strong><span>Approved / live</span></article><article><strong>{count("rejected")}</strong><span>Rejected</span></article></section>
 <section className="partner-panel"><div className="panel-heading"><h2>Application pipeline</h2><p>Readiness checks include three approved KYC documents, an active room category, active room, active rate plan and at least one property photo. Final approval remains a separate Super Admin action.</p></div>
 <form method="get" className="partner-form" style={{display:"flex",gap:12,alignItems:"end",flexWrap:"wrap",marginBottom:16}}><label>Pipeline stage<select name="stage" defaultValue={selected}><option value="all">All stages</option>{stages.slice(1).map(s=><option key={s} value={s}>{label(s)}</option>)}</select></label><button type="submit">Filter</button></form>
 <div className="partner-list">{rows.map(r=><article className="partner-list-row" key={r.hotel_id} style={{alignItems:"flex-start"}}><div style={{flex:1,minWidth:260}}><strong>{r.hotel_name} · {r.city}</strong><small>Partner: {r.owner_name} · {r.owner_phone??"Phone unavailable"}</small><small>Submitted: {new Date(r.submitted_at).toLocaleString("en-IN")}</small><div style={{height:8,background:"#e8edf3",borderRadius:8,overflow:"hidden",margin:"12px 0 6px",maxWidth:520}}><div style={{height:"100%",width:r.progress_percent+"%",background:r.progress_percent===100?"#16a34a":"#d97706"}}/></div><small>Onboarding readiness: {r.progress_percent}% · KYC {r.required_kyc_approved}/3 approved · {r.pending_kyc} documents pending</small><small>Room categories: {r.active_categories} · Active rooms: {r.active_rooms} · Rate plans: {r.active_rate_plans} · Photos: {r.photo_count}</small>{r.required_kyc_missing?.length>0&&<small>Missing / unapproved KYC: {r.required_kyc_missing.map(label).join(" · ")}</small>}{r.review_note&&<small>Review note: {r.review_note}</small>}<div style={{display:"flex",gap:14,flexWrap:"wrap",marginTop:10}}><Link className="text-link" href={"/admin/hotels/"+r.hotel_id}>Manage property & approval →</Link><Link className="text-link" href="/admin/kyc">Review KYC documents →</Link></div></div><div style={{display:"grid",gap:8,minWidth:145}}><span className={"status-pill "+(r.onboarding_stage==="live"?"approved":"")}>{label(r.onboarding_stage)}</span><small>Listing: {label(r.property_status)}</small></div></article>)}{!rows.length&&!reportError&&<p className="empty-note">No applications in this stage.</p>}</div></section>
 <p className="partner-footnote">The progress score is an operational checklist, not a legal certification. GST profile compliance is monitored separately in the tax compliance dashboard.</p>
 </div></main>;
}
