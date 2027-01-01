create or replace function public.admin_review_partner_tax_profile(p_profile_id uuid,p_status text,p_review_note text default null)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 if p_status not in ('approved','rejected','on_hold') then raise exception 'Invalid review status' using errcode='22023'; end if;
 if p_status='rejected' and length(trim(coalesce(p_review_note,'')))<3 then raise exception 'A rejection reason is required' using errcode='22023'; end if;
 update public.hotel_partner_tax_profiles set verification_status=p_status,review_note=nullif(trim(coalesce(p_review_note,'')),''),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now() where id=p_profile_id;
 if not found then raise exception 'Tax profile not found' using errcode='P0002'; end if;
end $$;
revoke all on function public.admin_review_partner_tax_profile(uuid,text,text) from public,anon;
grant execute on function public.admin_review_partner_tax_profile(uuid,text,text) to authenticated;