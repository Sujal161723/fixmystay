import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

export default async function PartnerDashboard() {
  const supabase = await createClient();
  const { data: claimsData, error } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (error || !userId) redirect("/partner/login");

  const { data: roles } = await supabase.from("user_roles").select("role, hotel_id").eq("user_id", userId);
  const role = roles?.find((item) => ["hotel_owner", "hotel_staff"].includes(item.role));
  if (!role) redirect("/partner/login?error=Partner%20access%20required");

  return <main className="auth-page"><section className="auth-card">
    <p className="auth-kicker">FIXMYSTAY PARTNER WORKSPACE</p><h1>Partner dashboard</h1>
    <p>You are signed in with an authorized partner account.</p>
    <div className="dashboard-stat"><strong>{role.role.replace("_", " ")}</strong><span>Account role</span></div>
    <div className="dashboard-stat"><strong>{role.hotel_id ? "Property linked" : "Property setup pending"}</strong><span>Hotel assignment</span></div>
    <p className="dashboard-note">Room inventory, bookings, housekeeping and payouts will appear here after partner onboarding is completed.</p>
    <form action={signOut}><button type="submit">Sign out</button></form>
    <Link className="back-link" href="/">Back to FIXMYSTAY</Link>
  </section></main>;
}
