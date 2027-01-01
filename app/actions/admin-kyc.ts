"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function reviewKycDocument(formData: FormData) {
  const id = String(formData.get("document_id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  const note = String(formData.get("review_note") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["approved", "rejected", "on_hold"].includes(status)) {
    redirect("/admin/kyc?error=Invalid%20review%20request");
  }
  if (status === "rejected" && note.length < 5) {
    redirect("/admin/kyc?error=Add%20a%20reason%20before%20rejecting");
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase
    .from("user_roles")
    .select("user_id")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .is("hotel_id", null)
    .maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { error } = await supabase
    .from("hotel_kyc_documents")
    .update({
      verification_status: status,
      review_note: note || null,
      reviewed_by: userId,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) redirect("/admin/kyc?error=" + encodeURIComponent(error.message));
  const { error: auditError } = await supabase.from("admin_audit_logs").insert({
    actor_user_id: userId,
    action: "hotel_kyc_reviewed",
    entity_type: "hotel_kyc_document",
    entity_id: id,
    details: { status, review_note: note || null },
  });
  if (auditError) redirect("/admin/kyc?error=KYC%20saved%20but%20audit%20logging%20failed%3B%20contact%20support");
  revalidatePath("/admin/kyc");
  revalidatePath("/admin/control-center");
  redirect("/admin/kyc?updated=1");
}


export async function reviewPayoutBankProfile(formData: FormData) {
 const id = String(formData.get("profile_id") ?? "").trim();
 const status = String(formData.get("status") ?? "").trim();
 const note = String(formData.get("review_note") ?? "").trim().slice(0,500);
 if (!/^[0-9a-f-]{36}$/i.test(id) || !["approved","rejected","on_hold"].includes(status)) redirect("/admin/payout-bank?error=Invalid%20review%20request");
 if (status === "rejected" && note.length < 5) redirect("/admin/payout-bank?error=Add%20a%20reason%20before%20rejecting");
 const supabase = await createClient();
 const { data: claims } = await supabase.auth.getClaims();
 const userId = claims?.claims?.sub;
 if (!userId) redirect("/admin/login");
 const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
 const { error } = await supabase.rpc("admin_review_payout_bank_profile",{p_profile_id:id,p_status:status,p_note:note || null});
 if (error) redirect("/admin/payout-bank?error="+encodeURIComponent(error.message));
 revalidatePath("/admin/payout-bank");
 revalidatePath("/admin/finance");
 redirect("/admin/payout-bank?updated=1");
}
