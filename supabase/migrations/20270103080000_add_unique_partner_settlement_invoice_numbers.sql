create sequence if not exists public.hotel_settlement_invoice_seq;
alter table public.hotel_payouts add column if not exists settlement_invoice_number text;
create unique index if not exists hotel_payouts_settlement_invoice_number_uidx
 on public.hotel_payouts(settlement_invoice_number) where settlement_invoice_number is not null;

create or replace function public.assign_hotel_settlement_invoice_number()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.status='paid' and new.settlement_invoice_number is null then
  new.settlement_invoice_number := 'FMS-SET-' ||
   to_char(coalesce(new.paid_at,now()) at time zone 'Asia/Kolkata','YYYY') || '-' ||
   lpad(nextval('public.hotel_settlement_invoice_seq'::regclass)::text,7,'0');
 end if;
 return new;
end $$;
revoke all on function public.assign_hotel_settlement_invoice_number() from public,anon,authenticated;
drop trigger if exists assign_hotel_settlement_invoice_number_trigger on public.hotel_payouts;
create trigger assign_hotel_settlement_invoice_number_trigger
 before insert or update of status on public.hotel_payouts
 for each row execute function public.assign_hotel_settlement_invoice_number();

update public.hotel_payouts
 set settlement_invoice_number = 'FMS-SET-' ||
  to_char(coalesce(paid_at,now()) at time zone 'Asia/Kolkata','YYYY') || '-' ||
  lpad(nextval('public.hotel_settlement_invoice_seq'::regclass)::text,7,'0')
 where status='paid' and settlement_invoice_number is null;

comment on column public.hotel_payouts.settlement_invoice_number is
 'Unique FIXMYSTAY settlement advice reference; not a GST tax invoice number.';