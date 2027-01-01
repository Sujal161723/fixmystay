import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { submitHotelApplication, signOut } from "@/app/actions/auth";

export default async function PartnerApply({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data, error: authError } = await supabase.auth.getClaims();
  if (authError || !data?.claims?.sub) redirect("/partner/login");
  const userId = data.claims.sub;
  const { data: existing } = await supabase.from("hotels").select("id,status,name").eq("owner_user_id", userId).in("status", ["draft","pending_review","approved","suspended"]).limit(1);
  if (existing && existing.length > 0) redirect("/partner/dashboard");

  return <main className="auth-page"><Link className="brand" href="/"><span className="brand-mark">F</span> FIXMY<span>STAY</span></Link><section className="auth-card apply-card"><p className="auth-kicker">PROPERTY ONBOARDING · NAGPUR LAUNCH</p><h1>Tell us about your hotel.</h1><p>Submit your property for review. Your listing will not be public until FIXMYSTAY approves it.</p>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <form action={submitHotelApplication}><label>Hotel / property name<input name="hotel_name" required minLength={3} placeholder="Property name"/></label><label>Contact person<input name="contact_name" required minLength={2} placeholder="Owner or authorized contact"/></label><label>Contact mobile<input name="phone" type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} required placeholder="10-digit mobile number"/></label><label>Full property address<textarea name="address" required minLength={8} rows={3} placeholder="Building, street and landmark"/></label><div className="form-two"><label>Locality<input name="locality" placeholder="e.g. Dharampeth"/></label><label>City<input name="city" required defaultValue="Nagpur"/></label></div><label>PIN code<input name="pincode" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit PIN code"/></label><button type="submit">Submit property for review</button></form><small>Submitting this form creates a pending marketplace application, not an active hotel listing.</small><form action={signOut}><button className="secondary-button" type="submit">Sign out</button></form></section><Link className="back-link" href="/">← Back to FIXMYSTAY</Link></main>;
}
