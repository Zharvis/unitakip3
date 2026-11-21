-- A Location no longer has an address: nobody used it. Existing values (only the seeded Uni
-- address) are discarded.
alter table public.locations drop column address;
