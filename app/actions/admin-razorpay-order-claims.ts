"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type ClaimRecoveryResult = { ok: boolean; status?: string; message: string };

export async function recoverRazorpayOrderClaim(
  bookingId: string,
  action: "inspect" | "release_if_absent",
): Promise<ClaimRecoveryResult> {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) return { ok: false, message: "Please sign in again." };

  const { data: role, error: roleError } = await supabase
    .from("user_roles")
    .select("user_id")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .is("hotel_id", null)
    .maybeSingle();
  if (roleError || !role) return { ok: false, message: "Super Admin access required." };

  const { data, error } = await supabase.functions.invoke("razorpay-order-claim-recovery", {
    body: { booking_id: bookingId, action },
  });
  if (error) {
    const responseMessage = typeof data?.message === "string" ? data.message : error.message;
    return { ok: false, status: data?.status, message: responseMessage || "Recovery request failed." };
  }
  if (data?.error) return { ok: false, status: data.status, message: data.error };
  revalidatePath("/admin/razorpay-order-claims");
  revalidatePath("/admin/payment-reconciliation");
  return { ok: true, status: data?.status, message: data?.message ?? "Recovery request completed." };
}
