"use server";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
export async function generatePartnerCommissionInvoice(fd:FormData){
 const payoutId=String(fd.get("payout_id")??"");
 if(!/^[0-9a-f-]{36}$/i.test(payoutId))redirect("/partner/payouts?error=Invalid%20payout%20reference");
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();
 if(error||!claims?.claims?.sub)redirect("/partner/login");
 const {data,error:invokeError}=await supabase.functions.invoke("partner-commission-invoice",{body:{payout_id:payoutId}});
 if(invokeError||!data?.invoice_id)redirect("/partner/payouts?error="+encodeURIComponent(invokeError?.message??data?.error??"Invoice generation failed"));
 redirect("/partner/invoices/"+data.invoice_id);
}
