alter table public.user_notification_preferences add column if not exists partner_compliance_updates_enabled boolean not null default true;
create or replace function public.queue_notification_email()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare v_email_enabled boolean:=false;v_category_enabled boolean:=false;
begin
 select p.email_enabled,case when new.notification_type='admin_announcement' then p.promotional_updates_enabled when new.notification_type like 'payment_%' or new.notification_type like 'refund_%' then p.payment_updates_enabled when new.notification_type='partner_tax_compliance' then p.partner_compliance_updates_enabled else p.booking_updates_enabled end
 into v_email_enabled,v_category_enabled from public.user_notification_preferences p where p.user_id=new.user_id;
 if coalesce(v_email_enabled,false) and coalesce(v_category_enabled,false) then insert into public.notification_email_outbox(notification_id,user_id) values(new.id,new.user_id) on conflict(notification_id) do nothing;end if;
 return new;
end;$function$;
create table if not exists public.partner_tax_compliance_reminder_log(id uuid primary key default gen_random_uuid(),hotel_id uuid not null references public.hotels(id) on delete cascade,owner_user_id uuid not null references auth.users(id) on delete cascade,reminder_week date not null,notification_id uuid references public.user_notifications(id) on delete set null,queued_by uuid not null references auth.users(id),created_at timestamptz not null default now(),unique(hotel_id,reminder_week));
create index if not exists partner_tax_compliance_reminder_log_created_idx on public.partner_tax_compliance_reminder_log(created_at desc);
alter table public.partner_tax_compliance_reminder_log enable row level security;
revoke all on public.partner_tax_compliance_reminder_log from anon,authenticated;
create or replace function public.admin_queue_partner_tax_compliance_reminders(p_hotel_ids uuid[] default null)
returns table(queued_count integer,already_queued_count integer,missing_owner_count integer)
language plpgsql security definer set search_path=''
as $$
declare v_row record;v_log_id uuid;v_notification_id uuid;v_queued integer:=0;v_existing integer:=0;v_no_owner integer:=0;v_week date:=date_trunc('week',current_date)::date;
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 for v_row in select c.hotel_id,c.hotel_name,c.missing_items,h.owner_user_id from public.admin_get_partner_tax_compliance_overview() c join public.hotels h on h.id=c.hotel_id where c.reminder_due and c.compliance_status<>'compliant' and (p_hotel_ids is null or c.hotel_id=any(p_hotel_ids)) order by c.hotel_name
 loop
  if v_row.owner_user_id is null then v_no_owner:=v_no_owner+1;continue;end if;
  insert into public.partner_tax_compliance_reminder_log(hotel_id,owner_user_id,reminder_week,queued_by) values(v_row.hotel_id,v_row.owner_user_id,v_week,auth.uid()) on conflict(hotel_id,reminder_week) do nothing returning id into v_log_id;
  if v_log_id is null then v_existing:=v_existing+1;continue;end if;
  insert into public.user_notifications(user_id,notification_type,title,body) values(v_row.owner_user_id,'partner_tax_compliance','Action required: complete your FIXMYSTAY tax documents','Your partner tax profile still needs attention: '||array_to_string(v_row.missing_items,', ')||'. Please open Partner Dashboard → GST & tax profile and submit the missing details or documents.') returning id into v_notification_id;
  update public.partner_tax_compliance_reminder_log set notification_id=v_notification_id where id=v_log_id;
  v_queued:=v_queued+1;v_log_id:=null;
 end loop;
 return query select v_queued,v_existing,v_no_owner;
end $$;
create or replace function public.admin_list_partner_tax_compliance_reminder_history()
returns table(id uuid,hotel_name text,owner_user_id uuid,reminder_week date,notification_id uuid,email_status text,email_attempts integer,email_last_error text,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid() and ur.role='super_admin' and ur.hotel_id is null) then raise exception 'Super Admin access required' using errcode='42501';end if;
 return query select l.id,h.name,l.owner_user_id,l.reminder_week,l.notification_id,coalesce(e.status,'not_queued'),coalesce(e.attempts,0),e.last_error,l.created_at from public.partner_tax_compliance_reminder_log l join public.hotels h on h.id=l.hotel_id left join public.notification_email_outbox e on e.notification_id=l.notification_id order by l.created_at desc limit 200;
end $$;
revoke all on function public.admin_queue_partner_tax_compliance_reminders(uuid[]) from public,anon;
revoke all on function public.admin_list_partner_tax_compliance_reminder_history() from public,anon;
grant execute on function public.admin_queue_partner_tax_compliance_reminders(uuid[]) to authenticated;
grant execute on function public.admin_list_partner_tax_compliance_reminder_history() to authenticated;