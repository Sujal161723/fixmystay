"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function field(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

async function getAuthOrigin() {
  const requestHeaders = await headers();
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const origin = configured || requestHeaders.get("origin") || (() => {
    const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
    if (!host) return "";
    const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";
    return `${protocol}://${host}`;
  })();

  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

export async function partnerSignup(formData: FormData) {
  const name = field(formData, "name");
  const phone = field(formData, "phone");
  const email = field(formData, "email").toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (
    name.length < 2 ||
    name.length > 80 ||
    !/^[6-9]\\d{9}$/.test(phone) ||
    !/^\\S+@\\S+\\.\\S+$/.test(email) ||
    password.length < 8 ||
    password.length > 72
  ) {
    redirect("/partner/signup?error=Enter%20a%20valid%20name,%20mobile,%20email%20and%20password%20(8-72%20characters).");
  }

  const origin = await getAuthOrigin();
  if (!origin) {
    redirect("/partner/signup?error=Registration%20is%20temporarily%20unavailable.%20Please%20try%20again%20later.");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${origin}/auth/confirm?next=%2Fpartner%2Fdashboard`,
      data: {
        display_name: name,
        phone,
        account_type: "hotel_partner",
      },
    },
  });

  if (error || !data.user) {
    redirect("/partner/signup?error=We%20could%20not%20create%20your%20account.%20Check%20your%20details%20or%20try%20signing%20in.");
  }

  // Supabase can return an empty identities array for an existing email
  // without exposing an account-enumeration error.
  if (data.user.identities?.length === 0) {
    redirect("/partner/login?error=An%20account%20may%20already%20exist%20for%20this%20email.%20Please%20sign%20in%20or%20reset%20your%20password.");
  }

  // If email confirmation is disabled in Supabase, the returned session
  // already authenticates the new partner; do not strand them on a check-email page.
  if (data.session) redirect("/partner/dashboard");

  redirect("/auth/check-email?type=partner");
}
