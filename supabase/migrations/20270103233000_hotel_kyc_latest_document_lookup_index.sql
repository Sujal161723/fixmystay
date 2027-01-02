create index if not exists hotel_kyc_documents_latest_by_type_idx
on public.hotel_kyc_documents (hotel_id, document_type, created_at desc, id desc);