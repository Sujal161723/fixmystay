create sequence if not exists public.partner_commission_invoice_seq start 1;
create table if not exists public.platform_tax_invoice_settings(
 id boolean primary key default true check(id),
 supplier_legal_name text,supplier_gstin text,supplier_address text,supplier_state text,supplier_state_code text,
 gst_rate_bps integer,sac_code text,enabled boolean not null default false,
 updated_by uuid references auth.users(id),updated_at timestamptz not null default now(),
 constraint platform_tax_invoice_gstin_check check(supplier_gstin is null or supplier_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
 constraint platform_tax_invoice_state_code_check check(supplier_state_code is null or supplier_state_code ~ '^[0-9]{2}$'),
 constraint platform_tax_invoice_rate_check check(gst_rate_bps is null or gst_rate_bps between 0 and 2800)
);
insert into public.platform_tax_invoice_settings(id,enabled) values(true,false) on conflict(id) do nothing;
create table if not exists public.partner_commission_invoices(
 id uuid primary key default gen_random_uuid(),payout_id uuid not null unique references public.hotel_payouts(id) on delete restrict,
 hotel_id uuid not null references public.hotels(id) on delete restrict,invoice_number text not null unique,
 invoice_date date not null default current_date,supplier_legal_name text not null,supplier_gstin text not null,
 supplier_address text not null,supplier_state text not null,supplier_state_code text not null,
 recipient_legal_name text not null,recipient_gstin text,recipient_address text not null,recipient_state text not null,
 recipient_state_code text not null,sac_code text not null,taxable_value_paise bigint not null check(taxable_value_paise>=0),
 gst_rate_bps integer not null check(gst_rate_bps between 0 and 2800),cgst_paise bigint not null default 0,
 sgst_paise bigint not null default 0,igst_paise bigint not null default 0,total_tax_paise bigint not null default 0,
 invoice_total_paise bigint not null,currency text not null default 'INR',
 status text not null default 'generated' check(status in ('generated','pdf_ready','email_queued','failed')),
 pdf_storage_path text,email_queued_at timestamptz,created_by uuid references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index if not exists partner_commission_invoices_hotel_idx on public.partner_commission_invoices(hotel_id,invoice_date desc);
create table if not exists public.partner_tax_document_audit(
 id uuid primary key default gen_random_uuid(),document_id uuid not null references public.hotel_partner_tax_documents(id) on delete cascade,
 hotel_id uuid not null references public.hotels(id) on delete cascade,actor_user_id uuid references auth.users(id),
 action text not null check(action in ('uploaded','approved','rejected','on_hold','replaced')),note text,created_at timestamptz not null default now()
);
alter table public.partner_commission_invoices enable row level security;
alter table public.platform_tax_invoice_settings enable row level security;
alter table public.partner_tax_document_audit enable row level security;
drop policy if exists partner_commission_invoices_partner_read on public.partner_commission_invoices;
create policy partner_commission_invoices_partner_read on public.partner_commission_invoices for select to authenticated using(private.is_hotel_partner(hotel_id));
drop policy if exists partner_commission_invoices_admin_read on public.partner_commission_invoices;
create policy partner_commission_invoices_admin_read on public.partner_commission_invoices for select to authenticated using(exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null));
drop policy if exists platform_tax_invoice_settings_admin_read on public.platform_tax_invoice_settings;
create policy platform_tax_invoice_settings_admin_read on public.platform_tax_invoice_settings for select to authenticated using(exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null));
drop policy if exists partner_tax_document_audit_partner_read on public.partner_tax_document_audit;
create policy partner_tax_document_audit_partner_read on public.partner_tax_document_audit for select to authenticated using(private.is_hotel_partner(hotel_id));
drop policy if exists partner_tax_document_audit_admin_read on public.partner_tax_document_audit;
create policy partner_tax_document_audit_admin_read on public.partner_tax_document_audit for select to authenticated using(exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null));
revoke all on public.partner_commission_invoices,public.platform_tax_invoice_settings,public.partner_tax_document_audit from anon,authenticated;
grant select on public.partner_commission_invoices,public.platform_tax_invoice_settings,public.partner_tax_document_audit to authenticated;

create or replace function public.admin_update_tax_invoice_settings(p_legal_name text,p_gstin text,p_address text,p_state text,p_state_code text,p_gst_rate_bps integer,p_sac_code text,p_enabled boolean)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501'; end if;
 if p_enabled and (length(trim(coalesce(p_legal_name,'')))<2 or p_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' or length(trim(coalesce(p_address,'')))<8 or length(trim(coalesce(p_state,'')))<2 or p_state_code !~ '^[0-9]{2}$' or p_gst_rate_bps not between 1 and 2800 or length(trim(coalesce(p_sac_code,'')))<4) then raise exception 'Complete valid supplier GST and tax configuration before enabling invoices' using errcode='22023'; end if;
 insert into public.platform_tax_invoice_settings(id,supplier_legal_name,supplier_gstin,supplier_address,supplier_state,supplier_state_code,gst_rate_bps,sac_code,enabled,updated_by,updated_at)
 values(true,nullif(trim(p_legal_name),''),upper(nullif(trim(p_gstin),'')),nullif(trim(p_address),''),nullif(trim(p_state),''),nullif(trim(p_state_code),''),p_gst_rate_bps,nullif(trim(p_sac_code),''),p_enabled,auth.uid(),now())
 on conflict(id) do update set supplier_legal_name=excluded.supplier_legal_name,supplier_gstin=excluded.supplier_gstin,supplier_address=excluded.supplier_address,supplier_state=excluded.supplier_state,supplier_state_code=excluded.supplier_state_code,gst_rate_bps=excluded.gst_rate_bps,sac_code=excluded.sac_code,enabled=excluded.enabled,updated_by=auth.uid(),updated_at=now();
end $$;

create or replace function public.partner_create_commission_invoice(p_payout_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare p public.hotel_payouts%rowtype;t public.hotel_partner_tax_profiles%rowtype;s public.platform_tax_invoice_settings%rowtype;v_id uuid;v_num text;v_cgst bigint:=0;v_sgst bigint:=0;v_igst bigint:=0;v_tax bigint:=0;v_total bigint;v_recipient_code text;
begin
 select * into p from public.hotel_payouts where id=p_payout_id;
 if not found or not private.is_hotel_partner(p.hotel_id) then raise exception 'Payout not found or access denied' using errcode='42501';end if;
 if p.status<>'paid' then raise exception 'Only paid settlements can generate commission invoices' using errcode='22023';end if;
 select * into t from public.hotel_partner_tax_profiles where hotel_id=p.hotel_id and verification_status='approved';
 if not found then raise exception 'Partner tax profile must be approved before invoice generation' using errcode='22023';end if;
 select * into s from public.platform_tax_invoice_settings where id=true and enabled=true;
 if not found then raise exception 'Platform GST invoice settings are not configured by Super Admin' using errcode='22023';end if;
 if exists(select 1 from public.partner_commission_invoices where payout_id=p.id) then select id into v_id from public.partner_commission_invoices where payout_id=p.id;return v_id;end if;
 if t.tax_registration_type in ('registered','composition') and (t.gstin is null or not exists(select 1 from public.hotel_partner_tax_documents d where d.tax_profile_id=t.id and d.document_type='gst_certificate' and d.verification_status='approved')) then raise exception 'Approved GST certificate is required for registered partner' using errcode='22023';end if;
 if not exists(select 1 from public.hotel_partner_tax_documents d where d.tax_profile_id=t.id and d.document_type='pan_card' and d.verification_status='approved') then raise exception 'Approved PAN proof is required' using errcode='22023';end if;
 v_recipient_code:=case when t.gstin is not null then left(t.gstin,2) else case upper(trim(t.state))
 when 'ANDHRA PRADESH' then '37' when 'ARUNACHAL PRADESH' then '12' when 'ASSAM' then '18' when 'BIHAR' then '10' when 'CHHATTISGARH' then '22' when 'GOA' then '30' when 'GUJARAT' then '24' when 'HARYANA' then '06' when 'HIMACHAL PRADESH' then '02' when 'JHARKHAND' then '20' when 'KARNATAKA' then '29' when 'KERALA' then '32' when 'MADHYA PRADESH' then '23' when 'MAHARASHTRA' then '27' when 'MANIPUR' then '14' when 'MEGHALAYA' then '17' when 'MIZORAM' then '15' when 'NAGALAND' then '13' when 'ODISHA' then '21' when 'PUNJAB' then '03' when 'RAJASTHAN' then '08' when 'SIKKIM' then '11' when 'TAMIL NADU' then '33' when 'TELANGANA' then '36' when 'TRIPURA' then '16' when 'UTTAR PRADESH' then '09' when 'UTTARAKHAND' then '05' when 'WEST BENGAL' then '19' when 'DELHI' then '07' when 'JAMMU AND KASHMIR' then '01' when 'LADAKH' then '38' when 'PUDUCHERRY' then '34' else null end end;
 if v_recipient_code is null then raise exception 'Partner state code could not be determined; correct tax profile state before invoicing' using errcode='22023';end if;
 if v_recipient_code=s.supplier_state_code then v_cgst:=round(p.commission_paise::numeric*s.gst_rate_bps/20000)::bigint;v_sgst:=round(p.commission_paise::numeric*s.gst_rate_bps/20000)::bigint;
 else v_igst:=round(p.commission_paise::numeric*s.gst_rate_bps/10000)::bigint;end if;
 v_tax:=v_cgst+v_sgst+v_igst;v_total:=p.commission_paise+v_tax;
 v_num:='FMS-COM-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.partner_commission_invoice_seq')::text,7,'0');
 insert into public.partner_commission_invoices(payout_id,hotel_id,invoice_number,supplier_legal_name,supplier_gstin,supplier_address,supplier_state,supplier_state_code,recipient_legal_name,recipient_gstin,recipient_address,recipient_state,recipient_state_code,sac_code,taxable_value_paise,gst_rate_bps,cgst_paise,sgst_paise,igst_paise,total_tax_paise,invoice_total_paise,created_by)
 values(p.id,p.hotel_id,v_num,s.supplier_legal_name,s.supplier_gstin,s.supplier_address,s.supplier_state,s.supplier_state_code,t.legal_business_name,t.gstin,t.billing_address,t.state,v_recipient_code,s.sac_code,p.commission_paise,s.gst_rate_bps,v_cgst,v_sgst,v_igst,v_tax,v_total,auth.uid()) returning id into v_id;
 return v_id;
end $$;

create or replace function public.partner_get_own_commission_invoice(p_invoice_id uuid)
returns table(id uuid,invoice_number text,invoice_date date,supplier_legal_name text,supplier_gstin text,supplier_address text,supplier_state text,recipient_legal_name text,recipient_gstin text,recipient_address text,recipient_state text,sac_code text,taxable_value_paise bigint,gst_rate_bps integer,cgst_paise bigint,sgst_paise bigint,igst_paise bigint,total_tax_paise bigint,invoice_total_paise bigint,status text,pdf_storage_path text,payout_id uuid)
language sql stable security definer set search_path=''
as $$ select i.id,i.invoice_number,i.invoice_date,i.supplier_legal_name,i.supplier_gstin,i.supplier_address,i.supplier_state,i.recipient_legal_name,i.recipient_gstin,i.recipient_address,i.recipient_state,i.sac_code,i.taxable_value_paise,i.gst_rate_bps,i.cgst_paise,i.sgst_paise,i.igst_paise,i.total_tax_paise,i.invoice_total_paise,i.status,i.pdf_storage_path,i.payout_id from public.partner_commission_invoices i where i.id=p_invoice_id and private.is_hotel_partner(i.hotel_id) $$;

create or replace function public.admin_get_tax_invoice_settings()
returns table(supplier_legal_name text,supplier_gstin text,supplier_address text,supplier_state text,supplier_state_code text,gst_rate_bps integer,sac_code text,enabled boolean)
language sql stable security definer set search_path=''
as $$ select s.supplier_legal_name,s.supplier_gstin,s.supplier_address,s.supplier_state,s.supplier_state_code,s.gst_rate_bps,s.sac_code,s.enabled from public.platform_tax_invoice_settings s where s.id=true and exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null) $$;

create or replace function public.audit_partner_tax_document_changes()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_action text;
begin
 if tg_op='INSERT' then v_action:='uploaded';elsif new.verification_status is distinct from old.verification_status then v_action:=new.verification_status;else return new;end if;
 insert into public.partner_tax_document_audit(document_id,hotel_id,actor_user_id,action,note) values(new.id,new.hotel_id,auth.uid(),v_action,new.review_note);
 return new;
end $$;
drop trigger if exists partner_tax_document_audit_trigger on public.hotel_partner_tax_documents;
create trigger partner_tax_document_audit_trigger after insert or update of verification_status on public.hotel_partner_tax_documents for each row execute function public.audit_partner_tax_document_changes();
create or replace function public.partner_list_own_tax_document_audit()
returns table(id uuid,document_id uuid,action text,note text,created_at timestamptz,document_type text,original_file_name text)
language sql stable security definer set search_path=''
as $$ select a.id,a.document_id,a.action,a.note,a.created_at,d.document_type,d.original_file_name from public.partner_tax_document_audit a join public.hotel_partner_tax_documents d on d.id=a.document_id where private.is_hotel_partner(a.hotel_id) order by a.created_at desc $$;
create or replace function public.admin_list_partner_tax_document_audit()
returns table(id uuid,hotel_name text,document_type text,original_file_name text,action text,note text,actor_user_id uuid,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$ begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 return query select a.id,h.name,d.document_type,d.original_file_name,a.action,a.note,a.actor_user_id,a.created_at from public.partner_tax_document_audit a join public.hotels h on h.id=a.hotel_id join public.hotel_partner_tax_documents d on d.id=a.document_id order by a.created_at desc limit 500;
end $$;
revoke all on function public.admin_update_tax_invoice_settings(text,text,text,text,text,integer,text,boolean) from public,anon;
revoke all on function public.partner_create_commission_invoice(uuid) from public,anon;
revoke all on function public.partner_get_own_commission_invoice(uuid) from public,anon;
revoke all on function public.admin_get_tax_invoice_settings() from public,anon;
revoke all on function public.partner_list_own_tax_document_audit() from public,anon;
revoke all on function public.admin_list_partner_tax_document_audit() from public,anon;
grant execute on function public.admin_update_tax_invoice_settings(text,text,text,text,text,integer,text,boolean) to authenticated;
grant execute on function public.partner_create_commission_invoice(uuid) to authenticated;
grant execute on function public.partner_get_own_commission_invoice(uuid) to authenticated;
grant execute on function public.admin_get_tax_invoice_settings() to authenticated;
grant execute on function public.partner_list_own_tax_document_audit() to authenticated;
grant execute on function public.admin_list_partner_tax_document_audit() to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('partner-invoices','partner-invoices',false,10485760,array['application/pdf'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;