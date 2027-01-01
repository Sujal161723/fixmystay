alter table public.hotels add column if not exists partner_review_note text;
comment on column public.hotels.partner_review_note is 'Latest admin feedback for partner property onboarding; visible to the owning partner.';
