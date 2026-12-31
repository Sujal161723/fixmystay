-- Refuse ambiguous phone matches rather than assigning an arbitrary account.
create or replace function public.admin_transfer_hotel_owner(p_hotel_id uuid, p_partner_phone text)
returns text language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_actor uuid := auth.uid(); v_new_owner uuid; v_old_owner uuid; v_name text; v_matches integer;
begin
 if not public.is_super_admin() then raise exception 'Super Admin access required'; end if;
 if p_partner_phone !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit partner mobile number'; end if;
 select count(*) into v_matches from public.profiles p join auth.users u on u.id=p.id
 where p.phone=p_partner_phone and u.email_confirmed_at is not null and u.deleted_at is null;
 if v_matches=0 then raise exception 'No email-verified FIXMYSTAY account found for this mobile number'; end if;
 if v_matches>1 then raise exception 'This mobile number matches multiple accounts. Resolve duplicate profiles before assignment'; end if;
 select p.id,p.display_name into v_new_owner,v_name from public.profiles p join auth.users u on u.id=p.id
 where p.phone=p_partner_phone and u.email_confirmed_at is not null and u.deleted_at is null;
 if v_new_owner=v_actor then raise exception 'Super Admin cannot assign themselves as hotel partner'; end if;
 select owner_user_id into v_old_owner from public.hotels where id=p_hotel_id for update;
 if v_old_owner is null then raise exception 'Hotel not found'; end if;
 if exists(select 1 from public.user_roles where user_id=v_new_owner and role='super_admin'::public.app_role and hotel_id is null) then raise exception 'Super Admin cannot be assigned as hotel partner'; end if;
 update public.hotels set owner_user_id=v_new_owner,updated_at=now() where id=p_hotel_id;
 if v_old_owner is not null and v_old_owner<>v_new_owner then
  delete from public.user_roles where user_id=v_old_owner and hotel_id=p_hotel_id and role='hotel_owner'::public.app_role;
 end if;
 insert into public.user_roles(user_id,role,hotel_id) values(v_new_owner,'hotel_owner'::public.app_role,p_hotel_id)
 on conflict (user_id,role,hotel_id) do nothing;
 insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(v_actor,'hotel_owner_transferred','hotel',p_hotel_id,jsonb_build_object('new_owner_user_id',v_new_owner,'previous_owner_user_id',v_old_owner));
 return coalesce(v_name,'Verified partner');
end; $$;
revoke all on function public.admin_transfer_hotel_owner(uuid,text) from public;
grant execute on function public.admin_transfer_hotel_owner(uuid,text) to authenticated;
