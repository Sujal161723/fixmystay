import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

export default async function CustomerAccount() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/login");
  const [{ data: profile }, { data: userData }] = await Promise.all([
    supabase.from("profiles").select("display_name,phone").eq("id", userId).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  return <main className="auth-page"><section className="auth-card"><p className="auth-kicker">YOUR FIXMYSTAY ACCOUNT</p><h1>Hello{profile?.display_name ? `, ${profile.display_name.split(" ")[0]}` : ""}.</h1><p>Your account is verified and ready. Booking history will appear here once bookings are enabled.</p><div className="dashboard-stat"><strong>{userData.user?.email}</strong><span>Email</span></div><div className="dashboard-stat"><strong>{profile?.phone ?? "Not added"}</strong><span>Mobile</span></div><p className="dashboard-note">Customer booking, cancellation and Stay Passport features are coming in the next milestone.</p><form action={signOut}><button type="submit">Sign out</button></form><Link className="back-link" href="/">Back to FIXMYSTAY</Link></section></main>;
}
