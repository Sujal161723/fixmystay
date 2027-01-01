create or replace function public.partner_update_room_category_amenities(
  p_hotel_id uuid,
  p_category_id uuid,
  p_amenities text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_user uuid:=auth.uid(); v_amenities text[];
begin
 if v_user is null or not exists(
  select 1 from public.hotels h where h.id=p_hotel_id and h.status='approved'
   and (h.owner_user_id=v_user or exists(select 1 from public.user_roles ur where ur.user_id=v_user and ur.hotel_id=h.id and ur.role='hotel_owner'))
 ) then raise exception 'Approved hotel owner access required' using errcode='42501'; end if;
 if p_amenities is null or cardinality(p_amenities)>30 then raise exception 'Invalid amenities list' using errcode='22023'; end if;
 select coalesce(array_agg(distinct btrim(u.value)) filter(where btrim(u.value)<>''),'{}'::text[])
 into v_amenities from unnest(p_amenities) as u(value);
 if exists(select 1 from unnest(v_amenities) as a(value) where length(a.value)>60) then raise exception 'Amenity labels must be 60 characters or fewer' using errcode='22023'; end if;
 update public.room_categories c set amenities=v_amenities
 where c.id=p_category_id and c.hotel_id=p_hotel_id;
 if not found then raise exception 'Room category not found' using errcode='P0002'; end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'partner_room_category_amenities_updated','room_category',p_category_id,jsonb_build_object('hotel_id',p_hotel_id,'amenities',v_amenities));
end;
$function$;
revoke all on function public.partner_update_room_category_amenities(uuid,uuid,text[]) from public,anon;
grant execute on function public.partner_update_room_category_amenities(uuid,uuid,text[]) to authenticated;
