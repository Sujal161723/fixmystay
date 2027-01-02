create or replace function public.admin_update_hotel_status(
  p_hotel_id uuid,
  p_status text,
  p_review_note text default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid := auth.uid();
  v_old_status public.hotel_status;
  v_note text := left(btrim(coalesce(p_review_note, '')), 1000);
  v_hotel public.hotels%rowtype;
begin
  if v_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = v_user and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  if p_status not in ('draft', 'pending_review', 'approved', 'rejected', 'suspended') then
    raise exception 'Invalid hotel status' using errcode = '22023';
  end if;
  if p_status = 'rejected' and length(v_note) < 5 then
    raise exception 'A rejection reason of at least 5 characters is required' using errcode = '22023';
  end if;

  select h.* into v_hotel
  from public.hotels h
  where h.id = p_hotel_id
  for update;
  if not found then
    raise exception 'Hotel not found' using errcode = 'P0002';
  end if;
  v_old_status := v_hotel.status;

  if p_status = 'approved' then
    if nullif(btrim(v_hotel.name), '') is null
       or nullif(btrim(v_hotel.address), '') is null
       or nullif(btrim(v_hotel.city), '') is null
       or nullif(btrim(coalesce(v_hotel.description, '')), '') is null then
      raise exception 'Complete the property profile before approval' using errcode = '22023';
    end if;

    if exists (
      select required.document_type
      from (values ('business_registration'), ('owner_identity'), ('address_proof')) as required(document_type)
      where not exists (
        select 1
        from public.hotel_kyc_documents d
        where d.hotel_id = p_hotel_id
          and d.document_type::text = required.document_type
          and d.verification_status::text = 'approved'
          and not exists (
            select 1
            from public.hotel_kyc_documents newer
            where newer.hotel_id = d.hotel_id
              and newer.document_type = d.document_type
              and (newer.created_at, newer.id) > (d.created_at, d.id)
          )
      )
    ) then
      raise exception 'Approve the latest business registration, owner identity and address proof documents before activation' using errcode = '22023';
    end if;

    if not exists (select 1 from public.room_categories c where c.hotel_id = p_hotel_id and c.active)
       or not exists (select 1 from public.rooms r where r.hotel_id = p_hotel_id and r.active and r.room_category_id is not null)
       or not exists (select 1 from public.rate_plans rp where rp.hotel_id = p_hotel_id and rp.active)
       or not exists (select 1 from public.hotel_photos hp where hp.hotel_id = p_hotel_id) then
      raise exception 'Approval requires an active room category, categorized active room, active rate plan and property photo' using errcode = '22023';
    end if;
  end if;

  update public.hotels
  set status = p_status::public.hotel_status,
      verified_at = case when p_status = 'approved' then now() else verified_at end,
      partner_review_note = case when p_status = 'rejected' then v_note else null end
  where id = p_hotel_id;

  insert into public.admin_audit_logs(actor_user_id, action, entity_type, entity_id, details)
  values (
    v_user, 'hotel_status_changed', 'hotel', p_hotel_id,
    jsonb_build_object('previous_status', v_old_status::text, 'status', p_status, 'review_note', nullif(v_note, ''))
  );
end;
$function$;

revoke all on function public.admin_update_hotel_status(uuid, text, text) from public, anon;
grant execute on function public.admin_update_hotel_status(uuid, text, text) to authenticated;
