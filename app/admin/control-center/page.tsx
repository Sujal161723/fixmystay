import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

type HotelRow={id:string;name:string;city:string;status:string};
type BookingRow={id:string;booking_code:string;total_amount_paise:number;status:string;hotel_id:string;created_at:string};
const money=(paise:number)=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(paise/100);
const when=(value:string)=>new Date(value).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});

export default async function SuperadminControlCenter(){
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 const userId=claims?.claims?.sub;
 if(authError||!userId) redirect("/admin/login");
 const {data:roles}=await supabase.from("user_roles").select("role,hotel_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).limit(1);
 if(!roles?.length) redirect("/admin/login?error=Super%20Admin%20access%20required");
 const start=new Date();start.setHours(0,0,0,0);
 const [hotelR,bookingR,todayR,kycR,payoutR,ticketR]=await Promise.all([
  supabase.from("hotels").select("id,name,city,status").order("created_at",{ascending:false}),
  supabase.from("bookings").select("id,booking_code,total_amount_paise,status,hotel_id,created_at").order("created_at",{ascending:false}).limit(12),
  supabase.from("bookings").select("id,total_amount_paise,status,created_at").gte("created_at",start.toISOString()).limit(1000),
  supabase.from("hotel_kyc_documents").select("id",{count:"exact",head:true}).eq("verification_status","pending"),
  supabase.from("hotel_payouts").select("id,net_payable_paise,commission_paise,status").in("status",["draft","approved","processing","on_hold"]).limit(500),
  supabase.from("support_tickets").select("id,ticket_code,subject,priority,status,created_at").in("status",["open","in_progress","waiting_customer"]).order("created_at",{ascending:false}).limit(6)
 ]);
 const hotels=(hotelR.data??[]) as HotelRow[],bookings=(bookingR.data??[]) as BookingRow[],payouts=payoutR.data??[],tickets=ticketR.data??[];
 const today=todayR.data??[];
 const confirmed=today.filter(b=>["confirmed","checked_in","checked_out"].includes(b.status));
 const gmv=confirmed.reduce((s,b)=>s+Number(b.total_amount_paise),0);
 const pendingHotels=hotels.filter(h=>["draft","pending_review"].includes(h.status)).length;
 const activeHotels=hotels.filter(h=>h.status==="approved").length;
 const pendingPayout=payouts.reduce((s,p)=>s+Number(p.net_payable_paise),0);
 const commission=payouts.reduce((s,p)=>s+Number(p.commission_paise),0);
 const errors=[hotelR.error,bookingR.error,todayR.error,kycR.error,payoutR.error,ticketR.error].filter(Boolean);
 const hotelName=(id:string)=>hotels.find(h=>h.id===id)?.name??"Property";
 const modules=[
  {name:"Hotels & properties",desc:"Listings, profile, inventory and pricing",href:"/admin/hotels",icon:"⌂",count:String(hotels.length),tone:"violet"},
  {name:"Partner verification",desc:"Property-wise KYC completeness and review workload",href:"/admin/partner-verification",icon:"▣",count:String(kycR.count??0)+" pending docs",tone:"amber"},
  {name:"Partner onboarding",desc:"Applications, KYC readiness, inventory setup and approval pipeline",href:"/admin/partner-onboarding",icon:"◷",count:"Onboarding pipeline",tone:"blue"},
  {name:"Partner GST & tax",desc:"Review partner PAN, GSTIN and billing identity",href:"/admin/partner-tax",icon:"₹",count:"Tax compliance",tone:"green"},
  {name:"GST document compliance",desc:"Partner tax profile completeness and follow-up queue",href:"/admin/tax-compliance",icon:"✓",count:"Compliance queue",tone:"green"},
  {name:"Commission GST invoices",desc:"Configure supplier GST details and commission tax invoice settings",href:"/admin/tax-invoice-settings",icon:"₹",count:"Invoice engine",tone:"green"},
  {name:"Property quality review",desc:"Profile, inventory, pricing, photos and KYC readiness",href:"/admin/property-quality",icon:"✓",count:"6-point checklist",tone:"green"},
  {name:"Onboarding timeline",desc:"Application, KYC, review and partner correction history",href:"/admin/onboarding-timeline",icon:"◷",count:"Partner lifecycle",tone:"blue"},
  {name:"Audit log",desc:"Read-only history of recorded admin actions",href:"/admin/audit-logs",icon:"≡",count:"Security history",tone:"slate"},
  {name:"Booking operations",desc:"Bookings, rooms and customer stays",href:"/admin/bookings",icon:"▤",count:String(bookings.length)+" recent",tone:"blue"},
  {name:"Payment reconciliation",desc:"Late captures, closed-booking orders and payment exceptions",href:"/admin/payment-reconciliation",icon:"₹",count:"Exception queue",tone:"rose"},
  {name:"Razorpay order claims",desc:"Verify uncertain order creation and safely release stale claims",href:"/admin/razorpay-order-claims",icon:"⌁",count:"Claim recovery",tone:"rose"},
  {name:"Finance & payouts",desc:"Ledger, settlements and reconciliation",href:"/admin/finance",icon:"₹",count:money(pendingPayout),tone:"green"},
  {name:"GST reconciliation",desc:"Monthly commission invoices, credit notes and missing document checks",href:"/admin/gst-reconciliation",icon:"₹",count:"Tax reporting",tone:"green"},
  {name:"Cancellation & refunds",desc:"Customer cancellation decisions and refund operations",href:"/admin/cancellations",icon:"↩",count:"Refund control",tone:"rose"},
  {name:"Support desk",desc:"Customer and partner support tickets",href:"/admin/support",icon:"◉",count:String(tickets.length)+" open",tone:"rose"},
  {name:"Reviews moderation",desc:"Approve, hide and reject customer reviews",href:"/admin/reviews",icon:"★",count:"Moderation",tone:"amber"},
  {name:"Content management",desc:"Homepage banners, offers and city highlights",href:"/admin/cms",icon:"▧",count:"CMS",tone:"violet"},
  {name:"Notification center",desc:"Targeted in-app announcements and campaign history",href:"/admin/notifications",icon:"✉",count:"Messaging",tone:"blue"},
  {name:"Platform settings",desc:"Commercial terms and featured property slots",href:"/admin/settings",icon:"⚙",count:"Configure",tone:"slate"},
  {name:"Customer management",desc:"Customer directory, booking activity and account controls",href:"/admin/customers",icon:"♙",count:"Accounts",tone:"blue"},
  {name:"Staff & permissions",desc:"Admin users, roles and access control",href:"/admin/staff",icon:"♙",count:"RBAC",tone:"slate"}
 ];
 return <main className="admin-console">
  <aside className="admin-sidebar">
   <Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>ADMIN CONSOLE</small></span></Link>
   <div className="admin-nav-label">WORKSPACE</div>
   <Link className="admin-nav active" href="/admin/control-center"><span>▦</span>Overview</Link>
   <div className="admin-nav-label">OPERATIONS</div>
   <Link className="admin-nav" href="/admin/hotels"><span>⌂</span>Hotels & properties</Link>
   <Link className="admin-nav" href="/admin/partner-verification"><span>▣</span>Partner verification{(kycR.count??0)>0&&<i>{kycR.count}</i>}</Link>
   <Link className="admin-nav" href="/admin/property-quality"><span>✓</span>Property quality review</Link>
   <Link className="admin-nav" href="/admin/onboarding-timeline"><span>◷</span>Onboarding timeline</Link>
   <Link className="admin-nav" href="/admin/audit-logs"><span>≡</span>Audit log</Link>
   <Link className="admin-nav" href="/admin/bookings"><span>▤</span>Bookings</Link>
   <Link className="admin-nav" href="/admin/payment-reconciliation"><span>₹</span>Payment reconciliation</Link>
   <Link className="admin-nav" href="/admin/razorpay-order-claims"><span>⌁</span>Razorpay order claims</Link>
   <Link className="admin-nav" href="/admin/finance"><span>₹</span>Finance & payouts</Link>
   <Link className="admin-nav" href="/admin/cancellations"><span>↩</span>Cancellation & refunds</Link>
   <Link className="admin-nav" href="/admin/support"><span>◉</span>Support desk</Link>
   <Link className="admin-nav" href="/admin/reviews"><span>★</span>Reviews moderation</Link>
   <Link className="admin-nav" href="/admin/cms"><span>▧</span>Content management</Link>
   <Link className="admin-nav" href="/admin/notifications"><span>✉</span>Notification center</Link>
   <div className="admin-nav-label">ACCESS CONTROL</div>
   <Link className="admin-nav" href="/admin/staff"><span>♙</span>Staff & permissions</Link>
   <Link className="admin-nav" href="/admin/settings"><span>⚙</span>Platform settings</Link>
   <Link className="admin-nav" href="/admin/customers"><span>♙</span>Customer management</Link>
   <div className="admin-sidebar-bottom"><span className="admin-online-dot"/>Live Supabase workspace<small>Super Admin access verified</small></div>
  </aside>
  <section className="admin-main">
   <header className="admin-topbar"><div className="admin-breadcrumb">FIXMYSTAY <span>/</span> Overview</div><div className="admin-top-actions"><span className="admin-live"><i/> LIVE DATA</span><div className="admin-user"><span>SA</span><div><strong>Super Admin</strong><small>Platform administrator</small></div></div><form action={signOut}><button className="admin-logout">Sign out</button></form></div></header>
   <div className="admin-page">
    <div className="admin-page-heading"><div><p>PLATFORM OVERVIEW</p><h1>Good day, Admin</h1><span>Your FIXMYSTAY operations at a glance.</span></div><Link className="admin-primary-link" href="/admin/hotels">+ Manage properties</Link></div>
    {errors.length>0&&<div className="admin-alert">Some live data could not be loaded. Dashboard figures may be incomplete. {errors.map(e=>e?.message).join(" · ")}</div>}
    <div className="admin-section-heading"><h2>Today at a glance</h2><span>{new Date().toLocaleDateString("en-IN",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</span></div>
    <section className="admin-kpis">
     <article className="admin-kpi kpi-violet"><div><span>Bookings today</span><b>▤</b></div><strong>{today.length}</strong><small>All booking statuses</small></article>
     <article className="admin-kpi kpi-green"><div><span>Today&apos;s confirmed GMV</span><b>₹</b></div><strong>{money(gmv)}</strong><small>Confirmed and stay bookings only</small></article>
     <article className="admin-kpi kpi-blue"><div><span>Approved properties</span><b>⌂</b></div><strong>{activeHotels}</strong><small>{pendingHotels} draft / pending review</small></article>
     <article className="admin-kpi kpi-orange"><div><span>Pending KYC</span><b>▣</b></div><strong>{kycR.count??0}</strong><small>Documents awaiting review</small></article>
    </section>
    <div className="admin-section-heading"><h2>Operations modules</h2><span>Only FIXMY STAY workflows</span></div>
    <section className="admin-module-grid">{modules.map(m=><Link href={m.href} className="admin-module-card" key={m.name}><span className={"admin-module-icon "+m.tone}>{m.icon}</span><div><strong>{m.name}</strong><small>{m.desc}</small><b>{m.count}</b></div><span className="admin-module-arrow">↗</span></Link>)}</section>
    <section className="admin-lower-grid">
     <div className="admin-surface"><div className="admin-surface-head"><div><p>BOOKING ACTIVITY</p><h2>Recent bookings</h2></div><Link href="/admin/bookings">View all ↗</Link></div>
      {bookings.length?bookings.slice(0,7).map(b=><Link className="admin-booking-row" href={"/admin/bookings/"+b.id} key={b.id}><div className="admin-booking-avatar">▤</div><div className="admin-booking-info"><strong>{b.booking_code}</strong><small>{hotelName(b.hotel_id)} · {when(b.created_at)}</small></div><span className={"booking-status booking-"+b.status}>{b.status.replace(/_/g," ")}</span><b>{money(Number(b.total_amount_paise))}</b></Link>):<p className="admin-empty">No bookings recorded yet.</p>}
     </div>
     <div className="admin-surface"><div className="admin-surface-head"><div><p>SUPPORT & SETTLEMENTS</p><h2>Needs attention</h2></div><Link href="/admin/support">Support desk ↗</Link></div>
      <div className="admin-attention-row"><span className="admin-attention-icon amber">▣</span><div><strong>KYC reviews</strong><small>Partner documents waiting for review</small></div><b>{kycR.count??0}</b></div>
      <div className="admin-attention-row"><span className="admin-attention-icon rose">◉</span><div><strong>Open support tickets</strong><small>Tickets requiring team action</small></div><b>{tickets.length}</b></div>
      <div className="admin-attention-row"><span className="admin-attention-icon green">₹</span><div><strong>Unsettled payouts</strong><small>Net payable in open batches</small></div><b>{money(pendingPayout)}</b></div>
      <div className="admin-attention-row"><span className="admin-attention-icon blue">%</span><div><strong>Commission in open batches</strong><small>Recorded in payout ledger</small></div><b>{money(commission)}</b></div>
      <div className="admin-quick-links"><Link href="/admin/kyc">Review KYC</Link><Link href="/admin/finance">Open finance</Link></div>
     </div>
    </section>
    <div className="admin-footer-note">Live Supabase records only. No demo metrics, fabricated charts or sample transactions.</div>
   </div>
  </section>
 </main>;
}
