create table if not exists public.booking_cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  customer_user_id uuid not null references auth.users(id) on delete restrict,
  hotel_id uuid not null references public.hotels(id) on delete restrict,
  reason text not null check (char_length(reason) between 5 and 500),
  status text not null default 'requested' check (status in ('requested','under_review','approved_pending_refund','rejected','completed')),
  partner_note text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists booking_cancellation_one_open_request
on public.booking_cancellation_requests(booking_id)
where status in ('requested','under_review','approved_pending_refund');
alter table public.booking_cancellation_requests enable row level security;
revoke all on public.booking_cancellation_requests from anon, authenticated;
grant select, insert, update on public.booking_cancellation_requests to authenticated;

drop policy if exists "Customers can view own cancellation requests" on public.booking_cancellation_requests;
create policy "Customers can view own cancellation requests"
on public.booking_cancellation_requests for select to authenticated
using (customer_user_id = (select auth.uid()));

drop policy if exists "Customers can request own booking cancellation" on public.booking_cancellation_requests;
create policy "Customers can request own booking cancellation"
on public.booking_cancellation_requests for insert to authenticated
with check (
 customer_user_id = (select auth.uid())
 and exists(
  select 1 from public.bookings b
  where b.id = booking_cancellation_requests.booking_id
    and b.customer_user_id = (select auth.uid())
    and b.hotel_id = booking_cancellation_requests.hotel_id
    and b.status in ('confirmed','hold')
 )
);

drop policy if exists "Partner team can view hotel cancellation requests" on public.booking_cancellation_requests;
create policy "Partner team can view hotel cancellation requests"
on public.booking_cancellation_requests for select to authenticated
using (
 exists(select 1 from public.hotels h where h.id=hotel_id and
 (h.owner_user_id=(select auth.uid()) or exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.hotel_id=h.id and ur.role in ('hotel_owner','hotel_staff'))))
);

drop policy if exists "Super admin can view cancellation requests" on public.booking_cancellation_requests;
create policy "Super admin can view cancellation requests"
on public.booking_cancellation_requests for select to authenticated
using (public.is_super_admin());

do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='booking_cancellation_requests') then
  alter publication supabase_realtime add table public.booking_cancellation_requests;
 end if;
end $$;
