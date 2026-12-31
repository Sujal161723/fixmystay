-- Keep the GiST operator classes needed by the booking overlap constraint
-- in Supabase's extensions schema rather than the exposed public API schema.
alter extension btree_gist set schema extensions;
