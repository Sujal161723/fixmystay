-- FIXMYSTAY finance drift preflight (READ ONLY)
-- Run with a database role allowed to inspect pg_catalog.
-- This query does not modify schema, data, grants, or migration history.

with expected(function_signature, required_fragments, must_be_service_role_only) as (
  values
    (
      'public.sync_refund_recovery_on_payout_settlement()',
      array[
        'old.status=''paid'' and new.status=''failed''',
        'set status=''attached''',
        'where target_payout_id=new.id and status=''collected'''
      ]::text[],
      false
    ),
    (
      'public.admin_reassign_failed_refund_recovery(uuid,uuid)',
      array[
        'old_failed_payout_unchanged',
        'set adjustment_paise=adjustment_paise-v_adjustment.refund_amount_paise',
        'v_new.status<>''draft''',
        'v_new.net_payable_paise-v_adjustment.refund_amount_paise<=0'
      ]::text[],
      false
    ),
    (
      'public.razorpayx_process_payout_webhook(text,text,jsonb)',
      array[
        'v_amount<>v_op.amount_paise',
        'v_currency<>upper(v_op.currency)',
        'v_fund_account_id is null or v_op.fund_account_id is null',
        'v_op.provider_payout_id<>v_provider_id',
        'v_op.reference_id<>v_reference_id'
      ]::text[],
      true
    ),
    (
      'public.webhook_mark_razorpay_refund_processed(text,text,bigint,text)',
      array[
        'v_existing_amount<>p_refund_amount_paise',
        'v_existing_operation_id<>v_operation.id',
        'v_existing_attempt_id<>v_attempt.id',
        'grant execute on function public.webhook_mark_razorpay_refund_processed(text,text,bigint,text) to service_role'
      ]::text[],
      true
    )
),
resolved as (
  select e.*,
         to_regprocedure(e.function_signature) as function_oid
  from expected e
),
checked as (
  select r.function_signature,
         r.must_be_service_role_only,
         case when r.function_oid is null then false
              else not exists (
                select 1 from unnest(r.required_fragments) f
                where position(lower(f) in lower(pg_get_functiondef(r.function_oid)))=0
              )
         end as definition_matches,
         case when r.function_oid is null then false
              else has_function_privilege('service_role',r.function_oid,'EXECUTE')
         end as service_role_can_execute,
         case when r.function_oid is null then null
              else has_function_privilege('anon',r.function_oid,'EXECUTE')
         end as anon_can_execute,
         case when r.function_oid is null then null
              else has_function_privilege('authenticated',r.function_oid,'EXECUTE')
         end as authenticated_can_execute
  from resolved r
)
select function_signature,
       definition_matches,
       service_role_can_execute,
       anon_can_execute,
       authenticated_can_execute,
       case
         when not definition_matches then 'FAIL: function missing or expected safeguard absent'
         when must_be_service_role_only and
              (not service_role_can_execute or anon_can_execute or authenticated_can_execute)
           then 'FAIL: expected service_role-only grant not present'
         when function_signature like 'public.admin_reassign_failed_refund_recovery%'
              and (not authenticated_can_execute or anon_can_execute)
           then 'FAIL: expected authenticated Super Admin RPC grant pattern not present'
         else 'PASS: catalog definition and privilege pattern match'
       end as result
from checked
order by function_signature;
