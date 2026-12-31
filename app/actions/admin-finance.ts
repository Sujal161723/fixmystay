"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function updatePayoutStatus(formData: FormData) {
  const payoutId = String(formData.get("payout_id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  const utr = String(formData.get("utr_reference") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(payoutId) || !["paid", "failed", "on_hold"].includes(status)) {
    redirect("/admin/finance?error=Invalid%20payout%20action");
  }
  if (status === "paid" && !/^[A-Za-z0-9-]{8,40}$/.test(utr)) {
    redirect("/admin/finance?error=Enter%20a%20valid%20UTR%20before%20settling");
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", userId).in("role", ["super_admin", "finance_manager"]).limit(2);
  if (!roles?.length) redirect("/admin/login?error=Finance%20access%20required");

  const { data: payout, error: lookupError } = await supabase
    .from("hotel_payouts")
    .select("id,status")
    .eq("id", payoutId)
    .maybeSingle();
  if (lookupError || !payout) redirect("/admin/finance?error=Payout%20not%20found");
  if (!["approved", "processing"].includes(payout.status)) {
    redirect("/admin/finance?error=Only%20approved%20or%20processing%20payouts%20can%20be%20settled");
  }

  const update = status === "paid"
    ? { status, utr_reference: utr, paid_at: new Date().toISOString(), paid_by: userId, updated_at: new Date().toISOString() }
    : { status, updated_at: new Date().toISOString() };
  const { data: changed, error } = await supabase.from("hotel_payouts").update(update).eq("id", payoutId).in("status", ["approved", "processing"]).select("id").maybeSingle();
  if (error) redirect("/admin/finance?error=" + encodeURIComponent(error.message));
  if (!changed) redirect("/admin/finance?error=Payout%20was%20already%20updated%20by%20another%20operator");
  revalidatePath("/admin/finance");
  revalidatePath("/admin/control-center");
  redirect("/admin/finance?updated=1");
}
