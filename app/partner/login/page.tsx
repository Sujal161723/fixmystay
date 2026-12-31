import Link from "next/link";
import { Building2, LockKeyhole } from "lucide-react";
import { partnerLogin } from "@/app/actions/auth";

export default async function PartnerLogin({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="auth-page"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><section className="auth-card"><div className="auth-icon"><Building2/></div><p className="auth-kicker">PARTNER WORKSPACE</p><h1>Welcome back.</h1><p>Sign in to manage your property, rooms and bookings.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <form action={partnerLogin}><label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@hotel.com" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required/></label><button type="submit">Sign in to partner portal</button></form><small><LockKeyhole size={13}/> Secure partner access · Approved partner accounts only</small><p className="auth-switch">New hotel partner? <Link href="/partner/signup">Create partner account</Link></p></section><Link className="back-link" href="/">← Back to FIXMYSTAY</Link></main>;
}