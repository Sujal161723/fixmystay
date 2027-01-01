import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

type Hotel = { id: string; name: string; city: string; status: string };
type Doc = { id: string; hotel_id: string; document_type: string; verification_status: string; created_at: string };

const required = ["business_registration", "owner_identity", "address_proof"];
const label = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

export default async function PartnerVerificationDashboard() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const [hotelResult, docResult] = await Promise.all([
    supabase.from("hotels").select("id,name,city,status").order("created_at", { ascending: false }).limit(1000),
    supabase.from("hotel_kyc_documents").select("id,hotel_id,document_type,verification_status,created_at").order("created_at", { ascending: false }).limit(5000)
  ]);
  const hotels = (hotelResult.data ?? []) as Hotel[];
  const docs = (docResult.data ?? []) as Doc[];
  const byHotel = new Map<string, Doc[]>();
  for (const doc of docs) byHotel.set(doc.hotel_id, [...(byHotel.get(doc.hotel_id) ?? []), doc]);
  const summaries = hotels.map(hotel => {
    const own = byHotel.get(hotel.id) ?? [];
    const approved = required.filter(type => own.some(d => d.document_type === type && d.verification_status === "approved")).length;
    const missing = required.filter(type => !own.some(d => d.document_type === type));
    const pending = own.filter(d => d.verification_status === "pending").length;
    const rejected = own.filter(d => d.verification_status === "rejected").length;
    const held = own.filter(d => d.verification_status === "on_hold").length;
    return { hotel, own, approved, missing, pending, rejected, held, score: Math.round(approved / required.length * 100) };
  });
  const pending = docs.filter(d => d.verification_status === "pending").length;
  const complete = summaries.filter(s => s.approved === required.length).length;
  const incomplete = summaries.filter(s => s.missing.length > 0 || s.rejected > 0 || s.held > 0).length;
  const queryError = hotelResult.error || docResult.error;

  return <main className="admin-console">
    <aside className="admin-sidebar">
      <Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>ADMIN CONSOLE</small></span></Link>
      <div className="admin-nav-label">WORKSPACE</div><Link className="admin-nav" href="/admin/control-center"><span>▦</span>Overview</Link>
      <div className="admin-nav-label">OPERATIONS</div>
      <Link className="admin-nav" href="/admin/hotels"><span>⌂</span>Hotels & properties</Link>
      <Link className="admin-nav active" href="/admin/partner-verification"><span>▣</span>Partner verification</Link>
      <Link className="admin-nav" href="/admin/kyc"><span>▤</span>KYC document review</Link>
      <Link className="admin-nav" href="/admin/bookings"><span>▤</span>Bookings</Link>
      <Link className="admin-nav" href="/admin/finance"><span>₹</span>Finance & payouts</Link>
      <Link className="admin-nav" href="/admin/support"><span>◉</span>Support desk</Link>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot"/>Live Supabase workspace<small>Super Admin access verified</small></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar"><div className="admin-breadcrumb">FIXMYSTAY <span>/</span> Partner verification</div><div className="admin-top-actions"><span className="admin-live"><i/> LIVE DATA</span><form action={signOut}><button className="admin-logout">Sign out</button></form></div></header>
      <div className="admin-page">
        <div className="admin-page-heading"><div><p>PARTNER COMPLIANCE</p><h1>Partner verification</h1><span>Property-wise KYC completeness and review workload.</span></div><Link className="admin-primary-link" href="/admin/kyc">Open document review ↗</Link></div>
        {queryError && <div className="admin-alert">Some verification data could not be loaded: {queryError.message}</div>}
        <section className="admin-kpis">
          <article className="admin-kpi kpi-violet"><div><span>Registered properties</span><b>⌂</b></div><strong>{hotels.length}</strong><small>Properties in the platform</small></article>
          <article className="admin-kpi kpi-orange"><div><span>Pending documents</span><b>▣</b></div><strong>{pending}</strong><small>Awaiting Super Admin review</small></article>
          <article className="admin-kpi kpi-green"><div><span>Required KYC complete</span><b>✓</b></div><strong>{complete}</strong><small>All 3 required document types approved</small></article>
          <article className="admin-kpi kpi-blue"><div><span>Needs partner action</span><b>!</b></div><strong>{incomplete}</strong><small>Missing, rejected or on-hold documents</small></article>
        </section>
        <div className="admin-section-heading"><h2>Property compliance</h2><span>Score = approved required document types / 3</span></div>
        <section className="admin-surface">
          {summaries.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Property</th><th>Property status</th><th>KYC score</th><th>Missing documents</th><th>Review queue</th><th>Action</th></tr></thead><tbody>
            {summaries.map(s => <tr key={s.hotel.id}>
              <td><strong>{s.hotel.name}</strong><small>{s.hotel.city || "City not set"}</small></td>
              <td><span className={"booking-status booking-" + s.hotel.status}>{label(s.hotel.status)}</span></td>
              <td><strong>{s.score}%</strong><small>{s.approved}/3 approved</small><div style={{height:6,background:"#e8edf3",borderRadius:8,marginTop:7,overflow:"hidden"}}><div style={{height:"100%",width:s.score+"%",background:s.score===100?"#16a34a":"#d97706",borderRadius:8}}/></div></td>
              <td>{s.missing.length ? s.missing.map(label).join(", ") : "None"}</td>
              <td><strong>{s.pending} pending</strong><small>{s.rejected} rejected · {s.held} on hold</small></td>
              <td><div style={{display:"grid",gap:6}}><Link className="text-link" href={"/admin/kyc?hotel_id="+s.hotel.id}>Review documents ↗</Link><Link className="text-link" href={"/admin/hotels/"+s.hotel.id}>Manage property ↗</Link></div></td>
            </tr>)}
          </tbody></table></div> : <p className="admin-empty">No properties found yet.</p>}
        </section>
        <div className="admin-footer-note">Compliance score is an operational checklist, not a legal certification. Only the three required document types count toward the score; additional document types remain visible in document review.</div>
      </div>
    </section>
  </main>;
}
