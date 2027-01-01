import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AdminWorkspaceShell } from "@/components/admin/admin-workspace-shell";

type Hotel = { id: string; name: string; city: string; address: string; status: string; created_at: string };

export default async function AdminHotels({ searchParams }: { searchParams: Promise<{ city?: string; status?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: roles } = await supabase.from("user_roles").select("role,hotel_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).limit(1);
  if (!roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");
  let query = supabase.from("hotels").select("id,name,city,address,status,created_at").order("created_at", { ascending: false });
  if (params.city) query = query.eq("city", params.city);
  if (params.status) query = query.eq("status", params.status);
  const { data, error } = await query.limit(500);
  const hotels = (data ?? []) as Hotel[];
  const cities = [...new Set(hotels.map(h => h.city).filter(Boolean))].sort();
  const approved = hotels.filter(h => h.status === "approved").length;
  const pending = hotels.filter(h => ["draft", "pending_review"].includes(h.status)).length;
  const suspended = hotels.filter(h => h.status === "suspended").length;

  return <AdminWorkspaceShell active="/admin/hotels">
    <div className="admin-page-heading"><div><p>PROPERTY OPERATIONS</p><h1>Hotels & properties</h1><span>Manage property records, location and onboarding status across FIXMYSTAY.</span></div><span className="admin-date-chip">{hotels.length} properties in current view</span></div>
    {error && <div className="admin-alert">Hotel directory could not be loaded: {error.message}</div>}
    <section className="admin-kpis admin-kpis-v2 admin-module-kpis">
      <article className="admin-kpi"><div><span>Total properties</span><b>⌂</b></div><strong>{hotels.length}</strong><small>Properties in current filtered result</small></article>
      <article className="admin-kpi"><div><span>Approved</span><b>✓</b></div><strong>{approved}</strong><small>Approved properties</small></article>
      <article className="admin-kpi"><div><span>Draft / pending review</span><b>◷</b></div><strong>{pending}</strong><small>Require onboarding action</small></article>
      <article className="admin-kpi"><div><span>Suspended</span><b>!</b></div><strong>{suspended}</strong><small>Not available for normal operations</small></article>
    </section>
    <section className="admin-surface admin-module-surface">
      <div className="admin-surface-head"><div><p>PROPERTY MASTER</p><h2>Property directory</h2></div><Link href="/admin/partner-onboarding">Onboarding queue ↗</Link></div>
      <form method="get" className="admin-filter-bar"><label>City<select name="city" defaultValue={params.city ?? ""}><option value="">All cities</option>{cities.map(city => <option key={city} value={city}>{city}</option>)}</select></label><label>Status<select name="status" defaultValue={params.status ?? ""}><option value="">All statuses</option>{["draft", "pending_review", "approved", "rejected", "suspended"].map(status => <option key={status} value={status}>{status.replace(/_/g, " ")}</option>)}</select></label><button type="submit" className="admin-filter-button">Apply filters</button><Link className="admin-clear-filter" href="/admin/hotels">Clear</Link></form>
      <div className="admin-table-wrap"><table className="admin-booking-table admin-property-table"><thead><tr><th>Property</th><th>City</th><th>Address</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>
        {hotels.map(h => <tr key={h.id}><td><strong>{h.name}</strong></td><td>{h.city}</td><td className="admin-address-cell">{h.address}</td><td><span className={"booking-status booking-" + h.status}>{h.status.replace(/_/g, " ")}</span></td><td>{new Date(h.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</td><td><Link href={"/admin/hotels/" + h.id}>Manage ↗</Link></td></tr>)}
        {!hotels.length && <tr><td colSpan={6} className="admin-table-empty">{error ? "Property records unavailable." : "No properties match these filters."}</td></tr>}
      </tbody></table></div>
    </section>
    <p className="admin-footer-note">Property status is read from live Supabase records. This directory does not create sample properties or infer approval.</p>
  </AdminWorkspaceShell>;
}
