-- The availability RPC explicitly requires auth.uid(); do not expose it to anonymous callers.
REVOKE EXECUTE ON FUNCTION public.customer_search_available_rooms(text, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_search_available_rooms(text, timestamptz, integer) TO authenticated, service_role;
