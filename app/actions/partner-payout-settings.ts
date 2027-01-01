"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function submitPayoutBankProfile(formData: FormData) {
 const accountHolder = String(formData.get("account_holder_name") ?? "").trim();
 const bankName = String(formData.get("bank_name") ?? "").trim();
 const ifsc = String(formData.get("ifsc_code") ?? "").trim().toUpperCase();
 const last4 = String(formData.get("account_last4") ?? "").trim();
 const beneficiary = String(formData.get("beneficiary_reference") ?? "").trim();
 if (accountHolder.length < 2 || accountHolder.length > 120 || bankName.length < 2 || bankName.length > 120 || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) || !/^\d{4}$/.test(last4) || (beneficiary && (beneficiary.length < 3 || beneficiary.length > 160))) {
  redirect("/partner/payout-settings?error=Enter%20valid%20bank%20details");
 }
 const supabase = await createClient();
 const { data: claims, error: authError } = await supabase.auth.getClaims();
 if (authError || !claims?.claims?.sub) redirect("/partner/login");
 const { error } = await supabase.rpc("partner_submit_payout_bank_profile", {
  p_account_holder_name: accountHolder, p_bank_name: bankName, p_ifsc_code: ifsc,
  p_account_last4: last4, p_beneficiary_reference: beneficiary || null,
 });
 if (error) redirect("/partner/payout-settings?error=" + encodeURIComponent(error.message));
 revalidatePath("/partner/payout-settings");
 redirect("/partner/payout-settings?submitted=1");
}

export async function createRazorpayXBeneficiary(formData: FormData) {
 const accountNumber = String(formData.get("account_number") ?? "").trim();
 const contactPhone = String(formData.get("contact_phone") ?? "").replace(/\\D/g, "");
 if (!/^[A-Za-z0-9]{5,35}$/.test(accountNumber) || !/^\\d{10}$/.test(contactPhone)) {
  redirect("/partner/payout-settings?error=Enter%20a%20valid%20account%20number%20and%2010-digit%20phone");
 }
 const supabase = await createClient();
 const { data: claims, error: authError } = await supabase.auth.getClaims();
 if (authError || !claims?.claims?.sub) redirect("/partner/login");
 const { data, error } = await supabase.functions.invoke("razorpayx-beneficiary", {
  body: { account_number: accountNumber, contact_phone: contactPhone },
 });
 if (error || !data?.created) redirect("/partner/payout-settings?error=" + encodeURIComponent(data?.error ?? error?.message ?? "Beneficiary creation failed"));
 revalidatePath("/partner/payout-settings");
 redirect("/partner/payout-settings?beneficiary=created");
}
