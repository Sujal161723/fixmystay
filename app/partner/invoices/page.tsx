import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PartnerWorkspaceShell } from "@/components/partner/partner-workspace-shell";

const money = (paise: number | string | null) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(paise ?? 0) / 100);
type InvoiceRow = { id:string; invoice_number:string; invoice_date:string; taxable_value_paise:number|string; total_tax_paise:number|string; invoice_total_paise:number|string; status:string; pdf_storage_path:string|null };

export default async function PartnerInvoices() {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (authError || !userId) redirect("/partner/login");
  const { data: owned } = await supabase.from("hotels").select("id,name,status").eq("owner_user_id",userId).order("created_at",{ascending:false}).limit(1);
  let hotel = owned?.[0] ?? null;
  if (!hotel) {
    const { data: roles } = await supabase.from("user_roles").select("hotel_id").eq("user_id",userId).in("role",["hotel_owner","hotel_staff"]).limit(1);
    if (roles?.[0]?.hotel_id) {
      const { data } = await supabase.from("hotels").select("id,name,status").eq("id",roles[0].hotel_id).maybeSingle();
      hotel = data;
    }
  }
  if (!hotel) redirect("/partner/apply");
  const { data, error } = await supabase.from("partner_commission_invoices")
    .select("id,invoice_number,invoice_date,taxable_value_paise,total_tax_paise,invoice_total_paise,status,pdf_storage_path")
    .eq("hotel_id",hotel.id).order("invoice_date",{ascending:false}).order("created_at",{ascending:false}).limit(200);
  const invoices = (data ?? []) as InvoiceRow[];
  const rows = await Promise.all(invoices.map(async invoice => {
    if (!invoice.pdf_storage_path) return {...invoice,pdf_url:null as string|null};
    const {data:signed,error:signedError}=await supabase.storage.from("partner-invoices").createSignedUrl(invoice.pdf_storage_path,300);
    return {...invoice,pdf_url:signedError?null:signed?.signedUrl??null};
  }));
  return <PartnerWorkspaceShell active="/partner/invoices" hotelName={hotel.name} hotelStatus={hotel.status}>
    <div className="partner-heading"><div><p className="auth-kicker">PARTNER FINANCE · GST DOCUMENTS</p><h1>Commission invoices</h1><p>Tax invoices issued against paid property settlements, with refund-linked credit notes.</p></div><Link className="text-link" href="/partner/payouts">View payout statements</Link></div>
    {error && <p className="auth-error">Invoice records could not be loaded. Check partner access or refresh.</p>}
    <section className="partner-metrics">
      <article><strong>{rows.length}</strong><span>Total invoices</span></article>
      <article><strong>{rows.filter(row=>row.status==="pdf_ready").length}</strong><span>PDF ready</span></article>
      <article><strong>{money(rows.reduce((sum,row)=>sum+Number(row.invoice_total_paise),0))}</strong><span>Total invoiced</span></article>
      <article><strong>{rows.filter(row=>row.status==="failed").length}</strong><span>Generation exceptions</span></article>
    </section>
    <section className="partner-panel"><div className="panel-heading"><h2>Issued invoices</h2><p>Only invoices belonging to this property are listed. PDF links are short-lived and generated for the signed-in partner.</p></div>
      <div className="partner-list">{rows.map(row=><article className="partner-list-row" key={row.id}>
        <div><strong>{row.invoice_number}</strong><small>Issued {new Date(row.invoice_date+"T00:00:00").toLocaleDateString("en-IN")}</small><small>Taxable value {money(row.taxable_value_paise)} · GST {money(row.total_tax_paise)}</small><small>Invoice total {money(row.invoice_total_paise)}</small><span className="booking-status booking-confirmed">{row.status.replace(/_/g," ")}</span></div>
        <div className="booking-ops"><Link className="text-link" href={"/partner/invoices/"+row.id}>View invoice & credit notes</Link>{row.pdf_url&&<a className="text-link" href={row.pdf_url} target="_blank" rel="noreferrer">Download PDF</a>}</div>
      </article>)}{!rows.length&&!error&&<p className="empty-note">No commission invoices have been issued for this property yet. Invoices become available after finance issues a settlement invoice.</p>}</div>
    </section>
  </PartnerWorkspaceShell>;
}
