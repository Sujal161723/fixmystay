create or replace function public.admin_list_partner_onboarding_status_events(p_hotel_id uuid default null)
returns table(id uuid,hotel_id uuid,hotel_name text,owner_name text,from_status text,to_status text,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='super_admin' and r.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 return query select e.id,e.hotel_id,h.name,coalesce(p.display_name,'Partner'),e.from_status,e.to_status,e.created_at
 from public.partner_onboarding_status_events e join public.hotels h on h.id=e.hotel_id left join public.profiles p on p.id=e.owner_user_id
 where p_hotel_id is null or e.hotel_id=p_hotel_id order by e.created_at desc limit 200;
end $$;
revoke all on function public.admin_list_partner_onboarding_status_events(uuid) from public,anon;
grant execute on function public.admin_list_partner_onboarding_status_events(uuid) to authenticated;