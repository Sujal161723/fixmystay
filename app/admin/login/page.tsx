import Link from "next/link";
import { ShieldCheck, LockKeyhole } from "lucide-react";
import { adminLogin } from "@/app/actions/auth";

export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="auth-page admin-auth"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><section className="auth-card"><div className="auth-icon"><ShieldCheck/></div><p className="auth-kicker">RESTRICTED ADMIN ACCESS</p><h1>Admin sign in.</h1><p>Authorized FIXMYSTAY team members only.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <form action={adminLogin}><label>Admin email<input name="email" type="email" autoComplete="username" placeholder="admin@fixmystay.in" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" placeholder="Enter password" required/></label><button type="submit">Access admin portal</button></form><small><LockKeyhole size={13}/> Restricted access · Database role verification</small></section><Link className="back-link" href="/">← Back to FIXMYSTAY</Link></main>;
}