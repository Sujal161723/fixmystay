-- Ensure the database go-live guard evaluates the latest uploaded version of each mandatory KYC document.
-- An older approved upload must not override a newer pending or rejected replacement.

create or replace function public.guard_hotel_go_live_readiness()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_missing text[] := '{}'::text[];
  v_doc_status text;
  v_document_type text;
begin
  if new.status = 'approved' and old.status is distinct from new.status then
    if length(btrim(coalesce(new.name, ''))) < 3 then
      v_missing := array_append(v_missing, 'Property name');
    end if;
    if length(btrim(coalesce(new.address, ''))) < 8 then
      v_missing := array_append(v_missing, 'Complete property address');
    end if;
    if length(btrim(coalesce(new.city, ''))) < 2 then
      v_missing := array_append(v_missing, 'City');
    end if;
    if length(btrim(coalesce(new.description, ''))) < 10 then
      v_missing := array_append(v_missing, 'Property description');
    end if;

    foreach v_document_type in array array['business_registration', 'owner_identity', 'address_proof']
    loop
      select d.verification_status
        into v_doc_status
        from public.hotel_kyc_documents d
       where d.hotel_id = new.id
         and d.document_type = v_document_type
       order by d.created_at desc, d.id desc
       limit 1;

      if v_doc_status is distinct from 'approved' then
        v_missing := array_append(
          v_missing,
          case v_document_type
            when 'business_registration' then 'Latest business registration approval'
            when 'owner_identity' then 'Latest owner identity approval'
            else 'Latest property address proof approval'
          end
        );
      end if;
    end loop;

    if not exists(select 1 from public.room_categories c where c.hotel_id = new.id and c.active) then
      v_missing := array_append(v_missing, 'Active room category');
    end if;
    if not exists(
      select 1
        from public.rooms r
        join public.room_categories c on c.id = r.room_category_id
                                   and c.hotel_id = r.hotel_id
                                   and c.active
       where r.hotel_id = new.id and r.active
    ) then
      v_missing := array_append(v_missing, 'Active room linked to an active category');
    end if;
    if not exists(
      select 1
        from public.rate_plans rp
        join public.room_categories c on c.id = rp.room_category_id
                                   and c.hotel_id = rp.hotel_id
                                   and c.active
       where rp.hotel_id = new.id and rp.active and rp.price_paise > 0
    ) then
      v_missing := array_append(v_missing, 'Active priced rate plan');
    end if;
    if not exists(select 1 from public.hotel_photos p where p.hotel_id = new.id) then
      v_missing := array_append(v_missing, 'At least one property photo');
    end if;

    if cardinality(v_missing) > 0 then
      raise exception 'Property cannot go live. Complete: %', array_to_string(v_missing, ', ')
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;
