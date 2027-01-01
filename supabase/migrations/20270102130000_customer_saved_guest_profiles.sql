create table if not exists public.customer_saved_guests (
 id uuid primary key default gen_random_uuid(),
 customer_user_id uuid not null references auth.users(id) on delete cascade,
 full_name text not null check (char_length(full_name) between 2 and 80),
 phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
 is_default boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists customer_saved_guests_owner_idx on public.customer_saved_guests(customer_user_id,created_at desc);
create unique index if not exists customer_saved_guests_one_default_idx on public.customer_saved_guests(customer_user_id) where is_default;
alter table public.customer_saved_guests enable row level security;
create policy "Customers manage own saved guests"
on public.customer_saved_guests for all to authenticated
using (customer_user_id=(select auth.uid()))
with check (customer_user_id=(select auth.uid()));
