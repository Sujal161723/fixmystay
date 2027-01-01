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
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const keyId=Deno.env.get("RAZORPAYX_KEY_ID");
  const keySecret=Deno.env.get("RAZORPAYX_KEY_SECRET");
  const debitAccount=Deno.env.get("RAZORPAYX_ACCOUNT_NUMBER");
  const mode=Deno.env.get("RAZORPAYX_PAYOUT_MODE") ?? "IMPS";
  const supabaseUrl=Deno.env.get("SUPABASE_URL");
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY");
  if(!keyId||!keySecret||!debitAccount||!supabaseUrl||!anonKey) return reply({error:"RazorpayX payout configuration is incomplete."},503);
  if(!/^\d{16}$/.test(debitAccount)||!["IMPS","NEFT","RTGS"].includes(mode)) return reply({error:"RazorpayX debit account or payout mode configuration is invalid."},503);
  const token=(req.headers.get("authorization")??"").replace(/^Bearer\s+/i,"");
  if(!token) return reply({error:"Sign in required."},401);
  const supabase=createClient(supabaseUrl,anonKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+token}}});
  const {data:auth,error:authError}=await supabase.auth.getUser(token);
  if(authError||!auth.user) return reply({error:"Invalid session."},401);
  const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",auth.user.id).eq("role","super_admin").is("hotel_id",null).maybeSingle();
  if(!role) return reply({error:"Super Admin access required."},403);
  let body:Record<string,unknown>;
  try{body=await req.json();}catch{return reply({error:"Invalid JSON."},400);}
  const payoutId=String(body.payout_id??"");
  if(!/^[0-9a-f-]{36}$/i.test(payoutId)) return reply({error:"Invalid payout ID."},400);
  const retryFailed = body.retry_failed === true;
  const rpcName = retryFailed ? "admin_retry_hotel_payout_transfer" : "admin_prepare_hotel_payout_transfer";
  const {data:prepared,error:prepareError}=await supabase.rpc(rpcName,{p_payout_id:payoutId});
  if(prepareError) return reply({error:prepareError.message},409);
  const op=Array.isArray(prepared)?prepared[0]:prepared;
  if(!op||typeof op.operation_id!=="string"||typeof op.idempotency_key!=="string"||typeof op.fund_account_id!=="string") return reply({error:"Transfer preparation returned incomplete data."},500);
  const amount=Number(op.amount_paise);
  if(!Number.isSafeInteger(amount)||amount<=0) return reply({error:"Invalid payout amount."},422);
  const payload={
    account_number:debitAccount,
    fund_account_id:op.fund_account_id,
    amount,
    currency:"INR",
    mode,
    purpose:"payout",
    queue_if_low_balance:false,
    reference_id:String(op.reference_id).slice(0,40),
    narration:"FIXMYSTAY Partner Payout",
    notes:{payout_id:payoutId,operation_id:op.operation_id},
  };
  let provider:Record<string,unknown>;
  let response:Response;
  try{
    response=await fetch("https://api.razorpay.com/v1/payouts",{
      method:"POST",
      headers:{
        Authorization:"Basic "+btoa(keyId+":"+keySecret),
        "Content-Type":"application/json",
        "X-Payout-Idempotency":op.idempotency_key,
      },
      body:JSON.stringify(payload),
    });
    provider=asRecord(await response.json().catch(()=>({})));
  }catch{
    return reply({accepted:false,uncertain:true,operation_id:op.operation_id,message:"Network result is uncertain. Retry only this same operation; the same idempotency key will be reused."},202);
  }
  const providerStatus=String(provider.status??"");
  const allowed=["pending","queued","processing","processed","failed","reversed"];
  if(!response.ok && !allowed.includes(providerStatus)){
    const err=asRecord(provider.error);
    const code=String(err.code??"RAZORPAYX_REQUEST_FAILED");
    const description=String(err.description??"RazorpayX rejected the payout request.");
    await supabase.rpc("admin_record_hotel_payout_transfer_result",{
      p_operation_id:op.operation_id,p_provider_payout_id:null,p_provider_status:"failed",
      p_error_code:code,p_error_message:description,p_utr:null,
    });
    return reply({accepted:false,operation_id:op.operation_id,error:description},502);
  }
  if(!allowed.includes(providerStatus)){
    return reply({accepted:false,uncertain:true,operation_id:op.operation_id,message:"RazorpayX returned an unrecognized status. Do not create a new payout; reconcile this operation."},202);
  }
  const {error:saveError}=await supabase.rpc("admin_record_hotel_payout_transfer_result",{
    p_operation_id:op.operation_id,
    p_provider_payout_id:typeof provider.id==="string"?provider.id:null,
    p_provider_status:providerStatus,
    p_error_code:null,p_error_message:null,
    p_utr:typeof provider.utr==="string"?provider.utr:null,
  });
  if(saveError) return reply({accepted:true,uncertain:true,operation_id:op.operation_id,provider_payout_id:provider.id??null,message:"Provider accepted the payout, but local status update failed. Retry this same operation to replay the same idempotent request."},202);
  return reply({accepted:true,operation_id:op.operation_id,provider_payout_id:provider.id??null,provider_status:providerStatus,amount_paise:amount},response.status>=200&&response.status<300?200:202);
});