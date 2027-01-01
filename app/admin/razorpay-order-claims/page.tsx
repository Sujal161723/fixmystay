import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import ClaimActions from "./claim-actions";

type ClaimRow = {
  booking_id: string; booking_code: string; hotel_name: string; guest_name: string;
  booking_status: string; amount_paise: number; currency: string; claim_created_at: string;
  age_seconds: number; hold_expires_at: string | null; latest_action: string | null;
  latest_action_at: string | null; latest_provider_order_id: string | null;
};
const money = (paise: number, currency: string) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: currency || "INR", maximumFractionDigits: 2,
}).format(Number(paise) / 100);
const date = (value: string | null) => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
const age = (seconds: number) => {
  const mins = Math.floor(Number(seconds) / 60);
  const hrs = Math.floor(mins / 60);
  return hrs ? `${hrs}h ${mins % 60}m` : `${mins}m`;
};

export default async function RazorpayOrderClaimRecoveryPage() {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { data, error } = await supabase.rpc("admin_list_stuck_razorpay_order_claims");
  const rows = (data ?? []) as ClaimRow[];
  const expired = rows.filter((row) => row.booking_status !== "hold" ||
    !row.hold_expires_at || new Date(row.hold_expires_at).getTime() <= Date.now()).length;
  const recent = rows.filter((row) => row.latest_action === "manual_review_required").length;

  return <main className="admin-console">
    <aside className="admin-sidebar">
      <Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>ADMIN CONSOLE</small></span></Link>
      <div className="admin-nav-label">WORKSPACE</div>
      <Link className="admin-nav" href="/admin/control-center"><span>▦</span>Overview</Link>
      <div className="admin-nav-label">OPERATIONS</div>
      <Link className="admin-nav" href="/admin/bookings"><span>▤</span>Bookings</Link>
      <Link className="admin-nav" href="/admin/payment-reconciliation"><span>₹</span>Payment reconciliation</Link>
      <Link className="admin-nav active" href="/admin/razorpay-order-claims"><span>⌁</span>Razorpay order claims</Link>
      <Link className="admin-nav" href="/admin/finance"><span>₹</span>Finance & payouts</Link>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot"/>Live Supabase workspace<small>Super Admin access verified</small></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar"><div className="admin-breadcrumb">FIXMYSTAY <span>/</span> Payment control <span>/</span> Order claims</div><div className="admin-top-actions"><span className="admin-live"><i/> LIVE DATA</span><form action={signOut}><button className="admin-logout">Sign out</button></form></div></header>
      <div className="admin-page">
        <div className="admin-page-heading"><div><p>RAZORPAY OPERATIONS</p><h1>Stuck order claims</h1><span>Investigate uncertain order creation before allowing a customer to retry checkout.</span></div><Link className="admin-primary-link" href="/admin/control-center">Control center</Link></div>
        <div className="admin-alert">Safety rule: a claim is never released until a fresh Razorpay receipt lookup returns no matching order. Provider errors, mismatched metadata and multiple matches always leave the claim untouched.</div>
        {error && <div className="admin-alert">Could not load claim queue: {error.message}</div>}
        <section className="admin-kpis">
          <article className="admin-kpi kpi-rose"><div><span>Stuck claims ≥ 5 min</span><b>⌁</b></div><strong>{rows.length}</strong><small>Claims retained beyond recovery window</small></article>
          <article className="admin-kpi kpi-orange"><div><span>Booking hold expired</span><b>◷</b></div><strong>{expired}</strong><small>Needs manual review if provider order exists</small></article>
          <article className="admin-kpi kpi-blue"><div><span>Manual review flags</span><b>!</b></div><strong>{recent}</strong><small>Latest recovery event requires attention</small></article>
          <article className="admin-kpi kpi-green"><div><span>Provider verified</span><b>✓</b></div><strong>On demand</strong><small>No claim is changed by page load</small></article>
        </section>
        <section className="admin-surface">
          <div className="admin-surface-head"><div><p>RECOVERY WORK QUEUE</p><h2>Claims requiring investigation</h2></div><span>{rows.length} open</span></div>
          {rows.length ? rows.map((row) => <article className="claim-row" key={row.booking_id}>
            <div className="claim-main">
              <div className="claim-title"><strong>{row.booking_code}</strong><span className="booking-status booking-refund_required">{row.booking_status.replace(/_/g, " ")}</span></div>
              <p>{row.hotel_name} · Guest: {row.guest_name || "—"}</p>
              <div className="claim-meta"><span>Amount <strong>{money(row.amount_paise, row.currency)}</strong></span><span>Claim age <strong>{age(row.age_seconds)}</strong></span><span>Created <strong>{date(row.claim_created_at)}</strong></span><span>Hold expiry <strong>{date(row.hold_expires_at)}</strong></span></div>
              {row.latest_action && <p className="claim-last-event">Last action: {row.latest_action.replace(/_/g, " ")} · {date(row.latest_action_at)} {row.latest_provider_order_id ? `· ${row.latest_provider_order_id}` : ""}</p>}
            </div>
            <ClaimActions bookingId={row.booking_id}/>
          </article>) : !error ? <p className="admin-empty">No stuck Razorpay order claims. Claims younger than five minutes are intentionally hidden.</p> : null}
        </section>
        <p className="admin-footnote">This recovery tool does not create Razorpay orders, initiate refunds, or trust customer screenshots. It only attaches a provider order after matching booking ID, customer ID, receipt, amount and currency. Releasing a claim requires a second fresh provider lookup and an explicit admin action.</p>
      </div>
    </section>
  </main>;
}
