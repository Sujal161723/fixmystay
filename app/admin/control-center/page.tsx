import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

type HotelRow = { id: string; name: string; city: string; status: string };
type BookingRow = { id: string; booking_code: string; total_amount_paise: number; status: string; hotel_id: string; created_at: string };

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

export default async function SuperadminControlCenter() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (error || !userId) redirect("/admin/login");
  const { data: roles } = await supabase.from("user_roles").select("role,hotel_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).limit(1);
  if (!roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const start = new Date(); start.setHours(0,0,0,0);
  const [hotelsResult, bookingsResult, kycResult, payoutsResult, ticketsResult] = await Promise.all([
    supabase.from("hotels").select("id,name,city,status").order("created_at", { ascending: false }),
    supabase.from("bookings").select("id,booking_code,total_amount_paise,status,hotel_id,created_at").gte("created_at", start.toISOString()).order("created_at", { ascending: false }).limit(1000),
    supabase.from("hotel_kyc_documents").select("id", { count: "exact", head: true }).eq("verification_status", "pending"),
    supabase.from("hotel_payouts").select("id,net_payable_paise,commission_paise,status").in("status", ["draft","approved","processing","on_hold"]).limit(500),
    supabase.from("support_tickets").select("id,ticket_code,subject,priority,status,created_at").in("status", ["open","in_progress","waiting_customer"]).order("created_at", { ascending: false }).limit(8)
  ]);
  const sourceErrors = [hotelsResult.error, bookingsResult.error, kycResult.error, payoutsResult.error, ticketsResult.error].filter(Boolean);
  const hotelsData = hotelsResult.data;
  const bookingsData = bookingsResult.data;
  const pendingKyc = kycResult.count;
  const payoutsData = payoutsResult.data;
  const ticketsData = ticketsResult.data;

  const hotels = (hotelsData ?? []) as HotelRow[];
  const bookings = (bookingsData ?? []) as BookingRow[];
  const payouts = payoutsData ?? [];
  const tickets = ticketsData ?? [];
  const activeHotels = hotels.filter(h => h.status === "approved").length;
  const todayGMV = bookings.filter(b => ["confirmed","checked_in","checked_out"].includes(b.status)).reduce((sum,b)=>sum+Number(b.total_amount_paise),0);
  const pendingPayout = payouts.reduce((sum,p)=>sum+Number(p.net_payable_paise),0);
  const openBatchCommission = payouts.reduce((sum,p)=>sum+Number(p.commission_paise),0);
  const cityMap = new Map<string,{count:number;gmv:number}>();
  for (const booking of bookings) {
    const city = hotels.find(h=>h.id===booking.hotel_id)?.city ?? "Other";
    const current = cityMap.get(city) ?? {count:0,gmv:0};
    current.count += 1;
    if (["confirmed","checked_in","checked_out"].includes(booking.status)) current.gmv += Number(booking.total_amount_paise);
    cityMap.set(city,current);
  }
  const cityRows = [...cityMap.entries()].sort((a,b)=>b[1].gmv-a[1].gmv).slice(0,8);
  const maxCityGmv = Math.max(1,...cityRows.map(x=>x[1].gmv));

  const cards = [
    ["Today's bookings", String(bookings.length), "Bookings created today"],
    ["Today's GMV", money(todayGMV), "Confirmed and completed-value basis"],
    ["Commission in open batches", money(openBatchCommission), "Commission recorded in unsettled payout batches"],
    ["Active hotels", String(activeHotels), "Approved properties"],
    ["Pending KYC", String(pendingKyc ?? 0), "Documents awaiting review"],
    ["Pending payouts", money(pendingPayout), "Unsettled ledger balance"]
  ];

  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><div><span className="partner-chip">SUPER ADMIN CONTROL</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <div className="partner-heading"><div><p className="auth-kicker">MAHARASHTRA MARKETPLACE OPERATIONS</p><h1>Executive control center</h1><p>One operational view for hotels, bookings, finance, support and platform content.</p></div><span className="status-pill approved">Super Admin verified</span></div>
      <nav className="partner-list" aria-label="Admin modules">
        <div className="partner-list-row"><Link href="/admin/dashboard">Legacy operations dashboard</Link><Link href="/admin/hotels">Hotel directory</Link><Link href="/admin/kyc">KYC review</Link><Link href="/admin/staff">Staff & RBAC</Link><Link href="/admin/finance">Finance</Link><Link href="/admin/bookings">Booking operations</Link><Link href="/admin/support">Support queue</Link><a href="#cities">City performance</a>
        </div>
      </nav>
      {sourceErrors.length > 0 && <section className="partner-panel" role="alert" style={{marginBottom:16,borderColor:"#b45309"}}><div className="panel-heading"><h2>Live data connection needs attention</h2><p>One or more dashboard queries failed. Values below may be incomplete; check that the Super Admin control-plane migrations are applied and that your account has the required role. No sample data is substituted.</p><small>{sourceErrors.map(e=>e?.message).join(" · ")}</small></div></section>}
      <section className="partner-metrics">{cards.map(([label,value,sub])=><article key={label}><strong>{value}</strong><span>{label}</span><small>{sub}</small></article>)}</section>
      <div className="partner-grid">
        <section className="partner-panel" id="cities"><div className="panel-heading"><p className="auth-kicker">TODAY · CITY BREAKDOWN</p><h2>Revenue and booking activity</h2></div>
          {cityRows.length ? <div className="partner-list">{cityRows.map(([city,v])=><div className="partner-list-row" key={city}><div style={{flex:1}}><strong>{city}</strong><small>{v.count} bookings · confirmed/stay GMV {money(v.gmv)}</small><div style={{height:7,background:"#e9eee9",borderRadius:99,marginTop:8,overflow:"hidden"}}><div style={{height:"100%",width:`${Math.round(v.gmv/maxCityGmv*100)}%`,background:"#1d6a4b",borderRadius:99}}/></div></div></div>)}</div> : <p className="empty-note">No bookings recorded today.</p>}
        </section>
        <section className="partner-panel" id="support"><div className="panel-heading"><p className="auth-kicker">CUSTOMER EXPERIENCE</p><h2>Open support tickets</h2></div>
          {tickets.length ? <div className="partner-list">{tickets.map(t=><div className="partner-list-row" key={t.id}><div><strong>{t.ticket_code}</strong><small>{t.subject}</small></div><span className={"booking-status booking-"+t.priority}>{t.priority} · {t.status.replace(/_/g," ")}</span></div>)}</div> : <p className="empty-note">No open support tickets.</p>}
        </section>
      </div>
      <section className="partner-panel" id="finance" style={{marginTop:16}}><div className="panel-heading"><p className="auth-kicker">FINANCE CONTROL</p><h2>Settlement queue</h2><p>Payable totals come from the immutable booking-level payout ledger. Do not mark a payout paid without recording a UTR.</p></div>
        {payouts.length ? <div className="partner-list">{payouts.map(p=><div className="partner-list-row" key={p.id}><strong>{p.id.slice(0,8).toUpperCase()}</strong><span className="booking-status booking-hold">{p.status}</span><strong>{money(Number(p.net_payable_paise))}</strong></div>)}</div> : <p className="empty-note">No pending payout batches.</p>}
      </section>
      <section className="partner-panel" style={{marginTop:16}}><div className="panel-heading"><p className="auth-kicker">PROPERTY OPERATIONS</p><h2>Hotel portfolio</h2><p>Current property statuses and quick access to existing hotel management.</p></div>
        <div className="partner-list">{hotels.slice(0,12).map(h=><div className="partner-list-row" key={h.id}><div><strong>{h.name}</strong><small>{h.city}</small></div><span className={"status-pill "+(h.status==="approved"?"approved":"")}>{h.status.replace(/_/g," ")}</span><Link className="text-link" href={"/admin/hotels/"+h.id}>Open property →</Link></div>)}</div>
      </section>
      <p className="partner-footnote">Live Supabase records only. KPI values are not estimates: commission revenue remains settlement-ledger based and is not inferred from gross booking value.</p>
    </div>
  </main>;
}
