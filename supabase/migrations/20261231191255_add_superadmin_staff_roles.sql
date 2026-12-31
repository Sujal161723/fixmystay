-- Add operational staff roles. Enum values are committed before policies reference them.
alter type public.app_role add value if not exists 'field_executive';
alter type public.app_role add value if not exists 'support_agent';
alter type public.app_role add value if not exists 'finance_manager';
