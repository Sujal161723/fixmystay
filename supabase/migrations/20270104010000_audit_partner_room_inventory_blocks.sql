-- Add atomic audit records to partner maintenance-block creation and release.
-- Authorization remains enforced inside each SECURITY DEFINER RPC.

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
set search_path=''
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null or not exists (
    select 1 from public.hotels h
    where h.id = p_hotel_id
      and h.status = 'approved'
      and (
        h.owner_user_id = v_user
        or exists (
          select 1 from public.user_roles ur
          where ur.user_id = v_user
            and ur.hotel_id = h.id
            and ur.role in ('hotel_owner','hotel_staff')
        )
      )
  ) then
    raise exception 'Approved partner property access required' using errcode='42501';
  end if;

  if p_room_id is null or p_starts_at is null or p_ends_at is null
     or p_starts_at <= now()
     or p_ends_at <= p_starts_at
     or p_ends_at - p_starts_at > interval '90 days'
     or length(btrim(coalesce(p_reason,''))) not between 3 and 300 then
    raise exception 'Enter a future time range (maximum 90 days) and a reason of 3 to 300 characters' using errcode='22023';
  end if;

  insert into public.room_inventory_blocks(
    hotel_id,room_id,starts_at,ends_at,reason,created_by
  )
  values (
    p_hotel_id,p_room_id,p_starts_at,p_ends_at,btrim(p_reason),v_user
  )
  returning id into v_id;

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values (
    v_user,
    'partner_room_inventory_block_created',
    'room_inventory_block',
    v_id,
    jsonb_build_object(
      'hotel_id',p_hotel_id,
      'room_id',p_room_id,
      'starts_at',p_starts_at,
      'ends_at',p_ends_at,
      'reason',btrim(p_reason)
    )
  );

  return v_id;
exception
  when exclusion_violation then
    raise exception 'This room already has an overlapping booking or maintenance block';
end;
$$;

create or replace function public.partner_release_room_inventory_block(p_block_id uuid)
returns boolean
language plpgsql
security definer
set search_path=''
as $$
declare
  v_user uuid := auth.uid();
  v_hotel_id uuid;
  v_room_id uuid;
  v_updated integer;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;

  update public.room_inventory_blocks b
  set status = 'released',
      released_by = v_user,
      released_at = now()
  where b.id = p_block_id
    and b.status = 'active'
    and exists (
      select 1
      from public.hotels h
      where h.id = b.hotel_id
        and h.status = 'approved'
        and (
          h.owner_user_id = v_user
          or exists (
            select 1 from public.user_roles ur
            where ur.user_id = v_user
              and ur.hotel_id = h.id
              and ur.role in ('hotel_owner','hotel_staff')
          )
        )
    )
  returning b.hotel_id,b.room_id into v_hotel_id,v_room_id;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'Active block not found or approved property access denied' using errcode='42501';
  end if;

  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values (
    v_user,
    'partner_room_inventory_block_released',
    'room_inventory_block',
    p_block_id,
    jsonb_build_object('hotel_id',v_hotel_id,'room_id',v_room_id)
  );

  return true;
end;
$$;

revoke all on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) from public,anon;
grant execute on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) to authenticated;
revoke all on function public.partner_release_room_inventory_block(uuid) from public,anon;
grant execute on function public.partner_release_room_inventory_block(uuid) to authenticated;
