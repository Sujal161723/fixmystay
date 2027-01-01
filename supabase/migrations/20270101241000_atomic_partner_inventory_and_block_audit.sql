create or replace function public.partner_create_inventory_item(
  p_operation text,
  p_hotel_id uuid,
  p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_category uuid;
  v_name text;
  v_label text;
  v_guests integer;
  v_duration integer;
  v_price bigint;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if not exists (
    select 1 from public.hotels h
    where h.id=p_hotel_id and h.status='approved'
      and (h.owner_user_id=v_user or exists(
        select 1 from public.user_roles ur
        where ur.user_id=v_user and ur.hotel_id=h.id and ur.role='hotel_owner'
      ))
  ) then raise exception 'Approved hotel owner access required' using errcode='42501'; end if;

  if p_operation='create_category' then
    v_name:=btrim(coalesce(p_payload->>'name',''));
    v_guests:=coalesce((p_payload->>'max_guests')::integer,2);
    if length(v_name) not between 2 and 80 or v_guests not between 1 and 20 then
      raise exception 'Invalid room category details' using errcode='22023';
    end if;
    insert into public.room_categories(hotel_id,name,description,max_guests,amenities,active)
    values(p_hotel_id,v_name,nullif(btrim(coalesce(p_payload->>'description','')),''),v_guests,'{}',true)
    returning id into v_id;
  elsif p_operation='create_room' then
    v_category:=(p_payload->>'room_category_id')::uuid;
    v_name:=btrim(coalesce(p_payload->>'room_code',''));
    if length(v_name) not between 1 and 24 then raise exception 'Invalid room number' using errcode='22023'; end if;
    if not exists(select 1 from public.room_categories c where c.id=v_category and c.hotel_id=p_hotel_id and c.active) then
      raise exception 'Choose an active category from this property' using errcode='22023';
    end if;
    insert into public.rooms(hotel_id,room_category_id,room_code,operational_status,active)
    values(p_hotel_id,v_category,v_name,'ready'::public.room_status,true)
    returning id into v_id;
  elsif p_operation='create_rate' then
    v_category:=(p_payload->>'room_category_id')::uuid;
    v_label:=btrim(coalesce(p_payload->>'label',''));
    v_duration:=(p_payload->>'duration_minutes')::integer;
    v_price:=(p_payload->>'price_paise')::bigint;
    if length(v_label) not between 2 and 100 or v_duration not between 60 and 4320 or v_price<=0 or v_price>100000000 then
      raise exception 'Invalid rate plan details' using errcode='22023';
    end if;
    if not exists(select 1 from public.room_categories c where c.id=v_category and c.hotel_id=p_hotel_id and c.active) then
      raise exception 'Choose an active category from this property' using errcode='22023';
    end if;
    insert into public.rate_plans(hotel_id,room_category_id,label,duration_minutes,price_paise,currency,active)
    values(p_hotel_id,v_category,v_label,v_duration,v_price,'INR',true)
    returning id into v_id;
  else
    raise exception 'Unsupported partner inventory operation' using errcode='22023';
  end if;

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(v_user,'partner_'||p_operation,'hotel',p_hotel_id,jsonb_build_object('created_entity_id',v_id,'payload',p_payload));
  return v_id;
end;
$function$;

create or replace function public.partner_create_room_inventory_block(
  p_hotel_id uuid,
  p_room_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_id uuid; v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(
  select 1 from public.hotels h where h.id=p_hotel_id and h.status='approved'
   and (h.owner_user_id=v_user or exists(select 1 from public.user_roles ur where ur.user_id=v_user and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff')))
 ) then raise exception 'Approved partner property access required' using errcode='42501'; end if;
 if p_room_id is null or not exists(select 1 from public.rooms r where r.id=p_room_id and r.hotel_id=p_hotel_id and r.active) then
  raise exception 'Active room not found in this property' using errcode='22023';
 end if;
 if p_starts_at is null or p_ends_at is null or p_starts_at<=now() or p_ends_at<=p_starts_at or p_ends_at-p_starts_at>interval '90 days' or length(btrim(coalesce(p_reason,''))) not between 3 and 300 then
  raise exception 'Enter a future time range (maximum 90 days) and a reason of 3 to 300 characters' using errcode='22023';
 end if;
 insert into public.room_inventory_blocks(hotel_id,room_id,starts_at,ends_at,reason,created_by)
 values(p_hotel_id,p_room_id,p_starts_at,p_ends_at,btrim(p_reason),v_user) returning id into v_id;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'partner_room_inventory_block_created','room_inventory_block',v_id,jsonb_build_object('hotel_id',p_hotel_id,'room_id',p_room_id,'starts_at',p_starts_at,'ends_at',p_ends_at,'reason',btrim(p_reason)));
 return v_id;
exception when exclusion_violation then
 raise exception 'This room already has an overlapping booking or maintenance block';
end;
$function$;

create or replace function public.partner_release_room_inventory_block(p_block_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare v_updated integer; v_user uuid:=auth.uid(); v_hotel_id uuid; v_room_id uuid;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 update public.room_inventory_blocks b set status='released',released_by=v_user,released_at=now()
 where b.id=p_block_id and b.status='active'
 and exists(select 1 from public.hotels h where h.id=b.hotel_id and h.status='approved'
  and (h.owner_user_id=v_user or exists(select 1 from public.user_roles ur where ur.user_id=v_user and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff'))))
 returning b.hotel_id,b.room_id into v_hotel_id,v_room_id;
 get diagnostics v_updated=row_count;
 if v_updated=0 then raise exception 'Active block not found or approved property access denied' using errcode='42501'; end if;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_user,'partner_room_inventory_block_released','room_inventory_block',p_block_id,jsonb_build_object('hotel_id',v_hotel_id,'room_id',v_room_id));
 return true;
end;
$function$;

revoke all on function public.partner_create_inventory_item(text,uuid,jsonb) from public,anon;
grant execute on function public.partner_create_inventory_item(text,uuid,jsonb) to authenticated;
revoke all on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) from public,anon;
grant execute on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) to authenticated;
revoke all on function public.partner_release_room_inventory_block(uuid) from public,anon;
grant execute on function public.partner_release_room_inventory_block(uuid) to authenticated;
