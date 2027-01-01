"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

async function requireSuperAdmin() {
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;
 if(error||!userId)redirect("/admin/login");
 const {data:role}=await supabase.from("user_roles").select("user_id").eq("user_id",userId).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role)redirect("/admin/login?error=Super%20Admin%20access%20required");
 return {supabase,userId};
}

export async function saveCmsBlock(formData:FormData) {
 const id=String(formData.get("id")??"").trim();
 const blockKey=String(formData.get("block_key")??"").trim().toLowerCase().replace(/[^a-z0-9_-]/g,"-").slice(0,80);
 const blockType=String(formData.get("block_type")??"").trim();
 const title=String(formData.get("title")??"").trim().slice(0,160);
 const payloadText=String(formData.get("payload")??"{}").trim()||"{}";
 const active=formData.get("active")==="on";
 const startsRaw=String(formData.get("starts_at")??"").trim();
 const expiresRaw=String(formData.get("expires_at")??"").trim();
 const sortOrder=Number(formData.get("sort_order")??0);
 if(!blockKey||!title||!["banner","offer","featured_city","announcement"].includes(blockType)||!Number.isInteger(sortOrder))redirect("/admin/cms?error=Check%20the%20CMS%20fields");
 let payload:Record<string,unknown>;
 try { const parsed:unknown=JSON.parse(payloadText);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error("Payload must be a JSON object");payload=parsed as Record<string,unknown>; }
 catch { redirect("/admin/cms?error=Payload%20must%20be%20valid%20JSON%20object"); }
 const startsMs=startsRaw?Date.parse(startsRaw):null;
 const expiresMs=expiresRaw?Date.parse(expiresRaw):null;
 if(startsMs!==null&&Number.isNaN(startsMs)||expiresMs!==null&&Number.isNaN(expiresMs)||startsMs!==null&&expiresMs!==null&&expiresMs<=startsMs)redirect("/admin/cms?error=Check%20the%20publication%20dates");
 const startsAt=startsMs===null?null:new Date(startsMs).toISOString();
 const expiresAt=expiresMs===null?null:new Date(expiresMs).toISOString();
 const {supabase,userId}=await requireSuperAdmin();
 const values={block_key:blockKey,block_type:blockType,title,payload,starts_at:startsAt,expires_at:expiresAt,active,sort_order:sortOrder,updated_by:userId,updated_at:new Date().toISOString()};
 const query=id?supabase.from("cms_blocks").update(values).eq("id",id):supabase.from("cms_blocks").insert(values);
 const {data,error}=await query.select("id").maybeSingle();
 if(error||!data)redirect("/admin/cms?error="+encodeURIComponent(error?.message??"Unable%20to%20save%20content"));
 const {error:auditError}=await supabase.from("admin_audit_logs").insert({actor_user_id:userId,action:id?"cms_block_updated":"cms_block_created",entity_type:"cms_block",entity_id:data.id,details:{block_key:blockKey,block_type:blockType,active}});
 if(auditError)redirect("/admin/cms?error=Content%20saved%20but%20audit%20logging%20failed");
 revalidatePath("/admin/cms");revalidatePath("/");
 redirect("/admin/cms?saved=1");
}

export async function deleteCmsBlock(formData:FormData) {
 const id=String(formData.get("id")??"").trim();if(!/^[0-9a-f-]{36}$/i.test(id))redirect("/admin/cms?error=Invalid%20content%20item");
 const {supabase,userId}=await requireSuperAdmin();
 const {data,error}=await supabase.from("cms_blocks").delete().eq("id",id).select("id,block_key").maybeSingle();
 if(error||!data)redirect("/admin/cms?error="+encodeURIComponent(error?.message??"Content%20item%20not%20found"));
 const {error:auditError}=await supabase.from("admin_audit_logs").insert({actor_user_id:userId,action:"cms_block_deleted",entity_type:"cms_block",entity_id:id,details:{block_key:data.block_key}});
 if(auditError)redirect("/admin/cms?error=Content%20deleted%20but%20audit%20logging%20failed");
 revalidatePath("/admin/cms");revalidatePath("/");redirect("/admin/cms?deleted=1");
}
