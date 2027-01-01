import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { assignStaffRole, revokeStaffRole } from "@/app/actions/admin-staff";

export default async function AdminStaff({ searchParams }: { searchParams: Promise<{ error?: string; updated?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: roles } = await supabase.from("user_roles").select("role,hotel_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).limit(1);
  if (!roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");
  const { data } = await supabase.from("user_roles").select("user_id,role,city,hotel_id,created_at").in("role",["super_admin","field_executive","support_agent","finance_manager"]).order("created_at",{ascending:false}).limit(250);
  const staff = data ?? [];
  return <main className="partner-shell"><header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">STAFF & ACCESS</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header><div className="partner-content"><div className="partner-heading"><div><p className="auth-kicker">ROLE-BASED ACCESS CONTROL</p><h1>Staff directory</h1><p>Review assigned operational roles and city scopes.</p></div><Link className="text-link" href="/admin/control-center">← Control center</Link></div>{params.error && <p className="auth-error">{params.error}</p>}{params.updated && <p className="auth-success">Staff role updated and audit logged.</p>}<section className="partner-panel"><div className="panel-heading"><h2>Assign operational role</h2><p>Enter the email of an existing email-verified FIXMYSTAY account. Field executives require a city assignment; support and finance roles are global but limited to their own modules.</p></div><form className="partner-form" action={assignStaffRole}><label>Registered account email<input name="email" type="email" required placeholder="staff@example.com"/></label><div className="form-two"><label>Role<select name="role" defaultValue="field_executive"><option value="field_executive">Field Executive</option><option value="support_agent">Support Agent</option><option value="finance_manager">Finance Manager</option></select></label><label>Assigned city<input name="city" placeholder="Nagpur (required for Field Executive)"/></label></div><button type="submit">Assign role</button></form></section><section className="partner-panel" style={{marginTop:16}}><div className="panel-heading"><h2>Current staff assignments</h2><p>Roles are enforced by Supabase RLS and audited when assigned or revoked.</p></div><div className="partner-list">{staff.map(s=><div className="partner-list-row" key={s.user_id+s.role}><div><strong>{s.user_id}</strong><small>{s.city ?? (s.hotel_id ? "Hotel scoped" : "Global scope")}</small></div><span className="status-pill">{s.role.replace("_"," ")}</span>{s.role !== "super_admin" && <form action={revokeStaffRole}><input type="hidden" name="user_id" value={s.user_id}/><input type="hidden" name="role" value={s.role}/><button type="submit">Revoke</button></form>}</div>)}</div>{!staff.length&&<p className="empty-note">No staff roles assigned.</p>}</section></div></main>;
}
