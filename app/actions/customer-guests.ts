"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function addSavedGuest(formData: FormData) {
 const fullName=String(formData.get("full_name")??"").trim();
 const phone=String(formData.get("phone")??"").trim();
 if(fullName.length<2||fullName.length>80||! /^[6-9]\\d{9}$/.test(phone)) redirect("/account/guests?error=Enter%20a%20valid%20guest%20name%20and%20mobile%20number");
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const {error:insertError}=await supabase.from("customer_saved_guests").insert({customer_user_id:userId,full_name:fullName,phone});
 if(insertError)redirect("/account/guests?error=Could%20not%20save%20guest%20details");
 revalidatePath("/account/guests");redirect("/account/guests?saved=1");
}

export async function deleteSavedGuest(formData: FormData) {
 const guestId=String(formData.get("guest_id")??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(guestId))redirect("/account/guests?error=Invalid%20guest%20record");
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const {data,error:deleteError}=await supabase.from("customer_saved_guests").delete().eq("id",guestId).eq("customer_user_id",userId).select("id").maybeSingle();
 if(deleteError||!data)redirect("/account/guests?error=Could%20not%20remove%20guest%20details");
 revalidatePath("/account/guests");redirect("/account/guests?deleted=1");
}
