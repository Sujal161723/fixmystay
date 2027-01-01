-- Make document decisions and their audit record one atomic transaction.
-- Partner accounts may submit and read their own documents, but only the
-- Super Admin review RPC can change a verification decision.

create or replace function public.admin_review_hotel_kyc_document(
  p_document_id uuid,
  p_status text,
  p_review_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_document public.hotel_kyc_documents%rowtype;
  v_note text;
begin
  v_actor := (select auth.uid());

  if v_actor is null or not exists (
    select 1
    from public.user_roles ur
    where ur.user_id = v_actor
      and ur.role::text = 'super_admin'
      and ur.hotel_id is null
  ) then
    raise exception 'Super Admin access required' using errcode = '42501';
  end if;

  if p_status not in ('approved', 'rejected', 'on_hold') then
    raise exception 'Invalid KYC review status' using errcode = '22023';
  end if;

  v_note := nullif(left(trim(coalesce(p_review_note, '')), 500), '');

  if p_status = 'rejected' and length(coalesce(v_note, '')) < 5 then
    raise exception 'A rejection reason of at least 5 characters is required' using errcode = '22023';
  end if;

  select *
  into v_document
  from public.hotel_kyc_documents d
  where d.id = p_document_id
  for update;

  if not found then
    raise exception 'KYC document not found' using errcode = 'P0002';
  end if;

  if v_document.verification_status <> 'pending' then
    raise exception 'Only pending KYC documents can be reviewed' using errcode = '22023';
  end if;

  update public.hotel_kyc_documents
  set verification_status = p_status,
      review_note = v_note,
      reviewed_by = v_actor,
      reviewed_at = now(),
      updated_at = now()
  where id = p_document_id;

  insert into public.admin_audit_logs (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    details
  ) values (
    v_actor,
    'hotel_kyc_reviewed',
    'hotel_kyc_document',
    p_document_id,
    jsonb_build_object('status', p_status, 'review_note', v_note)
  );
end;
$$;

revoke all on function public.admin_review_hotel_kyc_document(uuid, text, text) from public, anon;
grant execute on function public.admin_review_hotel_kyc_document(uuid, text, text) to authenticated;

-- Prevent direct table updates, even from authenticated clients. All decisions
-- must go through the audited, role-checked RPC above.
revoke update on table public.hotel_kyc_documents from anon, authenticated;
