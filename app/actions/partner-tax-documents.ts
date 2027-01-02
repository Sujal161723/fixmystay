"use server";
import {randomUUID} from "crypto";
import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
export async function uploadPartnerTaxDocument(fd:FormData){
 const type=String(fd.get("document_type")??"");const file=fd.get("document");
 if(!["gst_certificate","pan_card"].includes(type)||!(file instanceof File)||file.size===0||file.size>10*1024*1024||!["application/pdf","image/jpeg","image/png","image/webp"].includes(file.type))redirect("/partner/tax-profile?error=Upload%20a%20PDF%20or%20JPG%2FPNG%2FWebP%20file%20under%2010MB");
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(authError||!userId)redirect("/partner/login");
 const {data:owned,error:ownedError}=await supabase.from("hotels").select("id").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(2);
 if(ownedError)redirect("/partner/tax-profile?error=Could%20not%20verify%20property%20access");
 if((owned?.length??0)>1)redirect("/partner/tax-profile?error=Multiple%20owned%20properties%20found.%20Contact%20support");
 let hotelId=owned?.[0]?.id as string|undefined;
 if(!hotelId){
  const {data:roles,error:roleError}=await supabase.from("user_roles").select("hotel_id").eq("user_id",userId).in("role",["hotel_owner","hotel_staff"]).not("hotel_id","is",null).limit(2);
  if(roleError)redirect("/partner/tax-profile?error=Could%20not%20verify%20property%20role");
  if((roles?.length??0)>1)redirect("/partner/tax-profile?error=Multiple%20property%20assignments%20found.%20Contact%20support");
  hotelId=roles?.[0]?.hotel_id??undefined;
 }
 if(!hotelId)redirect("/partner/apply?error=Hotel%20partner%20access%20required");
 const ext=file.type==="application/pdf"?"pdf":file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
 const path=hotelId+"/tax/"+randomUUID()+"."+ext;
 const {error:uploadError}=await supabase.storage.from("hotel-kyc").upload(path,file,{contentType:file.type,upsert:false});
 if(uploadError)redirect("/partner/tax-profile?error=Private%20tax%20document%20upload%20failed");
 const {error}=await supabase.rpc("partner_register_tax_document",{p_document_type:type,p_storage_path:path,p_original_file_name:file.name,p_mime_type:file.type,p_file_size_bytes:file.size});
 if(error){await supabase.storage.from("hotel-kyc").remove([path]);redirect("/partner/tax-profile?error="+encodeURIComponent(error.message));}
 redirect("/partner/tax-profile?uploaded=1");
}
export async function reviewPartnerTaxDocument(fd:FormData){
 const id=String(fd.get("document_id")??"");const status=String(fd.get("status")??"");const note=String(fd.get("review_note")??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(id)||!["approved","rejected","on_hold"].includes(status)||(status==="rejected"&&note.length<3))redirect("/admin/partner-tax?error=Invalid%20document%20review%20details");
 const supabase=await createClient();const {data:claims,error:authError}=await supabase.auth.getClaims();if(authError||!claims?.claims?.sub)redirect("/admin/login");
 const {error}=await supabase.rpc("admin_review_partner_tax_document",{p_document_id:id,p_status:status,p_review_note:note||null});
 if(error)redirect("/admin/partner-tax?error="+encodeURIComponent(error.message));
 redirect("/admin/partner-tax?updated=1");
}
