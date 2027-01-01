-- Trigger-only SECURITY DEFINER routines must not be callable as public RPCs.
-- PostgreSQL invokes trigger functions through their attached triggers; direct EXECUTE
-- grants to API roles are unnecessary and expose avoidable RPC entry points.
revoke all on function public.audit_partner_tax_document_changes() from public, anon, authenticated;
revoke all on function public.guard_booking_against_inventory_blocks() from public, anon, authenticated;
revoke all on function public.guard_hotel_go_live_readiness() from public, anon, authenticated;
revoke all on function public.guard_room_inventory_block_overlap() from public, anon, authenticated;
revoke all on function public.log_hotel_payout_bank_profile_history() from public, anon, authenticated;
revoke all on function public.notify_partner_onboarding_status_change() from public, anon, authenticated;
revoke all on function public.sync_refund_recovery_on_payout_settlement() from public, anon, authenticated;
