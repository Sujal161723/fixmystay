-- RLS does not protect TRUNCATE, and table grants alone permit attempted direct DML.
-- All supported partner/admin inventory writes now go through authorization-checked
-- SECURITY DEFINER RPCs that include their audit inserts in the same transaction.
revoke insert, update, delete, truncate on public.room_categories, public.rooms, public.rate_plans from anon, authenticated;
