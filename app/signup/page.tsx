import Link from "next/link";
import { UserRound } from "lucide-react";
import { customerSignup } from "@/app/actions/auth";

export default async function CustomerSignup({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="auth-page"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><section className="auth-card"><div className="auth-icon"><UserRound/></div><p className="auth-kicker">YOUR FIXMYSTAY ACCOUNT</p><h1>Create account.</h1><p>Save your bookings and keep your stay details together.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <form action={customerSignup}><label>Full name<input name="name" autoComplete="name" minLength={2} required placeholder="Your full name"/></label><label>Mobile number<input name="phone" type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} autoComplete="tel-national" required placeholder="10-digit mobile number"/></label><label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com"/></label><label>Password<input name="password" type="password" minLength={8} autoComplete="new-password" required placeholder="At least 8 characters"/></label><button type="submit">Create customer account</button></form><small>We will send an email confirmation link to verify your address.</small><p className="auth-switch">Already registered? <Link href="/login">Sign in</Link></p></section><Link className="back-link" href="/">← Back to FIXMYSTAY</Link></main>;
}
