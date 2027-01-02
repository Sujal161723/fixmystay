import Link from "next/link";
import { Building2 } from "lucide-react";
import { partnerSignup } from "@/app/actions/partner-signup";

export default async function PartnerSignup({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="auth-page"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><section className="auth-card"><div className="auth-icon"><Building2/></div><p className="auth-kicker">HOTEL PARTNER REGISTRATION</p><h1>List your property.</h1><p>Create a partner account first. You can submit your hotel details after verifying your email.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <form action={partnerSignup}><label>Owner / contact name<input name="name" autoComplete="name" minLength={2} required placeholder="Full name"/></label><label>Mobile number<input name="phone" type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} autoComplete="tel-national" required placeholder="10-digit mobile number"/></label><label>Business email<input name="email" type="email" autoComplete="email" required placeholder="you@hotel.com"/></label><label>Password<input name="password" type="password" minLength={8} autoComplete="new-password" required placeholder="At least 8 characters"/></label><button type="submit">Create partner account</button></form><small>Hotel applications are reviewed before listings can go live. Account creation does not guarantee approval.</small><p className="auth-switch">Already a partner? <Link href="/partner/login">Sign in</Link></p></section><Link className="back-link" href="/">← Back to FIXMYSTAY</Link></main>;
}
