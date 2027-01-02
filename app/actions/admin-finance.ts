"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function updatePayoutStatus(formData: FormData) {
  const payoutId = String(formData.get("payout_id") ?? "").trim();
  const status = String(formData.get("status") ?? "").trim();
  const utr = String(formData.get("utr_reference") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(payoutId) || !["approved", "processing", "paid", "failed", "on_hold"].includes(status)) {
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

  if (["approved","processing"].includes(status) && !roles.some(r => r.role === "super_admin")) redirect("/admin/login?error=Super%20Admin%20approval%20required");
  if (status === "approved") {
    const { error: approvalError } = await supabase.rpc("admin_approve_hotel_payout", { p_payout_id: payoutId });
    if (approvalError) redirect("/admin/finance?error=" + encodeURIComponent(approvalError.message));
    revalidatePath("/admin/finance");
    revalidatePath("/admin/control-center");
    redirect("/admin/finance?updated=1");
  }

  const { data: payout, error: lookupError } = await supabase
    .from("hotel_payouts")
    .select("id,status")
    .eq("id", payoutId)
    .maybeSingle();
  if (lookupError || !payout) redirect("/admin/finance?error=Payout%20not%20found");
  const allowedFrom = status === "approved" ? ["draft"] : status === "processing" ? ["approved"] : ["approved", "processing"];
  if (!allowedFrom.includes(payout.status)) {
    redirect("/admin/finance?error=Only%20approved%20or%20processing%20payouts%20can%20be%20settled");
  }

  const update = status === "paid"
    ? { status, utr_reference: utr, paid_at: new Date().toISOString(), paid_by: userId, updated_at: new Date().toISOString() }
    : { status, updated_at: new Date().toISOString() };
  const { data: changed, error } = await supabase.from("hotel_payouts").update(update).eq("id", payoutId).in("status", allowedFrom).select("id").maybeSingle();
  if (error) redirect("/admin/finance?error=" + encodeURIComponent(error.message));
  if (!changed) redirect("/admin/finance?error=Payout%20was%20already%20updated%20by%20another%20operator");
  revalidatePath("/admin/finance");
  revalidatePath("/admin/control-center");
  redirect("/admin/finance?updated=1");
}

export async function generatePayoutDrafts(formData: FormData) {
  const periodStart = String(formData.get("period_start") ?? "").trim();
  const periodEnd = String(formData.get("period_end") ?? "").trim();
  const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + "T00:00:00Z"));
  if (!validDate(periodStart) || !validDate(periodEnd) || periodEnd < periodStart) {
    redirect("/admin/finance?error=Select%20a%20valid%20payout%20period");
  }
  const days = (Date.parse(periodEnd + "T00:00:00Z") - Date.parse(periodStart + "T00:00:00Z")) / 86400000;
  if (days > 93) redirect("/admin/finance?error=Payout%20period%20cannot%20exceed%2094%20days");
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
  if (!role) redirect("/admin/login?error=Only%20Super%20Admin%20can%20generate%20payout%20drafts");
  const { data, error } = await supabase.rpc("admin_generate_hotel_payouts",{p_period_start:periodStart,p_period_end:periodEnd});
  if (error) redirect("/admin/finance?error="+encodeURIComponent(error.message));
  revalidatePath("/admin/finance");
  redirect("/admin/finance?generated="+encodeURIComponent(String(data??0)));
}

export async function prepareCancellationRefund(formData: FormData) {
  const requestId = String(formData.get("request_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
    redirect("/admin/cancellations?error=Invalid%20cancellation%20request");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles")
    .select("user_id").eq("user_id", userId).eq("role", "super_admin")
    .is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { error } = await supabase.rpc("admin_prepare_cancellation_refund", {
    p_cancellation_request_id: requestId,
  });
  if (error) redirect("/admin/cancellations?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/cancellations");
  revalidatePath("/admin/finance");
  redirect("/admin/cancellations?prepared=1");
}

export async function dispatchCancellationRefund(formData: FormData) {
  const requestId = String(formData.get("request_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
    redirect("/admin/cancellations?error=Invalid%20cancellation%20request");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles")
    .select("user_id").eq("user_id", userId).eq("role", "super_admin")
    .is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { data, error } = await supabase.functions.invoke("razorpay-payments/refund", {
    body: { cancellation_request_id: requestId },
  });
  if (error) {
    redirect("/admin/cancellations?error=" + encodeURIComponent(error.message || "Razorpay refund dispatch failed"));
  }
  if (data?.error) {
    redirect("/admin/cancellations?error=" + encodeURIComponent(String(data.error)));
  }
  revalidatePath("/admin/cancellations");
  revalidatePath("/admin/finance");
  redirect("/admin/cancellations?dispatched=1");
}


export async function dispatchLatePaymentRefund(formData: FormData) {
  const attemptId = String(formData.get("payment_attempt_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(attemptId)) redirect("/admin/cancellations?error=Invalid%20payment%20attempt");
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Global%20Super%20Admin%20access%20required");
  const { data, error } = await supabase.functions.invoke("razorpay-payments/refund-late-payment", {
    body: { payment_attempt_id: attemptId },
  });
  if (error) redirect("/admin/cancellations?error=" + encodeURIComponent(error.message || "Late payment refund dispatch failed"));
  if (data?.error) redirect("/admin/cancellations?error=" + encodeURIComponent(String(data.error)));
  revalidatePath("/admin/cancellations");
  revalidatePath("/admin/finance");
  redirect("/admin/cancellations?lateRefundDispatched=1");
}

export async function reconcileCancellationRefund(formData: FormData) {
  const operationId = String(formData.get("refund_operation_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(operationId)) {
    redirect("/admin/cancellations?error=Invalid%20refund%20operation");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles")
    .select("user_id").eq("user_id", userId).eq("role", "super_admin")
    .is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { data, error } = await supabase.functions.invoke("razorpay-payments/reconcile-refund", {
    body: { refund_operation_id: operationId },
  });
  if (error) redirect("/admin/cancellations?error=" + encodeURIComponent(error.message || "Refund reconciliation failed"));
  if (data?.error) redirect("/admin/cancellations?error=" + encodeURIComponent(String(data.error)));
  revalidatePath("/admin/cancellations");
  revalidatePath("/admin/finance");
  redirect("/admin/cancellations?reconciled=" + encodeURIComponent(String(data?.provider_status ?? "pending")));
}


export async function prepareFailedRefundRetry(formData: FormData) {
  const operationId = String(formData.get("refund_operation_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(operationId)) {
    redirect("/admin/cancellations?error=Invalid%20refund%20operation");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles")
    .select("user_id").eq("user_id", userId).eq("role", "super_admin")
    .is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { error } = await supabase.rpc("admin_retry_failed_cancellation_refund", {
    p_refund_operation_id: operationId,
  });
  if (error) redirect("/admin/cancellations?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/cancellations");
  redirect("/admin/cancellations?retryPrepared=1");
}


export async function syncProcessedRefundPayouts() {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles")
    .select("user_id").eq("user_id", userId).eq("role", "super_admin")
    .is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/finance?error=Super%20Admin%20access%20required");
  const { data, error } = await supabase.rpc("admin_sync_processed_refund_payouts");
  if (error) redirect("/admin/finance?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/finance");
  redirect("/admin/finance?refundSync=" + encodeURIComponent(String(data ?? 0)));
}


export async function reassignFailedRefundRecovery(formData: FormData) {
  const adjustmentId = String(formData.get("adjustment_id") ?? "").trim();
  const targetPayoutId = String(formData.get("target_payout_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(adjustmentId) || !/^[0-9a-f-]{36}$/i.test(targetPayoutId)) {
    redirect("/admin/finance?error=Invalid%20refund%20recovery%20transfer");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/finance?error=Super%20Admin%20access%20required");
  const { error } = await supabase.rpc("admin_reassign_failed_refund_recovery", {
    p_adjustment_id: adjustmentId, p_new_target_payout_id: targetPayoutId,
  });
  if (error) redirect("/admin/finance?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/finance");
  redirect("/admin/finance?recoveryReassigned=1");
}

export async function attachRefundRecoveryToPayout(formData: FormData) {
  const reconciliationId = String(formData.get("reconciliation_id") ?? "").trim();
  const targetPayoutId = String(formData.get("target_payout_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(reconciliationId) || !/^[0-9a-f-]{36}$/i.test(targetPayoutId)) {
    redirect("/admin/finance?error=Invalid%20refund%20recovery%20selection");
  }
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles")
    .select("user_id").eq("user_id", userId).eq("role", "super_admin")
    .is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/finance?error=Super%20Admin%20access%20required");
  const { error } = await supabase.rpc("admin_attach_refund_to_next_payout", {
    p_reconciliation_id: reconciliationId,
    p_target_payout_id: targetPayoutId,
  });
  if (error) redirect("/admin/finance?error=" + encodeURIComponent(error.message));
  revalidatePath("/admin/finance");
  redirect("/admin/finance?recoveryAttached=1");
}

export async function prepareRazorpayXHotelPayoutTransfer(formData: FormData) {
 const payoutId=String(formData.get("payout_id")??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(payoutId)) redirect("/admin/finance?error=Invalid%20payout%20ID");
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 const userId=claims?.claims?.sub;
 if(authError||!userId) redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
 const {data,error}=await supabase.rpc("admin_prepare_hotel_payout_transfer",{p_payout_id:payoutId});
 if(error) redirect("/admin/finance?error="+encodeURIComponent(error.message));
 const op=Array.isArray(data)?data[0]:data;
 if(!op?.operation_id) redirect("/admin/finance?error=Transfer%20preparation%20returned%20no%20operation");
 revalidatePath("/admin/finance");
 redirect("/admin/finance?transferPrepared=1");
}

export async function retryRazorpayXPayoutWebhook(formData: FormData) {
 const eventId=String(formData.get("event_id")??"").trim();
 if(!eventId||eventId.length>200) redirect("/admin/finance?error=Invalid%20webhook%20event%20ID");
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 const userId=claims?.claims?.sub;
 if(authError||!userId) redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) redirect("/admin/finance?error=Super%20Admin%20access%20required");
 const {data,error}=await supabase.functions.invoke("razorpayx-payout-reconcile",{body:{event_id:eventId}});
 if(error) redirect("/admin/finance?error="+encodeURIComponent(error.message));
 revalidatePath("/admin/finance");
 redirect("/admin/finance?webhookRetried="+encodeURIComponent(String(data?.result??"processed")));
}
