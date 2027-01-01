"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function requireSuperAdmin() {
 const supabase=await createClient();
 const {data:claims,error}=await supabase.auth.getClaims();
 const userId=claims?.claims?.sub;
 if(error||!userId) redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) redirect("/admin/login?error=Super%20Admin%20access%20required");
 return {supabase,userId};
}

export async function moderateHotelReview(formData:FormData) {
 const id=String(formData.get("review_id")??"").trim();
 const status=String(formData.get("moderation_status")??"").trim();
 const note=String(formData.get("moderation_note")??"").trim().slice(0,1000);
 if(!/^[0-9a-f-]{36}$/i.test(id)||!["approved","hidden","rejected"].includes(status)) redirect("/admin/reviews?error=Invalid%20review%20decision");
 const {supabase,userId}=await requireSuperAdmin();
 const {data:changed,error}=await supabase.from("hotel_reviews").update({moderation_status:status,moderated_by:userId,moderated_at:new Date().toISOString(),moderation_note:note||null}).eq("id",id).eq("moderation_status","pending").select("id").maybeSingle();
 if(error) redirect("/admin/reviews?error="+encodeURIComponent(error.message));
 if(!changed) redirect("/admin/reviews?error=Review%20was%20already%20moderated");
 const {error:auditError}=await supabase.from("admin_audit_logs").insert({actor_user_id:userId,action:"hotel_review_moderated",entity_type:"hotel_review",entity_id:id,details:{moderation_status:status,moderation_note:note}});
 if(auditError) redirect("/admin/reviews?error=Review%20updated%20but%20audit%20logging%20failed");
 revalidatePath("/admin/reviews");revalidatePath("/");redirect("/admin/reviews?updated=1");
}
