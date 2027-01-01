-- Enforce tenant consistency between rooms/rate plans and their room category.
-- RLS checks hotel ownership, but a single-column category FK alone does not prevent
-- a partner from attaching a category belonging to a different hotel.
do $migration$
begin
  if exists (
    select 1
    from public.rooms r
    join public.room_categories c on c.id = r.room_category_id
    where r.hotel_id <> c.hotel_id
  ) then
    raise exception 'Cannot add tenant-safe room category constraint: mismatched room/category hotel IDs exist';
  end if;

  if exists (
    select 1
    from public.rate_plans rp
    join public.room_categories c on c.id = rp.room_category_id
    where rp.hotel_id <> c.hotel_id
  ) then
    raise exception 'Cannot add tenant-safe rate plan constraint: mismatched rate/category hotel IDs exist';
  end if;
end;
$migration$;

alter table public.room_categories
  add constraint room_categories_hotel_id_id_key unique (hotel_id, id);

alter table public.rooms
  drop constraint if exists rooms_room_category_id_fkey;

alter table public.rooms
  add constraint rooms_hotel_category_fkey
  foreign key (hotel_id, room_category_id)
  references public.room_categories (hotel_id, id)
  on update restrict on delete restrict;

alter table public.rate_plans
  drop constraint if exists rate_plans_room_category_id_fkey;

alter table public.rate_plans
  add constraint rate_plans_hotel_category_fkey
  foreign key (hotel_id, room_category_id)
  references public.room_categories (hotel_id, id)
  on update restrict on delete restrict;
