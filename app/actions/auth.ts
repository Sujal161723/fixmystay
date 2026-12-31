"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

async function signInAndCheckRole(formData: FormData, allowedRoles: string[], destination: string, errorPath: string) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect(`${errorPath}?error=Enter%20your%20email%20and%20password`);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) redirect(`${errorPath}?error=Invalid%20email%20or%20password`);

  const { data: roleRows, error: roleError } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", data.user.id);

  const hasRole = !roleError && (roleRows ?? []).some((row) => allowedRoles.includes(row.role));
  if (!hasRole) {
    await supabase.auth.signOut();
    redirect(`${errorPath}?error=This%20account%20is%20not%20authorized%20for%20this%20portal`);
  }
  redirect(destination);
}

export async function partnerLogin(formData: FormData) {
  await signInAndCheckRole(formData, ["hotel_owner", "hotel_staff"], "/partner/dashboard", "/partner/login");
}

export async function adminLogin(formData: FormData) {
  await signInAndCheckRole(formData, ["admin", "super_admin"], "/admin/dashboard", "/admin/login");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
