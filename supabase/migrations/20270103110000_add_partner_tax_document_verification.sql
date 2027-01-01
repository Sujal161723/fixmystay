create table if not exists public.hotel_partner_tax_documents (
 id uuid primary key default gen_random_uuid(),
 hotel_id uuid not null references public.hotels(id) on delete cascade,
 tax_profile_id uuid not null references public.hotel_partner_tax_profiles(id) on delete cascade,
 document_type text not null check(document_type in ('gst_certificate','pan_card')),
 storage_path text not null unique,
 original_file_name text not null,
 mime_type text not null check(mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
 file_size_bytes bigint not null check(file_size_bytes>0 and file_size_bytes<=10485760),
 verification_status text not null default 'pending' check(verification_status in ('pending','approved','rejected','on_hold')),
 review_note text,
 uploaded_by uuid not null references auth.users(id),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists hotel_partner_tax_documents_profile_idx on public.hotel_partner_tax_documents(tax_profile_id,created_at desc);
alter table public.hotel_partner_tax_documents enable row level security;
drop policy if exists hotel_partner_tax_documents_partner_read on public.hotel_partner_tax_documents;
create policy hotel_partner_tax_documents_partner_read on public.hotel_partner_tax_documents for select to authenticated using(private.is_hotel_partner(hotel_id));
drop policy if exists hotel_partner_tax_documents_admin_all on public.hotel_partner_tax_documents;
create policy hotel_partner_tax_documents_admin_all on public.hotel_partner_tax_documents for all to authenticated using(exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null)) with check(exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='super_admin' and ur.hotel_id is null));
revoke all on public.hotel_partner_tax_documents from anon,authenticated;
grant select on public.hotel_partner_tax_documents to authenticated;

create or replace function public.partner_list_own_tax_documents()
returns table(id uuid,document_type text,storage_path text,original_file_name text,mime_type text,file_size_bytes bigint,verification_status text,review_note text,created_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select d.id,d.document_type,d.storage_path,d.original_file_name,d.mime_type,d.file_size_bytes,d.verification_status,d.review_note,d.created_at
 from public.hotel_partner_tax_documents d where private.is_hotel_partner(d.hotel_id) order by d.created_at desc
$$;
create or replace function public.admin_list_partner_tax_documents()
returns table(id uuid,hotel_id uuid,hotel_name text,legal_business_name text,gstin text,pan_number text,document_type text,storage_path text,original_file_name text,mime_type text,file_size_bytes bigint,verification_status text,review_note text,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501'; end if;
 return query select d.id,d.hotel_id,h.name,t.legal_business_name,t.gstin,t.pan_number,d.document_type,d.storage_path,d.original_file_name,d.mime_type,d.file_size_bytes,d.verification_status,d.review_note,d.created_at
 from public.hotel_partner_tax_documents d join public.hotels h on h.id=d.hotel_id join public.hotel_partner_tax_profiles t on t.id=d.tax_profile_id order by d.created_at desc;
end $$;
create or replace function public.admin_review_partner_tax_document(p_document_id uuid,p_status text,p_review_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_profile_id uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501'; end if;
 if p_status not in ('approved','rejected','on_hold') then raise exception 'Invalid review status' using errcode='22023'; end if;
 if p_status='rejected' and length(trim(coalesce(p_review_note,'')))<3 then raise exception 'A rejection reason is required' using errcode='22023'; end if;
 update public.hotel_partner_tax_documents set verification_status=p_status,review_note=nullif(trim(coalesce(p_review_note,'')),''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_document_id returning tax_profile_id into v_profile_id;
 if not found then raise exception 'Tax document not found' using errcode='P0002'; end if;
 if p_status='rejected' then update public.hotel_partner_tax_profiles set verification_status='pending',review_note='A tax document was rejected; please upload a replacement.',reviewed_by=null,reviewed_at=null,updated_at=now() where id=v_profile_id; end if;
end $$;
revoke all on function public.partner_list_own_tax_documents() from public,anon;
revoke all on function public.admin_list_partner_tax_documents() from public,anon;
revoke all on function public.admin_review_partner_tax_document(uuid,text,text) from public,anon;
grant execute on function public.partner_list_own_tax_documents() to authenticated;
grant execute on function public.admin_list_partner_tax_documents() to authenticated;
grant execute on function public.admin_review_partner_tax_document(uuid,text,text) to authenticated;