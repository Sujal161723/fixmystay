import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { createHotelByAdmin, updateHotelStatusByAdmin } from "@/app/actions/admin";

type Hotel = { id: string; name: string; city: string; address: string; status: string; created_at: string; };

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ error?: string; created?: string; updated?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: roleRows } = await supabase.from("user_roles").select("role,hotel_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).limit(1);
  if (!roleRows?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { data: hotelsData, error: hotelsError } = await supabase.from("hotels")
    .select("id,name,city,address,status,created_at").order("created_at", { ascending: false });
  const hotels = (hotelsData ?? []) as Hotel[];
  const pending = hotels.filter((h) => ["pending_review", "draft"].includes(h.status)).length;
  const approved = hotels.filter((h) => h.status === "approved").length;
  const suspended = hotels.filter((h) => h.status === "suspended").length;

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><div><span className="partner-chip">SUPER ADMIN</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <div className="partner-heading"><div><p className="auth-kicker">RESTRICTED CONTROL CENTER</p><h1>Admin workspace</h1><p>Manage hotel onboarding and listing status.</p></div><span className="status-pill approved">Super Admin verified</span></div>
      {params.error && <p className="auth-error">{params.error}</p>}
      {params.created && <p className="auth-success">Hotel created as draft. Add rooms and pricing before approving it.</p>}
      {params.updated && <p className="auth-success">Hotel status updated.</p>}
      {hotelsError && <p className="auth-error">Could not load hotels. Refresh and try again.</p>}
      <section className="partner-metrics">
        <article><strong>{hotels.length}</strong><span>Total hotels</span></article>
        <article><strong>{pending}</strong><span>Draft / pending review</span></article>
        <article><strong>{approved}</strong><span>Approved listings</span></article>
        <article><strong>{suspended}</strong><span>Suspended</span></article>
      </section>
      <div className="partner-grid">
        <section className="partner-panel">
          <div className="panel-heading"><p className="auth-kicker">HOTEL ONBOARDING</p><h2>Add a hotel</h2></div>
          <form className="partner-form" action={createHotelByAdmin}>
            <label>Hotel / property name<input name="name" minLength={3} maxLength={120} required placeholder="e.g. Central Residency"/></label>
            <label>Full address<textarea name="address" minLength={8} maxLength={500} required rows={3} placeholder="Building, street, area"/></label>
            <div className="form-two"><label>City<input name="city" required defaultValue="Nagpur"/></label><label>PIN code<input name="pincode" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="440001"/></label></div>
            <label>Description<textarea name="description" rows={3} maxLength={2000} placeholder="Short property description (optional)"/></label>
            <button type="submit">Create hotel as draft</button>
          </form>
          <p className="partner-footnote">New listings remain hidden from customers until rooms, rates and details are ready and you approve them. The current Super Admin is set as temporary owner.</p>
        </section>
        <section className="partner-panel">
          <div className="panel-heading"><p className="auth-kicker">OPERATIONS</p><h2>Next steps</h2></div>
          <div className="partner-list">
            <div className="partner-list-row"><strong>Hotel profiles</strong><span>Created in this workspace</span></div>
            <div className="partner-list-row"><strong>Room inventory & pricing</strong><span>Next admin module</span></div>
            <div className="partner-list-row"><strong>Partner ownership transfer</strong><span>Needs verified partner account</span></div>
            <div className="partner-list-row"><strong>Customer bookings & payments</strong><span>Separate end-to-end validation</span></div>
          </div>
        </section>
      </div>
      <section className="partner-panel" style={{marginTop:16}}>
        <div className="panel-heading"><p className="auth-kicker">PROPERTY DIRECTORY</p><h2>All hotels</h2></div>
        {hotels.length === 0 ? <p className="empty-note">No hotels have been added yet. Use the form above to add your first real property.</p> : <div className="partner-list">
          {hotels.map((hotel) => <div className="partner-list-row" key={hotel.id} style={{alignItems:"flex-start",gap:16,flexWrap:"wrap"}}>
            <div style={{display:"grid",gap:5,flex:"1 1 220px"}}><strong>{hotel.name}</strong><span style={{textAlign:"left"}}>{hotel.address}, {hotel.city}</span><Link className="text-link" href={"/admin/hotels/"+hotel.id}>Manage rooms & pricing →</Link><small style={{color:"#7b857f"}}>Created {new Date(hotel.created_at).toLocaleDateString("en-IN")}</small></div>
            <div style={{display:"grid",gap:8,minWidth:190}}><span className={`status-pill ${hotel.status === "approved" ? "approved" : ""}`}>{hotel.status.replace("_"," ")}</span><form action={updateHotelStatusByAdmin} className="partner-form"><input type="hidden" name="hotel_id" value={hotel.id}/><select name="status" defaultValue={hotel.status}><option value="draft">Draft</option><option value="pending_review">Pending review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="suspended">Suspended</option></select><button type="submit">Update status</button></form></div>
          </div>)}
        </div>}
      </section>
      <p className="partner-footnote">Real production data only. No demo properties or fabricated bookings are inserted.</p>
    </div>
  </main>;
}
