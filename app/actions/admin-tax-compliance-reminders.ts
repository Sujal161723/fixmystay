"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {createClient} from "@/lib/supabase/server";
export async function queuePartnerTaxComplianceReminders(){
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();const uid=claims?.claims?.sub;if(authError||!uid)redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",uid).eq("role","super_admin").is("hotel_id",null).maybeSingle();if(!role)redirect("/admin/login?error=Super%20Admin%20access%20required");
 const {data,error}=await supabase.rpc("admin_queue_partner_tax_compliance_reminders",{p_hotel_ids:null});
 if(error)redirect("/admin/tax-compliance?error="+encodeURIComponent(error.message));
 const result=Array.isArray(data)?data[0]:data;
 revalidatePath("/admin/tax-compliance");
 redirect("/admin/tax-compliance?queued="+Number(result?.queued_count??0)+"&existing="+Number(result?.already_queued_count??0)+"&noowner="+Number(result?.missing_owner_count??0));
}