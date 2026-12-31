"use server";
import { createHash, randomBytes } from "crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function issueStayPassportQr(formData: FormData) {
  const bookingId=String(formData.get("booking_id")??"").trim();
  if(!/^[0-9a-f-]{36}$/i.test(bookingId)) redirect("/account?error=Invalid%20booking");
  const supabase=await createClient();
  const {data:claims,error:authError}=await supabase.auth.getClaims();
  if(authError||!claims?.claims?.sub) redirect("/login");
  const token=randomBytes(32).toString("hex");
  const tokenHash=createHash("sha256").update(token).digest("hex");
  const {error}=await supabase.rpc("customer_issue_passport_token",{p_booking_id:bookingId,p_token_hash:tokenHash});
  if(error) redirect("/account?error="+encodeURIComponent(error.message));
  redirect(`/account/bookings/${bookingId}?qr=${token}`);
}

export async function requestBookingCancellation(formData: FormData) {
  const bookingId=String(formData.get("booking_id")??"").trim();
  const reason=String(formData.get("reason")??"").trim();
  if(!/^[0-9a-f-]{36}$/i.test(bookingId)||reason.length<5||reason.length>500) {
    redirect("/account?error=Enter%20a%20valid%20cancellation%20reason");
  }
  const supabase=await createClient();
  const {data:claims,error:authError}=await supabase.auth.getClaims();
  const userId=claims?.claims?.sub;
  if(authError||!userId) redirect("/login");
  const {data:booking}=await supabase.from("bookings")
    .select("id,hotel_id,status").eq("id",bookingId).eq("customer_user_id",userId).maybeSingle();
  if(!booking||!["hold","confirmed"].includes(booking.status)) {
    redirect(`/account/bookings/${bookingId}?error=This%20booking%20cannot%20be%20cancelled%20from%20the%20customer%20portal`);
  }
  const {error}=await supabase.from("booking_cancellation_requests").insert({
    booking_id:booking.id,customer_user_id:userId,hotel_id:booking.hotel_id,reason,status:"requested"
  });
  if(error) {
    const message=error.code==="23505"?"A cancellation request is already open for this booking.": "Could not submit cancellation request. Please contact support.";
    redirect(`/account/bookings/${bookingId}?error=`+encodeURIComponent(message));
  }
  redirect(`/account/bookings/${bookingId}?cancel_requested=1`);
}
