-- Re-review previously approved tax documents whenever a partner resubmits
-- their tax profile. A GSTIN, legal name or billing change must not inherit
-- approval from documents reviewed against the previous profile.
create or replace function public.partner_submit_tax_profile(
 p_legal_business_name text,
 p_pan_number text,
 p_gstin text,
 p_billing_address text,
 p_city text,
 p_state text,
 p_pincode text,
 p_tax_registration_type text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
 v_hotel_id uuid;
 v_id uuid;
 v_pan text;
 v_gstin text;
begin
 if auth.uid() is null then
  raise exception 'Authentication required' using errcode='42501';
 end if;
 select h.id into v_hotel_id from public.hotels h
 where h.owner_user_id=auth.uid()
 order by h.created_at desc limit 1;
 if v_hotel_id is null then
  select ur.hotel_id into v_hotel_id from public.user_roles ur
  where ur.user_id=auth.uid() and ur.role in ('hotel_owner','hotel_staff')
   and ur.hotel_id is not null limit 1;
 end if;
 if v_hotel_id is null or not private.is_hotel_partner(v_hotel_id) then
  raise exception 'No eligible partner property found' using errcode='42501';
 end if;
 v_pan:=nullif(upper(trim(coalesce(p_pan_number,''))), '');
 v_gstin:=nullif(upper(trim(coalesce(p_gstin,''))), '');
 if length(trim(coalesce(p_legal_business_name,''))) not between 2 and 160
  or length(trim(coalesce(p_billing_address,''))) not between 5 and 300
  or length(trim(coalesce(p_city,''))) not between 2 and 100
  or length(trim(coalesce(p_state,''))) not between 2 and 100
  or coalesce(p_pincode,'') !~ '^[0-9]{6}$'
  or (v_pan is not null and v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$')
  or (v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
  or p_tax_registration_type not in ('registered','composition','unregistered')
  or (p_tax_registration_type in ('registered','composition') and v_gstin is null)
 then
  raise exception 'Please enter valid business and tax details' using errcode='22023';
 end if;
 insert into public.hotel_partner_tax_profiles(
  hotel_id,legal_business_name,pan_number,gstin,billing_address,city,state,pincode,
  tax_registration_type,verification_status,review_note,submitted_by,reviewed_by,reviewed_at
 ) values(
  v_hotel_id,trim(p_legal_business_name),v_pan,v_gstin,trim(p_billing_address),
  trim(p_city),trim(p_state),p_pincode,p_tax_registration_type,'pending',null,
  auth.uid(),null,null
 )
 on conflict(hotel_id) do update set
  legal_business_name=excluded.legal_business_name,
  pan_number=excluded.pan_number,
  gstin=excluded.gstin,
  billing_address=excluded.billing_address,
  city=excluded.city,
  state=excluded.state,
  pincode=excluded.pincode,
  tax_registration_type=excluded.tax_registration_type,
  verification_status='pending',
  review_note=null,
  submitted_by=auth.uid(),
  reviewed_by=null,
  reviewed_at=null,
  updated_at=now()
 returning id into v_id;

 -- Previously approved files may refer to the old PAN/GSTIN/legal identity.
 -- Reset their approval and let the existing audit trigger record the re-review.
 update public.hotel_partner_tax_documents
 set verification_status='pending',
     review_note='Partner tax profile was resubmitted; document requires re-review.',
     reviewed_by=null,
     reviewed_at=null
 where tax_profile_id=v_id and verification_status='approved';

 return v_id;
end
$function$;
