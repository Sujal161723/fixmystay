"use server";

import { randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function val(fd: FormData, key: string) { return String(fd.get(key) ?? "").trim(); }

async function ownerContext() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/partner/login");

  const { data: owned, error: ownedError } = await supabase
    .from("hotels")
    .select("id")
    .eq("owner_user_id", userId)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(2);
  if (ownedError) redirect("/partner/dashboard?error=Property%20access%20could%20not%20be%20verified");
  if ((owned?.length ?? 0) > 1) redirect("/partner/dashboard?error=Contact%20support%20to%20resolve%20multiple%20approved%20properties");

  let hotelId = owned?.[0]?.id as string | undefined;
  if (!hotelId) {
    const { data: roles, error: rolesError } = await supabase
      .from("user_roles")
      .select("hotel_id")
      .eq("user_id", userId)
      .eq("role", "hotel_owner")
      .not("hotel_id", "is", null)
      .limit(2);
    if (rolesError) redirect("/partner/dashboard?error=Property%20access%20could%20not%20be%20verified");
    if ((roles?.length ?? 0) > 1) redirect("/partner/dashboard?error=Contact%20support%20to%20resolve%20multiple%20owner%20assignments");

    const candidate = roles?.[0]?.hotel_id;
    if (candidate) {
      const { data: hotel, error: hotelError } = await supabase
        .from("hotels")
        .select("id")
        .eq("id", candidate)
        .eq("owner_user_id", userId)
        .eq("status", "approved")
        .maybeSingle();
      if (hotelError) redirect("/partner/dashboard?error=Property%20access%20could%20not%20be%20verified");
      hotelId = hotel?.id;
    }
  }

  if (!hotelId) redirect("/partner/dashboard?error=Approved%20hotel%20owner%20access%20required");
  return { supabase, hotelId, userId };
}

export async function updatePartnerProperty(fd: FormData) {
  const name=val(fd,"name"), address=val(fd,"address"), city=val(fd,"city"), state=val(fd,"state"), pincode=val(fd,"pincode"), description=val(fd,"description"), locality=val(fd,"locality"), checkIn=val(fd,"check_in_notes"), cancellation=val(fd,"cancellation_policy");
  if(name.length<3||address.length<8||city.length<2||state.length<2||(pincode && !/^[1-9][0-9]{5}$/.test(pincode))) redirect("/partner/dashboard?error=Enter%20valid%20property%20details%20and%206-digit%20PIN%20code");
  const {supabase,hotelId}=await ownerContext();
  const {error}=await supabase.rpc("partner_update_approved_hotel_profile",{
    p_hotel_id:hotelId,p_name:name,p_address:address,p_locality:locality,p_city:city,p_state:state,
    p_pincode:pincode,p_description:description,p_check_in_notes:checkIn,p_cancellation_policy:cancellation,
  });
  if(error) redirect("/partner/dashboard?error="+encodeURIComponent(error.message));
  redirect("/partner/dashboard?saved=profile");
}

export async function updatePartnerAmenities(fd: FormData) {
  const categoryId=val(fd,"room_category_id");
  const amenities=val(fd,"amenities").split(",").map(x=>x.trim()).filter(Boolean).slice(0,30);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(categoryId)) redirect("/partner/dashboard?error=Choose%20a%20valid%20room%20category");
  const {supabase,hotelId}=await ownerContext();
  const {error}=await supabase.rpc("partner_update_room_category_amenities",{
    p_hotel_id:hotelId,p_category_id:categoryId,p_amenities:amenities,
  });
  if(error) redirect("/partner/dashboard?error=Amenities%20could%20not%20be%20saved");
  redirect("/partner/dashboard?saved=amenities");
}

export async function uploadPartnerHotelPhoto(fd: FormData) {
  const file=fd.get("photo"), caption=val(fd,"caption"), categoryId=val(fd,"room_category_id");
  if(!(file instanceof File)||file.size===0||file.size>10*1024*1024||!["image/jpeg","image/png","image/webp"].includes(file.type)) redirect("/partner/dashboard?error=Use%20JPG%2C%20PNG%20or%20WebP%20under%2010MB");
  const {supabase,hotelId}=await ownerContext();
  if(categoryId){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(categoryId)) redirect("/partner/dashboard?error=Invalid%20room%20category");const {data,error}=await supabase.from("room_categories").select("id").eq("id",categoryId).eq("hotel_id",hotelId).maybeSingle();if(error||!data) redirect("/partner/dashboard?error=Invalid%20room%20category");}
  const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
  const path=hotelId+"/"+randomUUID()+"."+ext;
  const {error:uploadError}=await supabase.storage.from("hotel-photos").upload(path,file,{contentType:file.type,upsert:false});
  if(uploadError) redirect("/partner/dashboard?error=Photo%20upload%20failed");
  const {error}=await supabase.from("hotel_photos").insert({hotel_id:hotelId,room_category_id:categoryId||null,storage_path:path,caption:caption.slice(0,200)||null,is_primary:false});
  if(error){await supabase.storage.from("hotel-photos").remove([path]);redirect("/partner/dashboard?error=Photo%20record%20could%20not%20be%20saved");}
  redirect("/partner/dashboard?saved=photo");
}

export async function deletePartnerHotelPhoto(fd: FormData) {
  const photoId=val(fd,"photo_id");
  const {supabase,hotelId}=await ownerContext();
  const {data:photo,error:photoError}=await supabase.from("hotel_photos").select("id,storage_path").eq("id",photoId).eq("hotel_id",hotelId).maybeSingle();
  if(photoError||!photo) redirect("/partner/dashboard?error=Photo%20not%20found");
  const {error}=await supabase.from("hotel_photos").delete().eq("id",photo.id).eq("hotel_id",hotelId);
  if(error) redirect("/partner/dashboard?error=Photo%20could%20not%20be%20deleted");
  await supabase.storage.from("hotel-photos").remove([photo.storage_path]);
  redirect("/partner/dashboard?saved=photo_deleted");
}

export async function setPartnerPrimaryPhoto(fd: FormData) {
  const photoId=val(fd,"photo_id");
  const {supabase,hotelId}=await ownerContext();
  const {data:photo,error:photoError}=await supabase.from("hotel_photos").select("id").eq("id",photoId).eq("hotel_id",hotelId).maybeSingle();
  if(photoError||!photo) redirect("/partner/dashboard?error=Photo%20not%20found");
  const {error}=await supabase.rpc("partner_set_primary_hotel_photo",{p_photo_id:photoId});
  if(error) redirect("/partner/dashboard?error="+encodeURIComponent(error.message));
  redirect("/partner/dashboard?saved=photo");
}
