create or replace function public.admin_list_partner_tax_document_audit()
returns table(id uuid,hotel_name text,document_type text,original_file_name text,action text,note text,actor_user_id uuid,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 return query select a.id,h.name,d.document_type,d.original_file_name,a.action,a.note,a.actor_user_id,a.created_at from public.partner_tax_document_audit a join public.hotels h on h.id=a.hotel_id join public.hotel_partner_tax_documents d on d.id=a.document_id order by a.created_at desc limit 500;
end $$;
revoke all on function public.admin_list_partner_tax_document_audit() from public,anon;
grant execute on function public.admin_list_partner_tax_document_audit() to authenticated;