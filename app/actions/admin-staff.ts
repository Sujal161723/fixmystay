"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const value = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function assignStaffRole(formData: FormData) {
  const email = value(formData,"email").toLowerCase();
  const role = value(formData,"role");
  const city = value(formData,"city");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["field_executive","support_agent","finance_manager"].includes(role) || (role==="field_executive" && !city)) {
    redirect("/admin/staff?error=Check%20the%20user%20ID%2C%20role%20and%20city");
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) redirect("/admin/login");
  const { error } = await supabase.rpc("admin_assign_staff_role_by_email",{p_email:email,p_role:role,p_city:city||null});
  if (error) redirect("/admin/staff?error="+encodeURIComponent(error.message));
  redirect("/admin/staff?updated=1");
}

export async function revokeStaffRole(formData: FormData) {
  const userId = value(formData,"user_id");
  const role = value(formData,"role");
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !["field_executive","support_agent","finance_manager"].includes(role)) redirect("/admin/staff?error=Invalid%20staff%20role");
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) redirect("/admin/login");
  const { error } = await supabase.rpc("admin_revoke_staff_role",{p_user_id:userId,p_role:role});
  if (error) redirect("/admin/staff?error="+encodeURIComponent(error.message));
  redirect("/admin/staff?updated=1");
}
