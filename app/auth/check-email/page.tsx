import Link from "next/link";

export default async function CheckEmail({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  const partner = type === "partner";
  return <main className="auth-page"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><section className="auth-card"><p className="auth-kicker">EMAIL VERIFICATION</p><h1>Check your inbox.</h1><p>We have requested an email confirmation link. Open it to verify your email and continue.</p><p className="dashboard-note">{partner ? "After verification, you can submit your hotel for review." : "After verification, you can sign in and access your customer account."}</p><Link className="light-button" href={partner ? "/partner/login" : "/login"}>Continue to sign in</Link></section><Link className="back-link" href="/">← Back to FIXMYSTAY</Link></main>;
}
