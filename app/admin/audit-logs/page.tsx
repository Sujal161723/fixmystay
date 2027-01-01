import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

const when=(value:string)=>new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});
const label=(value:string)=>value.replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());

export default async function AdminAuditLogs({searchParams}:{searchParams:Promise<{action?:string;entity?:string;from?:string;to?:string}>}) {
 const p=await searchParams;
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 const userId=claims?.claims?.sub;
 if(authError||!userId) redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
 let query=supabase.from("admin_audit_logs").select("id,actor_user_id,action,entity_type,entity_id,details,created_at").order("created_at",{ascending:false}).limit(500);
 if(p.action) query=query.ilike("action","%"+p.action.trim().slice(0,80)+"%");
 if(p.entity) query=query.eq("entity_type",p.entity);
 if(p.from) query=query.gte("created_at",new Date(p.from+"T00:00:00").toISOString());
 if(p.to) query=query.lt("created_at",new Date(new Date(p.to+"T00:00:00").getTime()+86400000).toISOString());
 const {data,error}=await query;
 const logs=data??[];
 const actorIds=[...new Set(logs.map(x=>x.actor_user_id).filter(Boolean))];
 const {data:profiles}=actorIds.length?await supabase.from("profiles").select("id,display_name,phone").in("id",actorIds):{data:[]};
 const actorMap=new Map((profiles??[]).map(x=>[x.id,x]));
 const actions=[...new Set(logs.map(x=>x.action))].sort();
 const entities=[...new Set(logs.map(x=>x.entity_type))].sort();
 const errorMessage=error;
 return <main className="admin-console">
 <aside className="admin-sidebar"><Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>ADMIN CONSOLE</small></span></Link><div className="admin-nav-label">WORKSPACE</div><Link className="admin-nav" href="/admin/control-center">▦ Overview</Link><div className="admin-nav-label">OPERATIONS</div><Link className="admin-nav" href="/admin/hotels">⌂ Hotels & properties</Link><Link className="admin-nav" href="/admin/partner-verification">▣ Partner verification</Link><Link className="admin-nav" href="/admin/property-quality">✓ Property quality review</Link><Link className="admin-nav" href="/admin/onboarding-timeline">◷ Onboarding timeline</Link><Link className="admin-nav active" href="/admin/audit-logs">≡ Audit log</Link><div className="admin-sidebar-bottom"><span className="admin-online-dot"/>Live Supabase workspace<small>Super Admin access verified</small></div></aside>
 <section className="admin-main"><header className="admin-topbar"><div className="admin-breadcrumb">FIXMYSTAY <span>/</span> Audit log</div><div className="admin-top-actions"><span className="admin-live"><i/> LIVE DATA</span><form action={signOut}><button className="admin-logout">Sign out</button></form></div></header>
 <div className="admin-page"><div className="admin-page-heading"><div><p>SECURITY & ACCOUNTABILITY</p><h1>Audit log</h1><span>Review recorded administrative actions and affected records.</span></div><Link className="admin-primary-link" href="/admin/control-center">Control center ↗</Link></div>
 {errorMessage&&<div className="admin-alert">Audit logs could not be loaded: {errorMessage.message}</div>}
 <section className="admin-kpis"><article className="admin-kpi kpi-violet"><div><span>Events shown</span><b>≡</b></div><strong>{logs.length}</strong><small>Latest 500 matching events</small></article><article className="admin-kpi kpi-blue"><div><span>Action types</span><b>↗</b></div><strong>{actions.length}</strong><small>Distinct recorded actions</small></article><article className="admin-kpi kpi-green"><div><span>Entity types</span><b>▣</b></div><strong>{entities.length}</strong><small>Types of affected records</small></article></section>
 <form className="partner-form" method="get"><div className="form-two"><label>Action contains<input name="action" defaultValue={p.action??""} placeholder="e.g. hotel_status_changed"/></label><label>Entity type<select name="entity" defaultValue={p.entity??""}><option value="">All entities</option>{entities.map(e=><option key={e} value={e}>{label(e)}</option>)}</select></label></div><div className="form-two"><label>From date<input name="from" type="date" defaultValue={p.from??""}/></label><label>To date<input name="to" type="date" defaultValue={p.to??""}/></label></div><button type="submit">Filter audit events</button><Link className="text-link" href="/admin/audit-logs">Clear filters</Link></form>
 <div className="admin-section-heading"><h2>Recorded activity</h2><span>Newest first · read-only</span></div><section className="admin-surface">{logs.length?<div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Record ID</th><th>Details</th></tr></thead><tbody>{logs.map(log=>{const actor=actorMap.get(log.actor_user_id);const details=log.details&&typeof log.details==="object"?JSON.stringify(log.details):String(log.details??"—");return <tr key={log.id}><td>{when(log.created_at)}</td><td><strong>{actor?.display_name||"System / unavailable"}</strong><small>{log.actor_user_id||"No actor ID"}</small></td><td><strong>{label(log.action)}</strong></td><td>{label(log.entity_type)}</td><td><small>{log.entity_id||"—"}</small></td><td><small style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{details}</small></td></tr>})}</tbody></table></div>:<p className="admin-empty">{errorMessage?"No audit events could be displayed.":"No audit events match these filters."}</p>}</section>
 <div className="admin-footer-note">This page is read-only and shows only events written to admin_audit_logs. It does not imply every platform action is currently audited. Records are limited to the latest 500 matching events.</div></div></section></main>;
}