import Link from "next/link";
import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";

const groups = [
  { title: "PROPERTY", links: [
    { label: "Dashboard", href: "/partner/dashboard", icon: "▦" },
    { label: "Property profile", href: "/partner/dashboard#profile", icon: "⌂" },
    { label: "KYC & documents", href: "/partner/kyc", icon: "▣" },
    { label: "Tax profile", href: "/partner/tax-profile", icon: "₹" },
  ] },
  { title: "ROOM OPERATIONS", links: [
    { label: "Bookings", href: "/partner/bookings", icon: "▤" },
    { label: "Room calendar", href: "/partner/calendar", icon: "▦" },
    { label: "Cancellations", href: "/partner/cancellations", icon: "↩" },
  ] },
  { title: "BUSINESS", links: [
    { label: "Reports", href: "/partner/reports", icon: "▥" },
    { label: "Payouts", href: "/partner/payouts", icon: "⇄" },
    { label: "Bank details", href: "/partner/payout-settings", icon: "▣" },
    { label: "Invoices & credit notes", href: "/partner/invoices", icon: "▤" },
  ] },
  { title: "COMMUNICATION", links: [
    { label: "Notifications", href: "/partner/notifications", icon: "♧" },
    { label: "Notification settings", href: "/partner/notifications/settings", icon: "⚙" },
  ] },
];

export function PartnerWorkspaceShell({ active, hotelName, hotelStatus, hasHotel = true, children }: { active: string; hotelName: string; hotelStatus?: string; hasHotel?: boolean; children: ReactNode }) {
  return <main className="admin-console admin-console-v2 partner-console">
    <aside className="admin-sidebar">
      <Link href="/partner/dashboard" className="admin-brand"><span className="admin-brand-mark">F</span><span>FIXMY<strong>STAY</strong><small>PARTNER WORKSPACE</small></span></Link>
      <div className="partner-sidebar-property"><strong>{hotelName}</strong><small>{hotelStatus ?? "Property workspace"}</small></div>
      <nav aria-label="Partner navigation" className="admin-side-nav">{(hasHotel ? groups : groups.slice(0, 1)).map(group => <section key={group.title}><div className="admin-nav-label">{group.title}</div>{group.links.map(item => <Link key={item.href} className={"admin-nav" + (active === item.href ? " active" : "")} href={item.href}><span>{item.icon}</span>{item.label}</Link>)}</section>)}</nav>
      <div className="admin-sidebar-bottom"><span className="admin-online-dot" /> Property-scoped access<small>Only your assigned property data</small></div>
    </aside>
    <section className="admin-main">
      <header className="admin-topbar admin-topbar-v2">
        <div className="partner-topbar-title"><strong>{hotelName}</strong><small>Property management workspace</small></div>
        <div className="admin-top-actions">{hasHotel && <Link className="admin-top-icon" href="/partner/notifications" aria-label="Notifications">♧</Link>}<span className="admin-date-chip">Today · {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span><div className="admin-user"><span>HP</span><div><strong>Hotel partner</strong><small>Property team</small></div></div><form action={signOut}><button className="admin-logout">Sign out</button></form></div>
      </header>
      <div className="admin-page admin-page-v2 admin-module-page">{children}</div>
    </section>
  </main>;
}
