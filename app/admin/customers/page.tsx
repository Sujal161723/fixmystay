import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { setCustomerAccountFlag } from "@/app/actions/admin-customers";

type Booking = { customer_user_id: string; guest_name: string; guest_phone: string; booking_code: string; status: string; created_at: string };
type Profile = { id: string; display_name: string | null; phone: string | null };
type Flag = { user_id: string; blocked: boolean; reason: string | null; updated_at: string };

export default async function AdminCustomers({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; error?: string; saved?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const adminId = claims?.claims?.sub;
  if (!adminId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id", adminId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const [{ data: bookings, error: bookingError }, { data: profiles, error: profileError }, { data: flags, error: flagError }] = await Promise.all([
    supabase.from("bookings").select("customer_user_id,guest_name,guest_phone,booking_code,status,created_at").not("customer_user_id", "is", null).order("created_at", { ascending: false }).limit(2000),
    supabase.from("profiles").select("id,display_name,phone").limit(2000),
    supabase.from("customer_account_flags").select("user_id,blocked,reason,updated_at"),
  ]);
  const profileById = new Map(((profiles ?? []) as Profile[]).map(p => [p.id, p]));
  const flagById = new Map(((flags ?? []) as Flag[]).map(f => [f.user_id, f]));
  const customerMap = new Map<string, { id: string; name: string; phone: string; bookings: number; latest: string; latestCode: string }>();
  for (const b of (bookings ?? []) as Booking[]) {
    const id = b.customer_user_id;
    if (!id) continue;
    const p = profileById.get(id);
    const current = customerMap.get(id);
    if (current) current.bookings += 1;
    else customerMap.set(id, { id, name: p?.display_name || b.guest_name || "Customer", phone: p?.phone || b.guest_phone || "—", bookings: 1, latest: b.created_at, latestCode: b.booking_code });
  }
  const query = (params.q ?? "").trim().toLowerCase();
  const status = params.status ?? "all";
  const all = [...customerMap.values()];
  const rows = all.filter(c => (!query || [c.name,c.phone,c.latestCode].some(v => v.toLowerCase().includes(query))) && (status === "all" || (status === "blocked" ? flagById.get(c.id)?.blocked : !flagById.get(c.id)?.blocked)));
  const errors = [bookingError, profileError, flagError].filter(Boolean);
  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">CUSTOMER OPERATIONS</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <Link className="text-link" href="/admin/control-center">← Control center</Link>
      <div className="partner-heading"><div><p className="auth-kicker">SUPER ADMIN · LIVE RECORDS</p><h1>Customer management</h1><p>Customer accounts discovered from booking activity. Account restrictions are audited.</p></div></div>
      {params.error && <p className="auth-error">{params.error}</p>}
      {params.saved && <p className="auth-success">Customer account {params.saved === "block" ? "blocked" : "unblocked"}.</p>}
      {errors.length > 0 && <p className="auth-error">Some customer data could not be loaded: {errors.map(e => e?.message).join(" · ")}</p>}
      <section className="partner-metrics"><article><strong>{all.length}</strong><span>Customers with bookings</span></article><article><strong>{all.filter(c=>flagById.get(c.id)?.blocked).length}</strong><span>Blocked accounts</span></article><article><strong>{all.reduce((sum,c)=>sum+c.bookings,0)}</strong><span>Bookings represented</span></article><article><strong>{rows.length}</strong><span>Matching customers</span></article></section>
      <section className="partner-panel"><div className="panel-heading"><h2>Customer directory</h2><p>Directory is based on customers with booking records; accounts without bookings are not listed.</p></div>
        <form method="get" className="partner-form"><div className="form-two"><label>Search name / mobile / booking<input name="q" defaultValue={params.q ?? ""} placeholder="Customer or booking reference"/></label><label>Account status<select name="status" defaultValue={status}><option value="all">All accounts</option><option value="active">Active</option><option value="blocked">Blocked</option></select></label></div><button type="submit">Apply filters</button><Link className="text-link" href="/admin/customers">Clear filters</Link></form>
        <div className="partner-list">{rows.map(customer => { const flag = flagById.get(customer.id); return <article className="partner-list-row" key={customer.id} style={{alignItems:"flex-start",gap:16,flexWrap:"wrap"}}><div style={{flex:"1 1 260px",display:"grid",gap:5}}><strong>{customer.name}</strong><small>{customer.phone}</small><small>{customer.bookings} booking(s) · Latest {customer.latestCode} · {new Date(customer.latest).toLocaleDateString("en-IN")}</small>{flag?.blocked && <small>Block reason: {flag.reason || "Not provided"}</small>}</div><div className="booking-ops"><span className={"booking-status " + (flag?.blocked ? "booking-cancelled" : "booking-confirmed")}>{flag?.blocked ? "Blocked" : "Active"}</span>{flag?.blocked ? <form action={setCustomerAccountFlag} className="partner-form"><input type="hidden" name="customer_user_id" value={customer.id}/><input type="hidden" name="operation" value="unblock"/><button type="submit">Unblock account</button></form> : <form action={setCustomerAccountFlag} className="partner-form"><input type="hidden" name="customer_user_id" value={customer.id}/><input type="hidden" name="operation" value="block"/><label>Reason for blocking<input name="reason" minLength={5} maxLength={500} required placeholder="Explain the policy or safety reason"/></label><button type="submit">Block account</button></form>}</div></article>; })}
        {!rows.length && <p className="empty-note">No matching customers found in booking records.</p>}</div>
      </section>
      <p className="partner-footnote">Important: this module records an account restriction flag. It does not yet revoke Supabase Auth sessions or prevent sign-in at the authentication layer; that enforcement must be wired into login and booking authorization before this is treated as a hard account suspension.</p>
    </div>
  </main>;
}
