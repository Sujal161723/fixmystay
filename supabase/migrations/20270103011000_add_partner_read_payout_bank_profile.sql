create or replace function public.partner_get_payout_bank_profile()
returns table(account_holder_name text,bank_name text,ifsc_code text,account_last4 text,beneficiary_reference text,verification_status text,review_note text,updated_at timestamptz)
language plpgsql security definer set search_path=''
as $$
declare v_hotel uuid; v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Authentication required'; end if;
 select h.id into v_hotel from public.hotels h where h.owner_user_id=v_user order by h.created_at desc limit 1;
 if v_hotel is null then select ur.hotel_id into v_hotel from public.user_roles ur where ur.user_id=v_user and ur.role='hotel_owner' limit 1; end if;
 if v_hotel is null then raise exception 'Hotel owner access required'; end if;
 return query select b.account_holder_name,b.bank_name,b.ifsc_code,b.account_last4,b.beneficiary_reference,b.verification_status,b.review_note,b.updated_at from public.hotel_payout_bank_profiles b where b.hotel_id=v_hotel;
end $$;
revoke all on function public.partner_get_payout_bank_profile() from public,anon;
grant execute on function public.partner_get_payout_bank_profile() to authenticated;