"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
export async function saveTaxInvoiceSettings(fd:FormData){
 const legal=String(fd.get("supplier_legal_name")??"").trim(),gstin=String(fd.get("supplier_gstin")??"").trim().toUpperCase(),address=String(fd.get("supplier_address")??"").trim(),state=String(fd.get("supplier_state")??"").trim(),code=String(fd.get("supplier_state_code")??"").trim(),sac=String(fd.get("sac_code")??"").trim(),rate=Number(fd.get("gst_rate_percent")),enabled=fd.get("enabled")==="on";
 if(enabled&&(!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)||!Number.isFinite(rate)||rate<=0||rate>28))redirect("/admin/tax-invoice-settings?error=Enter%20valid%20supplier%20GSTIN%20and%20GST%20rate");
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();if(authError||!claims?.claims?.sub)redirect("/admin/login");
 const {error}=await supabase.rpc("admin_update_tax_invoice_settings",{p_legal_name:legal,p_gstin:gstin,p_address:address,p_state:state,p_state_code:code,p_gst_rate_bps:Math.round(rate*100),p_sac_code:sac,p_enabled:enabled});
 if(error)redirect("/admin/tax-invoice-settings?error="+encodeURIComponent(error.message));
 revalidatePath("/admin/tax-invoice-settings");redirect("/admin/tax-invoice-settings?saved=1");
}
