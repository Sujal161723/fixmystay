"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

function val(fd: FormData, key: string) { return String(fd.get(key) ?? "").trim(); }
async function adminClient() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id")
    .eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20required");
  return { supabase, userId };
}
async function validHotel(supabase: Awaited<ReturnType<typeof createClient>>, hotelId: string) {
  if (!hotelId) redirect("/admin/dashboard?error=Missing%20hotel");
  const { data } = await supabase.from("hotels").select("id").eq("id", hotelId).maybeSingle();
  if (!data) redirect("/admin/dashboard?error=Hotel%20not%20found");
}
export async function adminCreateCategory(fd: FormData) {
  const hotelId=val(fd,"hotel_id"), name=val(fd,"name"), description=val(fd,"description"), guests=Number(val(fd,"max_guests")||2);
  if(name.length<2 || !Number.isInteger(guests)||guests<1||guests>20) redirect("/admin/hotels/"+hotelId+"?error=Invalid%20category");
  const {supabase}=await adminClient(); await validHotel(supabase,hotelId);
  const {error}=await supabase.rpc("admin_mutate_inventory",{p_operation:"create_category",p_hotel_id:hotelId,p_entity_id:null,p_payload:{name,description,max_guests:guests}});
  if(error) redirect("/admin/hotels/"+hotelId+"?error=Could%20not%20save%20category");
  redirect("/admin/hotels/"+hotelId+"?saved=category");
}
export async function adminCreateRoom(fd: FormData) {
  const hotelId=val(fd,"hotel_id"), categoryId=val(fd,"room_category_id"), code=val(fd,"room_code");
  if(!hotelId||!categoryId||!code||code.length>24) redirect("/admin/hotels/"+hotelId+"?error=Invalid%20room");
  const {supabase}=await adminClient(); await validHotel(supabase,hotelId);
  const {data:category}=await supabase.from("room_categories").select("id").eq("id",categoryId).eq("hotel_id",hotelId).maybeSingle();
  if(!category) redirect("/admin/hotels/"+hotelId+"?error=Choose%20a%20category%20from%20this%20hotel");
  const {error}=await supabase.rpc("admin_mutate_inventory",{p_operation:"create_room",p_hotel_id:hotelId,p_entity_id:null,p_payload:{room_category_id:categoryId,room_code:code}});
  if(error) redirect("/admin/hotels/"+hotelId+"?error=Room%20could%20not%20be%20saved%20(check%20duplicate)");
  redirect("/admin/hotels/"+hotelId+"?saved=room");
}
export async function adminCreateRate(fd: FormData) {
  const hotelId=val(fd,"hotel_id"), categoryId=val(fd,"room_category_id"), label=val(fd,"label");
  const hours=Number(val(fd,"duration_hours")), rupees=Number(val(fd,"price_rupees"));
  if(!hotelId||!categoryId||label.length<2||!Number.isInteger(hours)||hours<1||hours>72||!Number.isFinite(rupees)||rupees<=0||rupees>1000000) redirect("/admin/hotels/"+hotelId+"?error=Invalid%20rate%20details");
  const {supabase}=await adminClient(); await validHotel(supabase,hotelId);
  const {data:category}=await supabase.from("room_categories").select("id").eq("id",categoryId).eq("hotel_id",hotelId).maybeSingle();
  if(!category) redirect("/admin/hotels/"+hotelId+"?error=Choose%20a%20category%20from%20this%20hotel");
  const {error}=await supabase.rpc("admin_mutate_inventory",{p_operation:"create_rate",p_hotel_id:hotelId,p_entity_id:null,p_payload:{room_category_id:categoryId,label,duration_minutes:hours*60,price_paise:Math.round(rupees*100)}});
  if(error) redirect("/admin/hotels/"+hotelId+"?error=Could%20not%20save%20rate");
  redirect("/admin/hotels/"+hotelId+"?saved=rate");
}


export async function adminUpdateCategory(fd: FormData) {
  const hotelId=val(fd,"hotel_id"), categoryId=val(fd,"category_id"), name=val(fd,"name"), description=val(fd,"description");
  const guests=Number(val(fd,"max_guests")), active=val(fd,"active")==="true";
  if(!/^[0-9a-f-]{36}$/i.test(categoryId)||name.length<2||!Number.isInteger(guests)||guests<1||guests>20) redirect("/admin/hotels/"+hotelId+"?error=Invalid%20category%20details");
  const {supabase}=await adminClient(); await validHotel(supabase,hotelId);
  const {data:category}=await supabase.from("room_categories").select("id").eq("id",categoryId).eq("hotel_id",hotelId).maybeSingle();
  if(!category) redirect("/admin/hotels/"+hotelId+"?error=Category%20not%20found");
  if(!active){
    const {count,error:roomCountError}=await supabase.from("rooms").select("id",{count:"exact",head:true}).eq("room_category_id",categoryId).eq("hotel_id",hotelId).eq("active",true);
    if(roomCountError) redirect("/admin/hotels/"+hotelId+"?error=Could%20not%20verify%20active%20rooms.%20Try%20again");
    if((count??0)>0) redirect("/admin/hotels/"+hotelId+"?error=Deactivate%20or%20move%20active%20rooms%20before%20deactivating%20this%20category");
  }
  const {error}=await supabase.rpc("admin_mutate_inventory",{p_operation:"update_category",p_hotel_id:hotelId,p_entity_id:categoryId,p_payload:{name,description,max_guests:guests,active}});
  if(error) redirect("/admin/hotels/"+hotelId+"?error=Could%20not%20update%20category");
  redirect("/admin/hotels/"+hotelId+"?saved=category_updated");
}

export async function adminUpdateRoom(fd: FormData) {
  const hotelId=val(fd,"hotel_id"), roomId=val(fd,"room_id"), categoryId=val(fd,"room_category_id"), code=val(fd,"room_code");
  const status=val(fd,"operational_status"), active=val(fd,"active")==="true";
  if(!/^[0-9a-f-]{36}$/i.test(roomId)||!code||code.length>24||!["ready","available","cleaning","inspection","occupied","maintenance"].includes(status)) redirect("/admin/hotels/"+hotelId+"?error=Invalid%20room%20details");
  const {supabase}=await adminClient(); await validHotel(supabase,hotelId);
  const {data:category}=await supabase.from("room_categories").select("id").eq("id",categoryId).eq("hotel_id",hotelId).eq("active",true).maybeSingle();
  if(!category) redirect("/admin/hotels/"+hotelId+"?error=Choose%20an%20active%20category");
  if(!active || ["cleaning","maintenance"].includes(status)){
    const {count,error:bookingCheckError}=await supabase.from("bookings")
      .select("id",{count:"exact",head:true})
      .eq("room_id",roomId)
      .or("status.eq.checked_in,and(status.eq.confirmed,check_out.gt."+new Date().toISOString()+"),and(status.eq.hold,hold_expires_at.gt."+new Date().toISOString()+")");
    if(bookingCheckError) redirect("/admin/hotels/"+hotelId+"?error=Could%20not%20verify%20room%20bookings.%20Try%20again");
    if((count??0)>0 && !active) redirect("/admin/hotels/"+hotelId+"?error=Room%20has%20active%20bookings%20and%20cannot%20be%20deactivated");
    if((count??0)>0 && ["cleaning","maintenance"].includes(status)) redirect("/admin/hotels/"+hotelId+"?error=Room%20has%20an%20active%20or%20upcoming%20booking.%20Reassign%20it%20first");
  }
  const {error}=await supabase.rpc("admin_mutate_inventory",{p_operation:"update_room",p_hotel_id:hotelId,p_entity_id:roomId,p_payload:{room_category_id:categoryId,room_code:code,operational_status:status,active}});
  if(error) redirect("/admin/hotels/"+hotelId+"?error=Could%20not%20update%20room");
  redirect("/admin/hotels/"+hotelId+"?saved=room_updated");
}

export async function adminUpdateRate(fd: FormData) {
  const hotelId=val(fd,"hotel_id"), rateId=val(fd,"rate_plan_id"), categoryId=val(fd,"room_category_id"), label=val(fd,"label");
  const hours=Number(val(fd,"duration_hours")), rupees=Number(val(fd,"price_rupees")), active=val(fd,"active")==="true";
  if(!/^[0-9a-f-]{36}$/i.test(rateId)||label.length<2||!Number.isInteger(hours)||hours<1||hours>72||!Number.isFinite(rupees)||rupees<0||rupees>1000000) redirect("/admin/hotels/"+hotelId+"?error=Invalid%20rate%20details");
  const {supabase}=await adminClient(); await validHotel(supabase,hotelId);
  const {data:category}=await supabase.from("room_categories").select("id").eq("id",categoryId).eq("hotel_id",hotelId).maybeSingle();
  if(!category) redirect("/admin/hotels/"+hotelId+"?error=Choose%20a%20category%20from%20this%20hotel");
  const {error}=await supabase.rpc("admin_mutate_inventory",{p_operation:"update_rate",p_hotel_id:hotelId,p_entity_id:rateId,p_payload:{room_category_id:categoryId,label,duration_minutes:hours*60,price_paise:Math.round(rupees*100),active}});
  if(error) redirect("/admin/hotels/"+hotelId+"?error=Could%20not%20update%20rate");
  redirect("/admin/hotels/"+hotelId+"?saved=rate_updated");
}
