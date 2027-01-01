create or replace function public.audit_partner_tax_document_changes()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_action text;
begin
 if tg_op='INSERT' then
  if exists(select 1 from public.hotel_partner_tax_documents d where d.hotel_id=new.hotel_id and d.document_type=new.document_type and d.id<>new.id) then v_action:='replaced';else v_action:='uploaded';end if;
 elsif new.verification_status is distinct from old.verification_status then v_action:=new.verification_status;
 else return new; end if;
 insert into public.partner_tax_document_audit(document_id,hotel_id,actor_user_id,action,note) values(new.id,new.hotel_id,auth.uid(),v_action,new.review_note);
 return new;
end $$;