"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function submitPartnerTaxProfile(formData: FormData) {
 const legal=String(formData.get("legal_business_name")??"").trim();
 const pan=String(formData.get("pan_number")??"").trim().toUpperCase();
 const gstin=String(formData.get("gstin")??"").trim().toUpperCase();
 const address=String(formData.get("billing_address")??"").trim();
 const city=String(formData.get("city")??"").trim();
 const state=String(formData.get("state")??"").trim();
 const pincode=String(formData.get("pincode")??"").trim();
 const registration=String(formData.get("tax_registration_type")??"");
 if(legal.length<2||legal.length>160||(pan&&!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan))||(gstin&&!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin))||address.length<5||address.length>300||city.length<2||state.length<2||!/^[0-9]{6}$/.test(pincode)||!["registered","composition","unregistered"].includes(registration)||((registration==="registered"||registration==="composition")&&!gstin)){
  redirect("/partner/tax-profile?error=Please%20enter%20valid%20business%20and%20tax%20details");
 }
 const supabase=await createClient();
 const {data:claims,error:authError}=await supabase.auth.getClaims();
 if(authError||!claims?.claims?.sub)redirect("/partner/login");
 const {error}=await supabase.rpc("partner_submit_tax_profile",{
  p_legal_business_name:legal,p_pan_number:pan||null,p_gstin:gstin||null,
  p_billing_address:address,p_city:city,p_state:state,p_pincode:pincode,p_tax_registration_type:registration
 });
 if(error)redirect("/partner/tax-profile?error="+encodeURIComponent(error.message));
 revalidatePath("/partner/tax-profile");revalidatePath("/admin/partner-tax");
 redirect("/partner/tax-profile?submitted=1");
}
