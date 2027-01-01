"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function submitHotelReview(formData: FormData) {
 const bookingId=String(formData.get("booking_id")??"").trim();
 const rating=Number(formData.get("rating"));
 const reviewText=String(formData.get("review_text")??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(bookingId)||!Number.isInteger(rating)||rating<1||rating>5||reviewText.length>2000)redirect("/account/reviews?error=Enter%20a%20valid%20rating%20and%20review");
 const supabase=await createClient();const {data:claims,error}=await supabase.auth.getClaims();const userId=claims?.claims?.sub;if(error||!userId)redirect("/login");
 const {data:booking}=await supabase.from("bookings").select("id,hotel_id,status").eq("id",bookingId).eq("customer_user_id",userId).eq("status","checked_out").maybeSingle();
 if(!booking)redirect("/account/reviews?error=Only%20your%20completed%20stays%20can%20be%20reviewed");
 const {error:insertError}=await supabase.from("hotel_reviews").insert({booking_id:booking.id,hotel_id:booking.hotel_id,customer_user_id:userId,rating,review_text:reviewText||null,moderation_status:"pending"});
 if(insertError)redirect("/account/reviews?error=Review%20could%20not%20be%20submitted.%20A%20review%20may%20already%20exist%20for%20this%20booking");
 revalidatePath("/account/reviews");revalidatePath("/hotels/"+booking.hotel_id);
 redirect("/account/reviews?submitted=1");
}
