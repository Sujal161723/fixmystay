-- FIXMYSTAY Super Admin control plane: additive schema, scoped RLS, and finance ledgers.
-- City-scoped field executives inherit scope from user_roles.city. No client can grant roles.

create table if not exists public.hotel_kyc_documents (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  document_type text not null check (document_type in ('gst','pan','property_ownership','bank_proof','property_photo','identity','other')),
  storage_path text not null,
  document_label text,
  verification_status text not null default 'pending' check (verification_status in ('pending','approved','rejected','on_hold')),
  review_note text,
  uploaded_by uuid references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hotel_kyc_documents_hotel_status_idx on public.hotel_kyc_documents(hotel_id,verification_status);

create table if not exists public.hotel_commercial_terms (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null unique references public.hotels(id) on delete cascade,
  plan_type text not null default 'commission' check (plan_type in ('commission','subscription')),
  commission_bps integer not null default 1200 check (commission_bps between 0 and 10000),
  monthly_subscription_paise bigint not null default 0 check (monthly_subscription_paise >= 0),
  convenience_fee_bps integer not null default 0 check (convenience_fee_bps between 0 and 10000),
  effective_from date not null default current_date,
  effective_until date,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  check (effective_until is null or effective_until >= effective_from),
  check ((plan_type = 'commission') or commission_bps = 0)
);

create table if not exists public.hotel_featured_slots (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  amount_paise bigint not null default 0 check (amount_paise >= 0),
  status text not null default 'scheduled' check (status in ('scheduled','active','expired','cancelled')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (expires_at > starts_at)
);
create index if not exists hotel_featured_slots_active_idx on public.hotel_featured_slots(status,starts_at,expires_at);

create table if not exists public.hotel_payouts (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id),
  period_start date not null,
  period_end date not null,
  gross_booking_paise bigint not null default 0 check (gross_booking_paise >= 0),
  commission_paise bigint not null default 0 check (commission_paise >= 0),
  tds_paise bigint not null default 0 check (tds_paise >= 0),
  refund_paise bigint not null default 0 check (refund_paise >= 0),
  adjustment_paise bigint not null default 0,
  net_payable_paise bigint generated always as (gross_booking_paise - commission_paise - tds_paise - refund_paise + adjustment_paise) stored,
  status text not null default 'draft' check (status in ('draft','approved','processing','paid','failed','on_hold')),
  utr_reference text,
  paid_at timestamptz,
  paid_by uuid references auth.users(id),
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(hotel_id,period_start,period_end),
  check (period_end >= period_start),
  check (status <> 'paid' or (utr_reference is not null and paid_at is not null))
);
create index if not exists hotel_payouts_hotel_status_idx on public.hotel_payouts(hotel_id,status,period_end desc);

create table if not exists public.hotel_payout_items (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references public.hotel_payouts(id) on delete cascade,
  booking_id uuid not null references public.bookings(id),
  gross_paise bigint not null check (gross_paise >= 0),
  commission_paise bigint not null check (commission_paise >= 0),
  tds_paise bigint not null default 0 check (tds_paise >= 0),
  refund_paise bigint not null default 0 check (refund_paise >= 0),
  created_at timestamptz not null default now(),
  unique(payout_id,booking_id)
);

create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code)),
  discount_type text not null check (discount_type in ('percentage','fixed')),
  discount_value integer not null check (discount_value > 0),
  min_booking_paise bigint not null default 0 check (min_booking_paise >= 0),
  max_discount_paise bigint,
  usage_limit integer,
  usage_count integer not null default 0 check (usage_count >= 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (usage_limit is null or usage_limit > 0),
  check (expires_at is null or expires_at > starts_at),
  check (discount_type <> 'percentage' or discount_value <= 100)
);

create table if not exists public.customer_account_flags (
  user_id uuid primary key references auth.users(id) on delete cascade,
  blocked boolean not null default false,
  reason text,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.hotel_reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id),
  hotel_id uuid not null references public.hotels(id),
  customer_user_id uuid not null references auth.users(id),
  rating smallint not null check (rating between 1 and 5),
  review_text text,
  moderation_status text not null default 'pending' check (moderation_status in ('pending','approved','hidden','rejected')),
  moderated_by uuid references auth.users(id),
  moderated_at timestamptz,
  moderation_note text,
  created_at timestamptz not null default now()
);
create index if not exists hotel_reviews_hotel_status_idx on public.hotel_reviews(hotel_id,moderation_status,created_at desc);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique,
  customer_user_id uuid references auth.users(id),
  hotel_id uuid references public.hotels(id),
  booking_id uuid references public.bookings(id),
  category text not null default 'general',
  subject text not null,
  description text not null,
  status text not null default 'open' check (status in ('open','in_progress','waiting_customer','resolved','closed')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  assigned_to uuid references auth.users(id),
  resolution_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_queue_idx on public.support_tickets(status,priority,created_at);

create table if not exists public.cms_blocks (
  id uuid primary key default gen_random_uuid(),
  block_key text not null unique,
  block_type text not null check (block_type in ('banner','offer','featured_city','announcement')),
  title text not null,
  payload jsonb not null default '{}'::jsonb,
  starts_at timestamptz,
  expires_at timestamptz,
  active boolean not null default false,
  sort_order integer not null default 0,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  check (expires_at is null or starts_at is null or expires_at > starts_at)
);

create table if not exists public.platform_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  description text,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.hotel_kyc_documents enable row level security;
alter table public.hotel_commercial_terms enable row level security;
alter table public.hotel_featured_slots enable row level security;
alter table public.hotel_payouts enable row level security;
alter table public.hotel_payout_items enable row level security;
alter table public.promo_codes enable row level security;
alter table public.customer_account_flags enable row level security;
alter table public.hotel_reviews enable row level security;
alter table public.support_tickets enable row level security;
alter table public.cms_blocks enable row level security;
alter table public.platform_settings enable row level security;

-- Super Admin is global. Staff permissions are narrow and city/hotel scoped.
create policy "super admins manage KYC" on public.hotel_kyc_documents for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "field executives upload scoped KYC" on public.hotel_kyc_documents for insert to authenticated
with check (uploaded_by=(select auth.uid()) and exists(select 1 from public.user_roles ur join public.hotels h on h.id=hotel_kyc_documents.hotel_id where ur.user_id=(select auth.uid()) and ur.role::text='field_executive' and ur.city is not null and lower(ur.city)=lower(h.city)));
create policy "field executives view own KYC uploads" on public.hotel_kyc_documents for select to authenticated
using (uploaded_by=(select auth.uid()) and exists(select 1 from public.user_roles ur join public.hotels h on h.id=hotel_kyc_documents.hotel_id where ur.user_id=(select auth.uid()) and ur.role::text='field_executive' and ur.city is not null and lower(ur.city)=lower(h.city)));

create policy "super admins manage commercial terms" on public.hotel_commercial_terms for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "super admins manage featured slots" on public.hotel_featured_slots for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));

create policy "super admins manage payouts" on public.hotel_payouts for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "finance managers read payouts" on public.hotel_payouts for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='finance_manager'));
create policy "finance managers update payouts" on public.hotel_payouts for update to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='finance_manager'))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='finance_manager'));
create policy "super admins manage payout items" on public.hotel_payout_items for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "finance managers read payout items" on public.hotel_payout_items for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='finance_manager'));

create policy "super admins manage promos" on public.promo_codes for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "super admins manage customer flags" on public.customer_account_flags for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "support agents read customer flags" on public.customer_account_flags for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent'));
create policy "support agents create customer flags" on public.customer_account_flags for insert to authenticated
with check (
  blocked = false
  and exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent')
);
create policy "support agents update customer flags" on public.customer_account_flags for update to authenticated
using (
  blocked = false
  and exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent')
)
with check (
  blocked = false
  and exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent')
);

create policy "super admins moderate reviews" on public.hotel_reviews for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "support agents view reviews" on public.hotel_reviews for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent'));

create policy "super admins manage tickets" on public.support_tickets for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));
create policy "support agents read tickets" on public.support_tickets for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent'));
create policy "support agents create tickets" on public.support_tickets for insert to authenticated
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent'));
create policy "support agents update tickets" on public.support_tickets for update to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent'))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent'));

create policy "public reads active CMS" on public.cms_blocks for select to anon,authenticated
using (active and (starts_at is null or starts_at <= now()) and (expires_at is null or expires_at > now()));
create policy "super admins manage CMS" on public.cms_blocks for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));

create policy "super admins manage platform settings" on public.platform_settings for all to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));


-- Prevent non-super-admin hotel editors from changing approval or ownership fields.
create or replace function public.guard_field_executive_hotel_updates()
returns trigger language plpgsql set search_path = '' as $guard$
begin
  if exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role::text='field_executive') then
    if new.status is distinct from old.status or new.owner_user_id is distinct from old.owner_user_id then
      raise exception 'Field executives cannot change hotel approval status or ownership' using errcode='42501';
    end if;
  end if;
  return new;
end;
$guard$;
drop trigger if exists guard_field_executive_hotel_updates on public.hotels;
create trigger guard_field_executive_hotel_updates before update on public.hotels
for each row execute function public.guard_field_executive_hotel_updates();

-- Finance managers can settle approved batches, but cannot rewrite the financial calculation.
create or replace function public.guard_finance_payout_updates()
returns trigger language plpgsql set search_path = '' as $guard$
begin
  if exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role::text='finance_manager')
     and not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role::text='super_admin' and ur.hotel_id is null) then
    if old.status not in ('approved','processing') then
      raise exception 'Only approved or processing payouts may be settled by finance managers' using errcode='42501';
    end if;
    if new.hotel_id is distinct from old.hotel_id
      or new.period_start is distinct from old.period_start
      or new.period_end is distinct from old.period_end
      or new.gross_booking_paise is distinct from old.gross_booking_paise
      or new.commission_paise is distinct from old.commission_paise
      or new.tds_paise is distinct from old.tds_paise
      or new.refund_paise is distinct from old.refund_paise
      or new.adjustment_paise is distinct from old.adjustment_paise then
      raise exception 'Finance managers cannot modify payout calculation inputs' using errcode='42501';
    end if;
    if new.status not in ('paid','failed','on_hold') then
      raise exception 'Finance managers may only settle, fail or hold an approved payout' using errcode='42501';
    end if;
    if new.status='paid' and (nullif(trim(new.utr_reference),'') is null or new.paid_at is null) then
      raise exception 'UTR and paid timestamp are required' using errcode='23514';
    end if;
    new.paid_by := auth.uid();
  end if;
  return new;
end;
$guard$;
drop trigger if exists guard_finance_payout_updates on public.hotel_payouts;
create trigger guard_finance_payout_updates before update on public.hotel_payouts
for each row execute function public.guard_finance_payout_updates();

-- Field executives can see and update only hotels in their assigned city.
create policy "field executives view assigned city hotels" on public.hotels for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='field_executive' and (ur.city is not null and lower(ur.city)=lower(hotels.city))));
create policy "field executives add assigned city hotels" on public.hotels for insert to authenticated
with check (owner_user_id=(select auth.uid()) and exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='field_executive' and ur.city is not null and lower(ur.city)=lower(hotels.city)));
create policy "field executives update assigned city hotels" on public.hotels for update to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='field_executive' and (ur.city is not null and lower(ur.city)=lower(hotels.city))))
with check (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='field_executive' and (ur.city is not null and lower(ur.city)=lower(hotels.city))));

-- Staff may read booking rows only for support handling; no finance fields are exposed by a separate view.
create policy "support agents view bookings" on public.bookings for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='support_agent'));


-- Privileged staff provisioning: only a global Super Admin can assign/revoke operational roles.
create or replace function public.admin_assign_staff_role(p_user_id uuid, p_role public.app_role, p_city text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $func$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;
  if p_role::text not in ('field_executive','support_agent','finance_manager') then
    raise exception 'Role cannot be assigned through staff management';
  end if;
  if p_role::text = 'field_executive' and nullif(trim(p_city),'') is null then
    raise exception 'Field executives must be assigned a city';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'User account not found';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_role::text, 0));
  delete from public.user_roles where user_id=p_user_id and role=p_role and hotel_id is null;
  insert into public.user_roles(user_id,role,hotel_id,city)
  values(p_user_id,p_role,null,nullif(trim(p_city),''));
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(auth.uid(),'staff_role_assigned','user',p_user_id,jsonb_build_object('role',p_role::text,'city',nullif(trim(p_city),'')));
end;
$func$;

create or replace function public.admin_revoke_staff_role(p_user_id uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $func$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id = auth.uid() and ur.role::text = 'super_admin' and ur.hotel_id is null
  ) then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;
  if p_role::text not in ('field_executive','support_agent','finance_manager') then
    raise exception 'Role cannot be revoked through staff management';
  end if;
  delete from public.user_roles where user_id=p_user_id and role=p_role and hotel_id is null;
  insert into public.admin_audit_logs(actor_user_id,action,entity_type,entity_id,details)
  values(auth.uid(),'staff_role_revoked','user',p_user_id,jsonb_build_object('role',p_role::text));
end;
$func$;

revoke all on function public.admin_assign_staff_role(uuid,public.app_role,text) from public, anon;
revoke all on function public.admin_revoke_staff_role(uuid,public.app_role) from public, anon;
grant execute on function public.admin_assign_staff_role(uuid,public.app_role,text) to authenticated;
grant execute on function public.admin_revoke_staff_role(uuid,public.app_role) to authenticated;

-- Audit logs are global-admin only. Finance and support work is still recorded by server actions.
create policy "super admins read audit logs" on public.admin_audit_logs for select to authenticated
using (exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role::text='super_admin' and ur.hotel_id is null));

grant select, insert, update, delete on public.hotel_kyc_documents, public.hotel_commercial_terms,
  public.hotel_featured_slots, public.hotel_payouts, public.hotel_payout_items, public.promo_codes,
  public.customer_account_flags, public.hotel_reviews, public.support_tickets, public.cms_blocks,
  public.platform_settings to authenticated;
grant select on public.cms_blocks to anon;

insert into public.platform_settings(setting_key,setting_value,description)
values
 ('default_commission_bps','1200'::jsonb,'Default platform commission in basis points (12%).'),
 ('convenience_fee_bps','0'::jsonb,'Default platform convenience fee in basis points.'),
 ('maintenance_mode','false'::jsonb,'When true, customer booking entry points should show maintenance mode.'),
 ('cancellation_policy','{"default_window_hours":24,"refund_mode":"policy_based"}'::jsonb,'Default cancellation policy settings.')
on conflict(setting_key) do nothing;
