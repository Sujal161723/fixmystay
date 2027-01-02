import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const origin = Deno.env.get("SITE_ORIGIN") ?? "https://fixmystay.in";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
class ProviderRejected extends Error {}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const keyId = Deno.env.get("RAZORPAYX_KEY_ID");
  const keySecret = Deno.env.get("RAZORPAYX_KEY_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!keyId || !keySecret || !supabaseUrl || !anonKey || !serviceKey) {
    return reply({ error: "RazorpayX beneficiary integration is not configured." }, 503);
  }

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return reply({ error: "Sign in required." }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser(token);
  if (authError || !auth.user) return reply({ error: "Invalid session." }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON." }, 400); }
  const accountNumber = String(body.account_number ?? "").trim();
  const phone = String(body.contact_phone ?? "").replace(/\D/g, "");
  if (!/^[A-Za-z0-9]{5,35}$/.test(accountNumber) || !/^\d{10}$/.test(phone)) {
    return reply({ error: "Enter a valid account number and 10-digit contact phone." }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let { data: hotel, error: hotelError } = await admin.from("hotels")
    .select("id,name,owner_user_id,status")
    .eq("owner_user_id", auth.user.id)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(1).maybeSingle();
  if (!hotel) {
    const { data: role } = await admin.from("user_roles").select("hotel_id")
      .eq("user_id", auth.user.id).eq("role", "hotel_owner").not("hotel_id", "is", null).limit(1).maybeSingle();
    if (role?.hotel_id) {
      const result = await admin.from("hotels").select("id,name,owner_user_id,status")
        .eq("id", role.hotel_id).eq("status", "approved").maybeSingle();
      hotel = result.data;
      hotelError = result.error;
    }
  }
  if (hotelError || !hotel) return reply({ error: "Approved hotel owner access required." }, 403);

  const { data: profile, error: profileError } = await admin.from("hotel_payout_bank_profiles")
    .select("id,hotel_id,account_holder_name,bank_name,ifsc_code,account_last4,verification_status,beneficiary_status,razorpayx_contact_id,razorpayx_fund_account_id,updated_at")
    .eq("hotel_id", hotel.id).maybeSingle();
  if (profileError || !profile) return reply({ error: "Submit bank details for review first." }, 404);
  if (profile.verification_status !== "approved") return reply({ error: "Bank profile must be approved before beneficiary creation." }, 409);
  if (accountNumber.slice(-4) !== profile.account_last4) return reply({ error: "Account number does not match the approved last four digits." }, 400);
  if (profile.razorpayx_fund_account_id) return reply({ created: true, already_exists: true, beneficiary_status: "created" });
  // A stale "creating" state is ambiguous: the provider may have created the
  // contact or fund account even if our request timed out. Never reclaim it
  // automatically, because doing so can create duplicate beneficiaries.
  if (profile.beneficiary_status === "creating") {
    return reply({ error: "Beneficiary creation has an uncertain provider result. Automatic retry is blocked to prevent duplicates; reconcile the RazorpayX contact/fund account before resetting this state." }, 409);
  }
  const { data: claimed, error: claimError } = await admin.from("hotel_payout_bank_profiles")
    .update({ beneficiary_status: "creating", beneficiary_last_error_code: null })
    .eq("id", profile.id).eq("verification_status", "approved")
    .in("beneficiary_status", ["not_created", "failed"])
    .select("id").maybeSingle();
  if (claimError || !claimed) return reply({ error: "Beneficiary creation could not be started; refresh and check status." }, 409);

  const headers = {
    Authorization: "Basic " + btoa(keyId + ":" + keySecret),
    "Content-Type": "application/json",
  };
  let contactId = profile.razorpayx_contact_id as string | null;
  try {
    if (!contactId) {
      if (!auth.user.email) throw new Error("CONTACT_EMAIL_REQUIRED");
      const contactResponse = await fetch("https://api.razorpay.com/v1/contacts", {
        method: "POST", headers,
        body: JSON.stringify({
          name: profile.account_holder_name,
          email: auth.user.email,
          contact: phone,
          type: "vendor",
          reference_id: hotel.id,
        }),
      });
      const contact = record(await contactResponse.json().catch(() => ({})));
      if (!contactResponse.ok && contactResponse.status >= 400 && contactResponse.status < 500) {
        throw new ProviderRejected("RAZORPAYX_CONTACT_CREATE_REJECTED");
      }
      if (!contactResponse.ok || typeof contact.id !== "string") {
        throw new Error("RAZORPAYX_CONTACT_RESULT_UNCERTAIN");
      }
      contactId = contact.id;
      const { error: saveContactError } = await admin.from("hotel_payout_bank_profiles")
        .update({ razorpayx_contact_id: contactId }).eq("id", profile.id);
      if (saveContactError) throw new Error("CONTACT_REFERENCE_SAVE_FAILED");
    }

    const fundResponse = await fetch("https://api.razorpay.com/v1/fund_accounts", {
      method: "POST", headers,
      body: JSON.stringify({
        contact_id: contactId,
        account_type: "bank_account",
        bank_account: {
          name: profile.account_holder_name,
          ifsc: profile.ifsc_code,
          account_number: accountNumber,
        },
      }),
    });
    const fund = record(await fundResponse.json().catch(() => ({})));
    if (!fundResponse.ok && fundResponse.status >= 400 && fundResponse.status < 500) {
      throw new ProviderRejected("RAZORPAYX_FUND_ACCOUNT_CREATE_REJECTED");
    }
    if (!fundResponse.ok || typeof fund.id !== "string") {
      throw new Error("RAZORPAYX_FUND_ACCOUNT_RESULT_UNCERTAIN");
    }

    const { error: saveFundError } = await admin.from("hotel_payout_bank_profiles").update({
      razorpayx_fund_account_id: fund.id,
      beneficiary_status: "created",
      beneficiary_created_at: new Date().toISOString(),
      beneficiary_last_error_code: null,
    }).eq("id", profile.id);
    if (saveFundError) return reply({ error: "RazorpayX created the beneficiary, but saving its reference failed. Contact support before retrying." }, 202);
    return reply({ created: true, beneficiary_status: "created" }, 201);
  } catch (error) {
    const code = error instanceof Error ? error.message : "BENEFICIARY_CREATE_FAILED";
    // Only an explicit provider rejection is safe to retry. Network failures,
    // malformed responses, and local persistence failures leave "creating"
    // locked for reconciliation because the remote side effect may have landed.
    if (error instanceof ProviderRejected) {
      await admin.from("hotel_payout_bank_profiles").update({
        beneficiary_status: "failed",
        beneficiary_last_error_code: code.slice(0, 80),
      }).eq("id", profile.id);
      return reply({ error: "RazorpayX rejected beneficiary creation. Correct the provider issue before retrying." }, 502);
    }
    await admin.from("hotel_payout_bank_profiles").update({
      beneficiary_last_error_code: "RECONCILIATION_REQUIRED",
    }).eq("id", profile.id).eq("beneficiary_status", "creating");
    console.error("RazorpayX beneficiary result requires reconciliation:", code);
    return reply({ error: code === "CONTACT_EMAIL_REQUIRED" ? "Add a verified email, then contact support to safely reset beneficiary creation." : "Provider result is uncertain. Automatic retry is blocked to prevent duplicate beneficiaries; reconcile RazorpayX before retrying." }, 202);
  }
});
