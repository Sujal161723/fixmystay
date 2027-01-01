import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";

const groups = [
  { title: "WORKSPACE", links: [{ label: "Dashboard", href: "/admin/control-center", icon: "▦" }] },
  { title: "OPERATIONS", links: [
    { label: "Hotels & properties", href: "/admin/hotels", icon: "⌂" },
    { label: "Partner onboarding", href: "/admin/partner-onboarding", icon: "◷" },
    { label: "Partner verification", href: "/admin/partner-verification", icon: "▣" },
    { label: "Bookings", href: "/admin/bookings", icon: "▤" },
    { label: "Guests & customers", href: "/admin/customers", icon: "♙" },
    { label: "Reviews & feedback", href: "/admin/reviews", icon: "☆" },
  ] },
  { title: "FINANCE & SUPPORT", links: [
    { label: "Payments & reconciliation", href: "/admin/payment-reconciliation", icon: "₹" },
    { label: "Finance & payouts", href: "/admin/finance", icon: "⇄" },
    { label: "GST & invoices", href: "/admin/gst-reconciliation", icon: "▤" },
    { label: "Partner tax review", href: "/admin/partner-tax", icon: "₹" },
    { label: "KYC review", href: "/admin/kyc", icon: "▣" },
    { label: "Payout bank review", href: "/admin/payout-bank", icon: "▣" },
    { label: "Cancellation & refunds", href: "/admin/cancellations", icon: "↩" },
    { label: "Support desk", href: "/admin/support", icon: "◉" },
    { label: "Notifications", href: "/admin/notifications", icon: "♧" },
  ] },
  { title: "ADMINISTRATION", links: [
    { label: "Staff & permissions", href: "/admin/staff", icon: "♙" },
    { label: "Audit logs", href: "/admin/audit-logs", icon: "≡" },
    { label: "Platform settings", href: "/admin/settings", icon: "⚙" },
  ] },
];

export function AdminWorkspaceShell({ active, children }: { active: string; children: ReactNode }) {
  return <main className="admin-console admin-console-v2">
    <aside className="admin-sidebar">
      <Link href="/admin/control-center" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>SUPER ADMIN</small></span></Link>
      <nav aria-label="Admin navigation" className="admin-side-nav">{groups.map(group => <section key={group.title}><div className="admin-nav-label">{group.title}</div>{group.links.map(item => <Link key={item.label} className={"admin-nav" + (active === item.href ? " active" : "")} href={item.href}><span>{item.icon}</span>{item.label}</Link>)}</section>)}</nav>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot" /> Supabase connected<small>Restricted Super Admin workspace</small></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar admin-topbar-v2">
        <form action="/admin/bookings" method="get" className="admin-global-search"><span>⌕</span><input name="q" aria-label="Search bookings and guests" placeholder="Search bookings, guests or mobile…" /><kbd>Enter</kbd></form>
        <div className="admin-top-actions"><Link className="admin-top-icon" href="/admin/notifications" aria-label="Notifications">♧</Link><span className="admin-date-chip">Today · {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span><div className="admin-user"><span>SA</span><div><strong>Super Admin</strong><small>Platform administrator</small></div></div><form action={signOut}><button className="admin-logout">Sign out</button></form></div>
      </header>
      <div className="admin-page admin-page-v2 admin-module-page">{children}</div>
    </section>
  </main>;
}
