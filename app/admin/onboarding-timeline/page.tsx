import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

const when=(value:string)=>new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});
const title=(value:string)=>value.replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());

export default async function AdminOnboardingTimeline({searchParams}:{searchParams:Promise<{status?:string;city?:string}>}) {
 const params=await searchParams;
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 const userId=claims?.claims?.sub;
 if(authError||!userId) redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
 let query=supabase.from("hotels").select("id,name,city,status,created_at,verified_at,partner_review_note").order("created_at",{ascending:false}).limit(500);
 if(params.status) query=query.eq("status",params.status);
 if(params.city) query=query.ilike("city",params.city);
 const {data:hotels,error}=await query;
 const rows=hotels??[];
 const ids=rows.map(h=>h.id);
 const [auditResult,kycResult]=ids.length?await Promise.all([
  supabase.from("admin_audit_logs").select("id,entity_id,action,details,created_at").eq("entity_type","hotel").in("entity_id",ids).order("created_at",{ascending:false}).limit(5000),
  supabase.from("hotel_kyc_documents").select("id,hotel_id,document_type,verification_status,created_at,reviewed_at,review_notes").in("hotel_id",ids).order("created_at",{ascending:false}).limit(5000)
 ]):[{data:[],error:null},{data:[],error:null}];
 const eventsByHotel=new Map<string,{at:string;name:string;detail:string}[]>();
 for(const h of rows) eventsByHotel.set(h.id,[{at:h.created_at,name:"Application created",detail:"Partner submitted property application."}]);
 for(const d of kycResult.data??[]){
  const events=eventsByHotel.get(d.hotel_id)??[];
  events.push({at:d.created_at,name:"KYC uploaded · "+title(d.document_type),detail:"Document status: "+title(d.verification_status)});
  if(d.reviewed_at) events.push({at:d.reviewed_at,name:"KYC reviewed · "+title(d.document_type),detail:d.review_notes||("Review result: "+title(d.verification_status))});
  eventsByHotel.set(d.hotel_id,events);
 }
 for(const a of auditResult.data??[]){
  const events=eventsByHotel.get(a.entity_id)??[];
  const details=a.details&&typeof a.details==="object"?a.details as Record<string,unknown>:{};
  const status=typeof details.status==="string"?title(details.status):"";
  const note=typeof details.review_note==="string"?details.review_note:"";
  events.push({at:a.created_at,name:title(a.action),detail:[status,note].filter(Boolean).join(" · ")||"Admin action recorded."});
  eventsByHotel.set(a.entity_id,events);
 }
 const cities=[...new Set(rows.map(h=>h.city).filter(Boolean))].sort();
 const errorMessage=error||auditResult.error||kycResult.error;
 return <main className="admin-console">
  <aside className="admin-sidebar"><Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>ADMIN CONSOLE</small></span></Link><div className="admin-nav-label">WORKSPACE</div><Link className="admin-nav" href="/admin/control-center">▦ Overview</Link><div className="admin-nav-label">OPERATIONS</div><Link className="admin-nav" href="/admin/hotels">⌂ Hotels & properties</Link><Link className="admin-nav" href="/admin/partner-verification">▣ Partner verification</Link><Link className="admin-nav" href="/admin/property-quality">✓ Property quality review</Link><Link className="admin-nav active" href="/admin/onboarding-timeline">◷ Onboarding timeline</Link><Link className="admin-nav" href="/admin/kyc">▤ KYC document review</Link><div className="admin-sidebar-bottom"><span className="admin-online-dot"/>Live Supabase workspace<small>Super Admin access verified</small></div></aside>
  <section className="admin-main"><header className="admin-topbar"><div className="admin-breadcrumb">FIXMYSTAY <span>/</span> Onboarding timeline</div><div className="admin-top-actions"><span className="admin-live"><i/> LIVE DATA</span><form action={signOut}><button className="admin-logout">Sign out</button></form></div></header>
   <div className="admin-page"><div className="admin-page-heading"><div><p>PARTNER LIFECYCLE</p><h1>Onboarding timeline</h1><span>Application, KYC uploads, reviews, corrections and approval events.</span></div><Link className="admin-primary-link" href="/admin/hotels">Property directory ↗</Link></div>
   {errorMessage&&<div className="admin-alert">Timeline data may be incomplete: {errorMessage.message}</div>}
   <form className="partner-form" method="get"><div className="form-two"><label>City<select name="city" defaultValue={params.city??""}><option value="">All cities</option>{cities.map(city=><option key={city} value={city}>{city}</option>)}</select></label><label>Property status<select name="status" defaultValue={params.status??""}><option value="">All statuses</option>{["draft","pending_review","approved","rejected","suspended"].map(s=><option key={s} value={s}>{title(s)}</option>)}</select></label></div><button type="submit">Apply filters</button></form>
   <section className="admin-kpis"><article className="admin-kpi kpi-violet"><div><span>Applications shown</span><b>⌂</b></div><strong>{rows.length}</strong><small>Latest 500 matching records</small></article><article className="admin-kpi kpi-orange"><div><span>Pending review</span><b>◷</b></div><strong>{rows.filter(h=>h.status==="pending_review").length}</strong><small>Awaiting admin decision</small></article><article className="admin-kpi kpi-green"><div><span>Approved</span><b>✓</b></div><strong>{rows.filter(h=>h.status==="approved").length}</strong><small>Current approved status</small></article><article className="admin-kpi kpi-blue"><div><span>Changes required</span><b>!</b></div><strong>{rows.filter(h=>h.status==="rejected").length}</strong><small>Rejected / correction needed</small></article></section>
   <div className="admin-section-heading"><h2>Property activity</h2><span>Events are shown newest first within each property.</span></div>
   {rows.length?rows.map(h=><section className="admin-surface" key={h.id} style={{marginBottom:16}}><div className="admin-surface-head"><div><p>{h.city||"City not set"} · {when(h.created_at)}</p><h2>{h.name}</h2></div><span className={"booking-status booking-"+h.status}>{title(h.status)}</span><Link href={"/admin/hotels/"+h.id}>Inspect ↗</Link></div>{h.partner_review_note&&<div className="admin-alert"><strong>Latest partner feedback:</strong> {h.partner_review_note}</div>}<div className="partner-list">{(eventsByHotel.get(h.id)??[]).sort((a,b)=>new Date(b.at).getTime()-new Date(a.at).getTime()).map((event,i)=><div className="partner-list-row" key={event.at+event.name+i}><div><strong>{event.name}</strong><small>{event.detail}</small></div><span>{when(event.at)}</span></div>)}</div><p className="admin-footer-note">{h.verified_at?"Verified "+when(h.verified_at):"Not yet verified"}</p></section>):<section className="admin-surface"><p className="admin-empty">No property applications match these filters.</p></section>}
   <div className="admin-footer-note">This timeline combines property creation, KYC upload/review timestamps and recorded admin audit events. Older actions appear only if they were logged; it is not a guaranteed complete historical record.</div></div></section></main>;
}