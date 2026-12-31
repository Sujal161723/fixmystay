-- Keep physical room inventory private; public availability will be exposed through a controlled server-side query.
alter table public.user_roles add constraint user_roles_hotel_fk foreign key (hotel_id) references public.hotels(id) on delete cascade;
