-- Restrict partner maintenance-block reads and mutations to approved properties.
-- Keep ownership checks inside SECURITY DEFINER RPCs; never trust submitted hotel IDs alone.

create or replace function public.partner_list_room_inventory_blocks(
  p_hotel_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
returns table(
  id uuid,
  room_id uuid,
  room_code text,
  starts_at timestamptz,
  ends_at timestamptz,
  reason text,
  status text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  if auth.uid() is null or not exists (
    select 1
    from public.hotels h
    where h.id = p_hotel_id
      and h.status = 'approved'
      and (
        h.owner_user_id = auth.uid()
        or exists (
          select 1
          from public.user_roles ur
          where ur.user_id = auth.uid()
            and ur.hotel_id = h.id
            and ur.role in ('hotel_owner','hotel_staff')
        )
      )
  ) then
    raise exception 'Approved partner property access required' using errcode='42501';
  end if;

  if p_from is null or p_to is null or p_to <= p_from
     or p_to - p_from > interval '120 days' then
    raise exception 'Invalid availability window' using errcode='22023';
  end if;

  return query
  select b.id,b.room_id,r.room_code,b.starts_at,b.ends_at,b.reason,b.status,b.created_at
  from public.room_inventory_blocks b
  join public.rooms r on r.id = b.room_id and r.hotel_id = b.hotel_id
  where b.hotel_id = p_hotel_id
    and b.ends_at > p_from
    and b.starts_at < p_to
  order by b.starts_at;
end;
$$;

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
  v_id uuid;
begin
  if auth.uid() is null or not exists (
    select 1
    from public.hotels h
    where h.id = p_hotel_id
      and h.status = 'approved'
      and (
        h.owner_user_id = auth.uid()
        or exists (
          select 1
          from public.user_roles ur
          where ur.user_id = auth.uid()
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

  -- The table trigger also locks the room and enforces room.hotel_id = p_hotel_id.
  insert into public.room_inventory_blocks(
    hotel_id,room_id,starts_at,ends_at,reason,created_by
  )
  values (
    p_hotel_id,p_room_id,p_starts_at,p_ends_at,btrim(p_reason),auth.uid()
  )
  returning id into v_id;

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
  v_updated integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;

  update public.room_inventory_blocks b
  set status = 'released',
      released_by = auth.uid(),
      released_at = now()
  where b.id = p_block_id
    and b.status = 'active'
    and exists (
      select 1
      from public.hotels h
      where h.id = b.hotel_id
        and h.status = 'approved'
        and (
          h.owner_user_id = auth.uid()
          or exists (
            select 1
            from public.user_roles ur
            where ur.user_id = auth.uid()
              and ur.hotel_id = h.id
              and ur.role in ('hotel_owner','hotel_staff')
          )
        )
    );

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception 'Active block not found or approved property access denied' using errcode='42501';
  end if;

  return true;
end;
$$;

revoke all on function public.partner_list_room_inventory_blocks(uuid,timestamptz,timestamptz) from public,anon;
revoke all on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) from public,anon;
revoke all on function public.partner_release_room_inventory_block(uuid) from public,anon;
grant execute on function public.partner_list_room_inventory_blocks(uuid,timestamptz,timestamptz) to authenticated;
grant execute on function public.partner_create_room_inventory_block(uuid,uuid,timestamptz,timestamptz,text) to authenticated;
grant execute on function public.partner_release_room_inventory_block(uuid) to authenticated;
