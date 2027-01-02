"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { signOut } from "@/app/actions/auth";

const groups = [
  { title: "WORKSPACE", links: [{ label: "Dashboard", href: "/admin/control-center", icon: "▦" }, { label: "Analytics & reports", href: "/admin/control-center#analytics", icon: "▥" }] },
  { title: "OPERATIONS", links: [
    { label: "Hotels & properties", href: "/admin/hotels", icon: "⌂" },
    { label: "Partner management", href: "/admin/partner-onboarding", icon: "◷" },
    { label: "Partner verification", href: "/admin/partner-verification", icon: "▣" },
    { label: "Bookings", href: "/admin/bookings", icon: "▤" },
    { label: "Rooms & inventory", href: "/admin/property-quality", icon: "▥" },
    { label: "Guests & customers", href: "/admin/customers", icon: "♙" },
    { label: "Rates & occupancy", href: "/admin/property-quality", icon: "◫" },
    { label: "Housekeeping", href: "/admin/property-quality", icon: "✓" },
    { label: "Reviews & feedback", href: "/admin/reviews", icon: "☆" },
  ] },
  { title: "FINANCE & SUPPORT", links: [
    { label: "Payments & reconciliation", href: "/admin/payment-reconciliation", icon: "₹" },
    { label: "Finance & payouts", href: "/admin/finance", icon: "⇄" },
    { label: "GST & invoices", href: "/admin/gst-reconciliation", icon: "▤" },
    { label: "Cancellation & refunds", href: "/admin/cancellations", icon: "↩" },
    { label: "Support desk", href: "/admin/support", icon: "◉" },
    { label: "Notifications", href: "/admin/notifications", icon: "♧" },
  ] },
  { title: "ADMINISTRATION", links: [
    { label: "Staff & permissions", href: "/admin/staff", icon: "♙" },
    { label: "Audit logs", href: "/admin/audit-logs", icon: "≡" },
    { label: "Platform settings", href: "/admin/settings", icon: "⚙" },
  ] },
  { title: "COMPLIANCE", links: [
    { label: "KYC document review", href: "/admin/kyc", icon: "▣" },
    { label: "Partner tax review", href: "/admin/partner-tax", icon: "₹" },
    { label: "Tax compliance", href: "/admin/tax-compliance", icon: "▤" },
    { label: "Tax invoice settings", href: "/admin/tax-invoice-settings", icon: "▤" },
    { label: "Payout bank review", href: "/admin/payout-bank", icon: "▣" },
    { label: "Onboarding timeline", href: "/admin/onboarding-timeline", icon: "◷" },
    { label: "Property quality", href: "/admin/property-quality", icon: "✓" },
    { label: "CMS & content", href: "/admin/cms", icon: "▤" },
    { label: "Razorpay order claims", href: "/admin/razorpay-order-claims", icon: "₹" },
  ] },
];

export function AdminWorkspaceShell({ active, children }: { active: string; children: ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [specMode, setSpecMode] = useState(false);\n  const [piiMasked, setPiiMasked] = useState(true);
  const visibleGroups = useMemo(() => groups.map(group => ({
    ...group,
    links: group.links.filter(item => !filter || item.label.toLowerCase().includes(filter.toLowerCase())),
  })).filter(group => group.links.length), [filter]);

  return <main className={"admin-console admin-console-v2 admin-reference-shell" + (mobileOpen ? " admin-mobile-open" : "") + (specMode ? " admin-spec-mode" : "") + (piiMasked ? " admin-pii-masked" : "")}>
    <button type="button" className="admin-mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />
    <aside className="admin-sidebar">
      <div className="admin-reference-brand-row">
        <Link href="/admin/control-center" className="admin-brand" onClick={() => setMobileOpen(false)}><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>SUPER ADMIN</small></span></Link>
        <button type="button" className="admin-mobile-close" aria-label="Close navigation" onClick={() => setMobileOpen(false)}>×</button>
      </div>
      <label className="admin-sidebar-filter"><span>⌕</span><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="Filter admin modules…" aria-label="Filter admin modules" /></label>
      <nav aria-label="Admin navigation" className="admin-side-nav">
        {visibleGroups.map(group => <section key={group.title}><div className="admin-nav-label">{group.title}</div>{group.links.map(item => {
          const selected = active === item.href || pathname === item.href || (item.href !== "/admin/control-center" && pathname.startsWith(item.href + "/"));
          return <Link key={item.label} className={"admin-nav" + (selected ? " active" : "")} href={item.href} onClick={() => setMobileOpen(false)}><span aria-hidden="true">{item.icon}</span>{item.label}<small className="admin-nav-spec">{item.href}</small></Link>;
        })}</section>)}
        {!visibleGroups.length && <p className="admin-nav-empty">No matching modules.</p>}
      </nav>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot" /> Supabase workspace<small>Restricted Super Admin access</small><strong>COMMISSION ONLY</strong></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar admin-topbar-v2">
        <div className="admin-reference-top-left"><button type="button" className="admin-mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>☰</button><form action="/admin/bookings" method="get" className="admin-global-search"><span>⌕</span><input name="q" aria-label="Search bookings and guests" placeholder="Search bookings, guests or mobile…" /><kbd>Enter</kbd></form></div>
        <div className="admin-top-actions"><Link className="admin-top-icon" href="/admin/notifications" aria-label="Notifications">♧</Link><button type="button" className={"admin-spec-toggle" + (piiMasked ? " active" : "")} aria-pressed={piiMasked} onClick={() => setPiiMasked(value => !value)}>◉ <span>{piiMasked ? "PII Masked" : "PII Visible"}</span></button><button type="button" className={"admin-spec-toggle" + (specMode ? " active" : "")} aria-pressed={specMode} onClick={() => setSpecMode(value => !value)}>⌘ <span>Dev Spec</span></button><span className="admin-date-chip">Today · {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span><div className="admin-user"><span>SA</span><div><strong>Super Admin</strong><small>Platform administrator</small></div></div><form action={signOut}><button className="admin-logout">Sign out</button></form></div>
      </header>
      {specMode && <div className="admin-spec-banner">Developer reference mode is on. Route paths are visible under navigation items.</div>}
      <div className="admin-page admin-page-v2 admin-module-page">{children}</div>
    </section>
  </main>;
}
