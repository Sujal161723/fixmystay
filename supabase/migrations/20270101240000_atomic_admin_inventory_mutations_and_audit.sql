create or replace function public.admin_mutate_inventory(
  p_operation text,
  p_hotel_id uuid,
  p_entity_id uuid default null,
  p_payload jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := auth.uid();
  v_entity_id uuid;
  v_category_id uuid;
  v_active boolean;
  v_status text;
  v_count bigint;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id=v_user and ur.role::text='super_admin' and ur.hotel_id is null
  ) then
    raise exception 'Super Admin access required' using errcode='42501';
  end if;
  if p_hotel_id is null or not exists(select 1 from public.hotels h where h.id=p_hotel_id) then
    raise exception 'Hotel not found' using errcode='P0002';
  end if;

  if p_operation='create_category' then
    insert into public.room_categories(hotel_id,name,description,max_guests,active)
    values(p_hotel_id,btrim(p_payload->>'name'),nullif(btrim(coalesce(p_payload->>'description','')),''),(p_payload->>'max_guests')::integer,true)
    returning id into v_entity_id;
  elsif p_operation='update_category' then
    select c.id into v_entity_id from public.room_categories c
    where c.id=p_entity_id and c.hotel_id=p_hotel_id for update;
    if not found then raise exception 'Category not found' using errcode='P0002'; end if;
    v_active=(p_payload->>'active')::boolean;
    if not v_active then
      select count(*) into v_count from public.rooms r
      where r.hotel_id=p_hotel_id and r.room_category_id=v_entity_id and r.active=true;
      if v_count>0 then raise exception 'Deactivate or move active rooms before deactivating this category'; end if;
    end if;
    update public.room_categories
    set name=btrim(p_payload->>'name'),
        description=nullif(btrim(coalesce(p_payload->>'description','')),''),
        max_guests=(p_payload->>'max_guests')::integer,
        active=v_active
    where id=v_entity_id and hotel_id=p_hotel_id;
  elsif p_operation='create_room' then
    v_category_id=(p_payload->>'room_category_id')::uuid;
    if not exists(select 1 from public.room_categories c where c.id=v_category_id and c.hotel_id=p_hotel_id and c.active=true) then
      raise exception 'Choose an active category from this hotel';
    end if;
    insert into public.rooms(hotel_id,room_category_id,room_code,operational_status,active)
    values(p_hotel_id,v_category_id,btrim(p_payload->>'room_code'),'ready'::public.room_status,true)
    returning id into v_entity_id;
  elsif p_operation='update_room' then
    v_category_id=(p_payload->>'room_category_id')::uuid;
    if not exists(select 1 from public.room_categories c where c.id=v_category_id and c.hotel_id=p_hotel_id and c.active=true) then
      raise exception 'Choose an active category from this hotel';
    end if;
    select r.id into v_entity_id from public.rooms r
    where r.id=p_entity_id and r.hotel_id=p_hotel_id for update;
    if not found then raise exception 'Room not found' using errcode='P0002'; end if;
    update public.rooms
    set room_category_id=v_category_id,
        room_code=btrim(p_payload->>'room_code'),
        operational_status=(p_payload->>'operational_status')::public.room_status,
        active=(p_payload->>'active')::boolean
    where id=v_entity_id and hotel_id=p_hotel_id;
  elsif p_operation='create_rate' then
    v_category_id=(p_payload->>'room_category_id')::uuid;
    if not exists(select 1 from public.room_categories c where c.id=v_category_id and c.hotel_id=p_hotel_id and c.active=true) then
      raise exception 'Choose an active category from this hotel';
    end if;
    insert into public.rate_plans(hotel_id,room_category_id,label,duration_minutes,price_paise,currency,active)
    values(p_hotel_id,v_category_id,btrim(p_payload->>'label'),(p_payload->>'duration_minutes')::integer,(p_payload->>'price_paise')::bigint,'INR',true)
    returning id into v_entity_id;
  elsif p_operation='update_rate' then
    v_category_id=(p_payload->>'room_category_id')::uuid;
    if not exists(select 1 from public.room_categories c where c.id=v_category_id and c.hotel_id=p_hotel_id) then
      raise exception 'Choose a category from this hotel';
    end if;
    select rp.id into v_entity_id from public.rate_plans rp
    where rp.id=p_entity_id and rp.hotel_id=p_hotel_id for update;
    if not found then raise exception 'Rate plan not found' using errcode='P0002'; end if;
    update public.rate_plans
    set room_category_id=v_category_id,
        label=btrim(p_payload->>'label'),
        duration_minutes=(p_payload->>'duration_minutes')::integer,
        price_paise=(p_payload->>'price_paise')::bigint,
        active=(p_payload->>'active')::boolean
    where id=v_entity_id and hotel_id=p_hotel_id;
  else
    raise exception 'Unsupported inventory operation' using errcode='22023';
  end if;

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(
    v_user,
    case p_operation
      when 'create_category' then 'room_category_created'
      when 'update_category' then 'room_category_updated'
      when 'create_room' then 'room_created'
      when 'update_room' then 'room_updated'
      when 'create_rate' then 'rate_plan_created'
      else 'rate_plan_updated'
    end,
    'hotel',
    p_hotel_id,
    jsonb_build_object('operation',p_operation,'entity_id',v_entity_id,'payload',p_payload)
  );
  return v_entity_id;
end;
$function$;

revoke all on function public.admin_mutate_inventory(text,uuid,uuid,jsonb) from public,anon;
grant execute on function public.admin_mutate_inventory(text,uuid,uuid,jsonb) to authenticated;
