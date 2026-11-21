-- A Location no longer has a type (internal or external): everyone already knows which places
-- are inside the facility. Drop the column, then its enum type.
alter table public.locations drop column kind;
drop type public.location_kind;
