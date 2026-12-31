import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

export default async function AdminHotels({ searchParams }: { searchParams: Promise<{ city?: string; status?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: roles } = await supabase.from("user_roles").select("role,hotel_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).limit(1);
  if (!roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");
  let query = supabase.from("hotels").select("id,name,city,address,status,created_at").order("created_at",{ascending:false});
  if (params.city) query = query.ilike("city",params.city);
  if (params.status) query = query.eq("status",params.status);
  const { data, error } = await query.limit(500);
  const hotels = data ?? [];
  const cities = [...new Set((data ?? []).map(h=>h.city))].sort();
  return <main className="partner-shell"><header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">PROPERTY MANAGEMENT</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header><div className="partner-content"><div className="partner-heading"><div><p className="auth-kicker">SUPER ADMIN · PROPERTY MASTER</p><h1>Hotel directory</h1><p>Filter Maharashtra properties by city and onboarding status.</p></div><Link className="text-link" href="/admin/dashboard">← Admin dashboard</Link></div>
    <form className="partner-form" method="get"><div className="form-two"><label>City<select name="city" defaultValue={params.city ?? ""}><option value="">All cities</option>{cities.map(city=><option key={city} value={city}>{city}</option>)}</select></label><label>Status<select name="status" defaultValue={params.status ?? ""}><option value="">All statuses</option>{["draft","pending_review","approved","rejected","suspended"].map(s=><option key={s} value={s}>{s.replace("_"," ")}</option>)}</select></label></div><button type="submit">Apply filters</button></form>
    {error && <p className="auth-error">Hotel directory could not be loaded.</p>}<section className="partner-panel" style={{marginTop:16}}><div className="panel-heading"><h2>{hotels.length} properties</h2></div><div className="partner-list">{hotels.map(h=><div className="partner-list-row" key={h.id}><div><strong>{h.name}</strong><small>{h.address}, {h.city}</small></div><span className={"status-pill "+(h.status==="approved"?"approved":"")}>{h.status.replace(/_/g," ")}</span><Link className="text-link" href={"/admin/hotels/"+h.id}>Manage →</Link></div>)}</div>{!hotels.length&&!error&&<p className="empty-note">No hotels match these filters.</p>}</section></div></main>;
}
