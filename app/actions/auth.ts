"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function value(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

async function signInAndCheckRole(formData: FormData, allowedRoles: string[], destination: string, errorPath: string) {
  const email = value(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect(`${errorPath}?error=Enter%20your%20email%20and%20password`);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) redirect(`${errorPath}?error=Invalid%20email%20or%20password`);

  const { data: roleRows, error: roleError } = await supabase
    .from("user_roles").select("role").eq("user_id", data.user.id);
  const hasRole = !roleError && (roleRows ?? []).some((row) => allowedRoles.includes(row.role));

  if (!hasRole && errorPath === "/partner/login") {
    const { data: applications } = await supabase.from("hotels")
      .select("id").eq("owner_user_id", data.user.id).limit(1);
    if (applications && applications.length > 0) redirect(destination);
  }

  if (!hasRole) {
    await supabase.auth.signOut();
    redirect(`${errorPath}?error=This%20account%20is%20not%20authorized%20for%20this%20portal`);
  }
  redirect(destination);
}

export async function partnerLogin(formData: FormData) {
  const email = value(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect("/partner/login?error=Enter%20your%20email%20and%20password");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) redirect("/partner/login?error=Invalid%20email%20or%20password");

  // Partner portal login is allowed for any email-verified account. Hotel-scoped
  // data and mutations remain protected by owner/staff role checks and RLS.
  // New partners land on the workspace onboarding screen instead of being
  // rejected merely because they have not submitted a hotel application yet.
  redirect("/partner/dashboard");
}

export async function adminLogin(formData: FormData) {
  await signInAndCheckRole(formData, ["super_admin"], "/admin/control-center", "/admin/login");
}

export async function customerLogin(formData: FormData) {
  const email = value(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) redirect("/login?error=Invalid%20email%20or%20password");
  const { data: accountFlag, error: flagError } = await supabase.from("customer_account_flags").select("blocked").eq("user_id", data.user.id).maybeSingle();
  if (flagError || accountFlag?.blocked) {
    await supabase.auth.signOut();
    redirect("/login?error=This%20customer%20account%20is%20restricted.%20Please%20contact%20FIXMYSTAY%20support.");
  }
  const requested = value(formData, "next");
  const destination = requested.startsWith("/") && !requested.startsWith("//") ? requested : "/account";
  redirect(destination);
}

export async function customerSignup(formData: FormData) {
  const name = value(formData, "name");
  const phone = value(formData, "phone");
  const email = value(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (name.length < 2 || !/^[6-9]\d{9}$/.test(phone) || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    redirect("/signup?error=Enter%20valid%20details.%20Password%20must%20be%20at%20least%208%20characters.");
  }

  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? "http://localhost:3000";
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email, password,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=/account`, data: { display_name: name, phone } },
  });
  if (error) redirect("/signup?error=Could%20not%20create%20account.%20Check%20your%20details%20or%20try%20signing%20in.");
  redirect("/auth/check-email?type=customer");
}

export async function partnerSignup(formData: FormData) {
  const name = value(formData, "name");
  const phone = value(formData, "phone");
  const email = value(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (name.length < 2 || !/^[6-9]\d{9}$/.test(phone) || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    redirect("/partner/signup?error=Enter%20valid%20details.%20Password%20must%20be%20at%20least%208%20characters.");
  }

  const origin = process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? "http://localhost:3000";
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email, password,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=/partner/dashboard`, data: { display_name: name, phone } },
  });
  if (error) redirect("/partner/signup?error=Could%20not%20create%20account.%20Check%20your%20details%20or%20try%20signing%20in.");
  redirect("/auth/check-email?type=partner");
}

export async function submitHotelApplication(formData: FormData) {
  const name=value(formData,"hotel_name");
  const address=value(formData,"address");
  const city=value(formData,"city");
  const locality=value(formData,"locality");
  const pincode=value(formData,"pincode");
  const contactName=value(formData,"contact_name");
  const phone=value(formData,"phone");
  if(name.length<3||address.length<8||city.length<2||contactName.length<2||!/^[6-9]\d{9}$/.test(phone)||(pincode&&!/^\d{6}$/.test(pincode))) {
    redirect("/partner/apply?error=Please%20check%20the%20required%20fields");
  }
  const supabase=await createClient();
  const {data:claimsData,error:claimsError}=await supabase.auth.getClaims();
  if(claimsError||!claimsData?.claims?.sub) redirect("/partner/login?error=Please%20sign%20in%20to%20continue");
  const {error}=await supabase.rpc("partner_submit_hotel_application",{
    p_name:name,p_address:address,p_city:city,p_locality:locality,p_pincode:pincode,
    p_contact_name:contactName,p_phone:phone,
  });
  if(error) redirect("/partner/apply?error="+encodeURIComponent(error.message));
  revalidatePath("/partner/dashboard");
  revalidatePath("/admin/partner-onboarding");
  redirect("/partner/dashboard?submitted=1");
}

export async function updateCustomerProfile(formData: FormData) {
  const displayName = value(formData, "display_name");
  const phone = value(formData, "phone");
  if (displayName.length < 2 || displayName.length > 80 || !/^[6-9]\d{9}$/.test(phone)) {
    redirect("/account/profile?error=Enter%20a%20valid%20name%20and%2010-digit%20mobile%20number");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/login");
  const { error } = await supabase.from("profiles").update({
    display_name: displayName, phone, updated_at: new Date().toISOString(),
  }).eq("id", userId);
  if (error) redirect("/account/profile?error=Profile%20could%20not%20be%20saved");
  revalidatePath("/account");
  revalidatePath("/account/profile");
  redirect("/account/profile?saved=1");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
