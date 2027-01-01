"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
export async function reviewPartnerTaxProfile(formData:FormData){
 const id=String(formData.get("profile_id")??"");const status=String(formData.get("status")??"");const note=String(formData.get("review_note")??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(id)||!["approved","rejected","on_hold"].includes(status)||(status==="rejected"&&note.length<3))redirect("/admin/partner-tax?error=Invalid%20review%20details");
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();
 if(authError||!claims?.claims?.sub)redirect("/admin/login");
 const {error}=await supabase.rpc("admin_review_partner_tax_profile",{p_profile_id:id,p_status:status,p_review_note:note||null});
 if(error)redirect("/admin/partner-tax?error="+encodeURIComponent(error.message));
 revalidatePath("/admin/partner-tax");revalidatePath("/partner/tax-profile");
 redirect("/admin/partner-tax?updated=1");
}
