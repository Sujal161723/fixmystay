import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

const required = ["business_registration", "owner_identity", "address_proof"];
const label = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

export default async function AdminPropertyQuality() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const [hotelResult, categoryResult, roomResult, rateResult, photoResult, kycResult] = await Promise.all([
    supabase.from("hotels").select("id,name,city,address,description,status").order("created_at", { ascending: false }).limit(500),
    supabase.from("room_categories").select("id,hotel_id,active").limit(5000),
    supabase.from("rooms").select("id,hotel_id,room_category_id,active").limit(10000),
    supabase.from("rate_plans").select("id,hotel_id,room_category_id,active").limit(10000),
    supabase.from("hotel_photos").select("id,hotel_id").limit(10000),
    supabase.from("hotel_kyc_documents").select("id,hotel_id,document_type,verification_status").limit(10000),
  ]);
  const errors = [hotelResult, categoryResult, roomResult, rateResult, photoResult, kycResult].filter(x => x.error);
  const hotels = hotelResult.data ?? [];
  const categories = categoryResult.data ?? [];
  const rooms = roomResult.data ?? [];
  const rates = rateResult.data ?? [];
  const photos = photoResult.data ?? [];
  const documents = kycResult.data ?? [];
  const rows = hotels.map(hotel => {
    const ownCategories = categories.filter(x => x.hotel_id === hotel.id && x.active);
    const ownRooms = rooms.filter(x => x.hotel_id === hotel.id && x.active);
    const ownRates = rates.filter(x => x.hotel_id === hotel.id && x.active);
    const ownPhotos = photos.filter(x => x.hotel_id === hotel.id);
    const ownDocs = documents.filter(x => x.hotel_id === hotel.id);
    const approvedKyc = required.every(type => ownDocs.some(d => d.document_type === type && d.verification_status === "approved"));
    const checks = [
      { name: "Property profile", ok: !!(hotel.name?.trim() && hotel.address?.trim() && hotel.city?.trim() && hotel.description?.trim()) },
      { name: "Active room category", ok: ownCategories.length > 0 },
      { name: "Active physical room", ok: ownRooms.some(r => !!r.room_category_id && ownCategories.some(c => c.id === r.room_category_id)) },
      { name: "Active rate plan", ok: ownRates.some(r => ownCategories.some(c => c.id === r.room_category_id)) },
      { name: "Property photo", ok: ownPhotos.length > 0 },
      { name: "Required KYC", ok: approvedKyc },
    ];
    const passed = checks.filter(x => x.ok).length;
    return { hotel, checks, passed, total: checks.length, ready: passed === checks.length };
  });
  const ready = rows.filter(x => x.ready).length;
  const needsWork = rows.length - ready;

  return <main className="admin-console">
    <aside className="admin-sidebar">
      <Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>ADMIN CONSOLE</small></span></Link>
      <div className="admin-nav-label">WORKSPACE</div><Link className="admin-nav" href="/admin/control-center">▦ Overview</Link>
      <div className="admin-nav-label">OPERATIONS</div>
      <Link className="admin-nav" href="/admin/hotels">⌂ Hotels & properties</Link>
      <Link className="admin-nav" href="/admin/partner-verification">▣ Partner verification</Link>
      <Link className="admin-nav" href="/admin/kyc">▤ KYC document review</Link>
      <Link className="admin-nav active" href="/admin/property-quality">✓ Property quality review</Link>
      <Link className="admin-nav" href="/admin/bookings">▤ Bookings</Link>
      <Link className="admin-nav" href="/admin/finance">₹ Finance & payouts</Link>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot"/>Live Supabase workspace<small>Super Admin access verified</small></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar"><div className="admin-breadcrumb">FIXMYSTAY <span>/</span> Property quality</div><div className="admin-top-actions"><span className="admin-live"><i/> LIVE DATA</span><form action={signOut}><button className="admin-logout">Sign out</button></form></div></header>
      <div className="admin-page">
        <div className="admin-page-heading"><div><p>LISTING GOVERNANCE</p><h1>Property quality review</h1><span>One operational checklist before a property can go live.</span></div><Link className="admin-primary-link" href="/admin/hotels">Open property directory ↗</Link></div>
        {errors.length > 0 && <div className="admin-alert">Some quality data could not be loaded. Readiness results may be incomplete; do not approve listings until the data issue is resolved.</div>}
        <section className="admin-kpis">
          <article className="admin-kpi kpi-violet"><div><span>Properties checked</span><b>⌂</b></div><strong>{hotels.length}</strong><small>Latest 500 property records</small></article>
          <article className="admin-kpi kpi-green"><div><span>Ready checklist</span><b>✓</b></div><strong>{ready}</strong><small>All six checks passed</small></article>
          <article className="admin-kpi kpi-orange"><div><span>Needs attention</span><b>!</b></div><strong>{needsWork}</strong><small>At least one check is incomplete</small></article>
          <article className="admin-kpi kpi-blue"><div><span>Approved listings</span><b>↗</b></div><strong>{rows.filter(x => x.hotel.status === "approved").length}</strong><small>Current property status</small></article>
        </section>
        <div className="admin-section-heading"><h2>Readiness by property</h2><span>Checklist does not auto-publish or change listing status.</span></div>
        <section className="admin-surface">
          {rows.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Property</th><th>Status</th><th>Readiness</th><th>Quality checks</th><th>Action</th></tr></thead><tbody>
            {rows.map(row => <tr key={row.hotel.id}>
              <td><strong>{row.hotel.name}</strong><small>{row.hotel.city || "City not set"}</small></td>
              <td><span className={"booking-status booking-" + row.hotel.status}>{label(row.hotel.status)}</span></td>
              <td><strong>{row.passed}/{row.total} passed</strong><small>{Math.round(row.passed / row.total * 100)}% complete</small></td>
              <td><div style={{display:"grid",gap:5}}>{row.checks.map(check => <small key={check.name} style={{color:check.ok?"#15803d":"#b45309"}}>{check.ok?"✓":"○"} {check.name}</small>)}</div></td>
              <td><Link className="text-link" href={"/admin/hotels/"+row.hotel.id}>Inspect property ↗</Link></td>
            </tr>)}
          </tbody></table></div> : <p className="admin-empty">No properties found yet.</p>}
        </section>
        <div className="admin-footer-note">A green checklist is an operational readiness signal, not legal verification. Final approval remains a separate Super Admin action with server-side checks.</div>
      </div>
    </section>
  </main>;
}
