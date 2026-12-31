import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

export default async function PartnerDashboard({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const { submitted } = await searchParams;
  const supabase = await createClient();
  const { data: claimsData, error } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (error || !userId) redirect("/partner/login");

  const { data: roles } = await supabase.from("user_roles").select("role, hotel_id").eq("user_id", userId);
  const role = roles?.find((item) => ["hotel_owner", "hotel_staff"].includes(item.role));
  const { data: hotels } = await supabase.from("hotels").select("id,name,status,city").eq("owner_user_id", userId).order("created_at", { ascending: false }).limit(1);
  const hotel = hotels?.[0];
  if (!role && !hotel) redirect("/partner/apply");

  const statusLabel = hotel?.status === "pending_review" ? "Pending review" : hotel?.status === "approved" ? "Approved" : hotel?.status === "rejected" ? "Needs changes / rejected" : hotel?.status ?? "Not submitted";
  return <main className="auth-page"><section className="auth-card">
    <p className="auth-kicker">FIXMYSTAY PARTNER WORKSPACE</p><h1>Partner dashboard</h1>
    {submitted === "1" && <p className="auth-success" role="status">Your property application was submitted for review.</p>}
    <p>{hotel ? "Your property application is available below." : "Your authorized partner account is active."}</p>
    {hotel ? <><div className="dashboard-stat"><strong>{hotel.name}</strong><span>Property</span></div><div className="dashboard-stat"><strong>{hotel.city}</strong><span>City</span></div><div className="dashboard-stat"><strong>{statusLabel}</strong><span>Application status</span></div></> : <div className="dashboard-stat"><strong>{role?.role.replace("_", " ")}</strong><span>Account role</span></div>}
    <p className="dashboard-note">Hotel approval, room inventory, bookings, housekeeping and payouts will be enabled in later partner operations modules. Your property is not bookable until approved and inventory is configured.</p>
    <form action={signOut}><button type="submit">Sign out</button></form>
    <Link className="back-link" href="/">Back to FIXMYSTAY</Link>
  </section></main>;
}
