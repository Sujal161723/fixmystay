import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/actions/auth";
import { reviewKycDocument } from "@/app/actions/admin-kyc";

type KycRow = {
  id: string;
  hotel_id: string;
  document_type: string;
  storage_path: string;
  document_label: string | null;
  verification_status: string;
  review_note: string | null;
  created_at: string;
  hotels: { name: string; city: string } | null;
  signed_url?: string | null;
  is_latest?: boolean;
};

export default async function AdminKyc({ searchParams }: { searchParams: Promise<{ error?: string; updated?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/admin/login");
  const { data: role } = await supabase.from("user_roles").select("user_id").eq("user_id", userId).eq("role", "super_admin").is("hotel_id", null).maybeSingle();
  if (!role) redirect("/admin/login?error=Super%20Admin%20access%20required");

  const { data, error } = await supabase
    .from("hotel_kyc_documents")
    .select("id,hotel_id,document_type,storage_path,document_label,verification_status,review_note,created_at,hotels(name,city)")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(300);
  const rows = await Promise.all(((data ?? []) as unknown as KycRow[]).map(async row => {
    const { data: signed, error: signError } = await supabase.storage.from("hotel-kyc").createSignedUrl(row.storage_path, 300);
    return { ...row, signed_url: signError ? null : signed?.signedUrl ?? null };
  }));
  const latestKeys = new Set<string>();
  const reviewRows = rows.map(row => {
    const key = `${row.hotel_id}:${row.document_type}`;
    const is_latest = !latestKeys.has(key);
    latestKeys.add(key);
    return { ...row, is_latest };
  });
  return <main className="partner-shell">
    <header className="partner-header"><Link className="brand" href="/">FIXMY<span>STAY</span></Link><div><span className="partner-chip">KYC REVIEW</span><form action={signOut}><button className="partner-signout">Sign out</button></form></div></header>
    <div className="partner-content">
      <div className="partner-heading"><div><p className="auth-kicker">SUPER ADMIN · COMPLIANCE</p><h1>Hotel KYC review</h1><p>Review submitted property documents and record an explicit decision.</p></div><Link className="text-link" href="/admin/control-center">← Control center</Link></div>
      {params.error && <p className="auth-error">{params.error}</p>}{params.updated && <p className="auth-success">KYC decision saved.</p>}
      {error && <section className="partner-panel" role="alert"><h2>KYC data unavailable</h2><p>{error.message}. Confirm the Super Admin control-plane migration is deployed.</p></section>}
      <section className="partner-panel"><div className="panel-heading"><h2>{reviewRows.length} submitted documents</h2><p>Private documents open through short-lived signed links. Access is restricted to Super Admin reviewers.</p></div>
        {reviewRows.length ? <div className="partner-list">{reviewRows.map(row=><article className="partner-list-row" key={row.id} style={{alignItems:"flex-start"}}><div style={{flex:1,minWidth:220}}><strong>{row.hotels?.name ?? "Property"} · {row.hotels?.city ?? "Unknown city"}</strong><small>{row.document_label || row.document_type.replace(/_/g," ")} · submitted {new Date(row.created_at).toLocaleDateString("en-IN")}</small><small>Document: {row.storage_path.split("/").pop()}</small>{row.signed_url ? <a className="text-link" href={row.signed_url} target="_blank" rel="noreferrer">Open private document ↗</a> : <small>Private document unavailable. Verify the file exists in the hotel-kyc bucket and its storage path is correct.</small>}{row.review_note && <small>Previous note: {row.review_note}</small>}</div><div style={{display:"grid",gap:8,minWidth:220}}><span className="status-pill">{row.is_latest ? row.verification_status : "superseded"}</span>{!row.is_latest && row.verification_status === "pending" && <small>This upload has been replaced. Review the latest version instead.</small>}{row.is_latest && row.verification_status === "pending" && <form className="partner-form" action={reviewKycDocument}><input type="hidden" name="document_id" value={row.id}/><label>Review note<input name="review_note" placeholder="Reason or internal note"/></label><div className="form-two"><button name="status" value="approved">Approve</button><button name="status" value="on_hold">Hold</button></div><button name="status" value="rejected">Reject with reason</button></form>}</div></article>)}</div> : !error && <p className="empty-note">No KYC documents have been submitted.</p>}
      </section>
    </div>
  </main>;
}
