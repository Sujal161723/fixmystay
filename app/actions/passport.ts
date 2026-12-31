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
