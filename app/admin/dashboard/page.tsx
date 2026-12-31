import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";

export default async function AdminDashboard() {
  const supabase = await createClient();
  const { data: claimsData, error } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (error || !userId) redirect("/admin/login");

  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  const role = roles?.find((item) => ["admin", "super_admin"].includes(item.role));
  if (!role) redirect("/admin/login?error=Admin%20access%20required");

  return <main className="auth-page admin-auth"><section className="auth-card">
    <p className="auth-kicker">RESTRICTED CONTROL CENTER</p><h1>Admin dashboard</h1>
    <p>Authorized FIXMYSTAY administrator session verified.</p>
    <div className="dashboard-stat"><strong>{role.role.replace("_", " ")}</strong><span>Verified database role</span></div>
    <p className="dashboard-note">Hotel approvals, city operations, bookings, payments, commissions and audit controls are the next modules. No live controls are exposed yet.</p>
    <form action={signOut}><button type="submit">Sign out</button></form>
  </section></main>;
}
