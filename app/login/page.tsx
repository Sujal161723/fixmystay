import Link from "next/link";
import { LogIn } from "lucide-react";
import { customerLogin } from "@/app/actions/auth";

export default async function CustomerLogin({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  return <main className="auth-page"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><section className="auth-card"><div className="auth-icon"><LogIn/></div><p className="auth-kicker">WELCOME BACK</p><h1>Sign in.</h1><p>Access your FIXMYSTAY account and bookings.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <form action={customerLogin}><input type="hidden" name="next" value={next?.startsWith("/") && !next.startsWith("//") ? next : "/account"}/><label>Email address<input name="email" type="email" autoComplete="email" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" required/></label><button type="submit">Sign in</button></form><p className="auth-switch">New to FIXMYSTAY? <Link href="/signup">Create an account</Link></p></section><Link className="back-link" href="/">← Back to FIXMYSTAY</Link></main>;
}
