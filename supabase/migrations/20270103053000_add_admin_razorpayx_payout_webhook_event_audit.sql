create or replace function public.admin_list_razorpayx_payout_webhook_events()
returns table(event_id text,event_name text,provider_payout_id text,operation_id uuid,processing_status text,error_message text,received_at timestamptz,processed_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not public.is_super_admin() then raise exception 'Super Admin access required' using errcode='42501'; end if;
 return query select e.event_id,e.event_name,e.provider_payout_id,e.operation_id,e.processing_status,e.error_message,e.received_at,e.processed_at
 from public.razorpayx_payout_webhook_events e order by e.received_at desc limit 100;
end $$;
revoke all on function public.admin_list_razorpayx_payout_webhook_events() from public,anon;
grant execute on function public.admin_list_razorpayx_payout_webhook_events() to authenticated;