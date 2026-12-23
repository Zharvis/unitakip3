-- location_in_facility() and roll_call_prefill_mark() answer only those who can take Roll calls.
--
-- Both run as their owner and may be called by any signed-in User, but asked only whether the ids
-- belong to the caller's Facility. A pending User and a Guest have one too, so they could find out
-- which Locations and Roll call marks exist (ADR 0021: no check may rely on the Facility alone).
-- To them, both now answer as for an id that doesn't exist.
--
-- The roll_call_student_marking trigger calls both as whoever writes the row: staff and Roll call
-- takers (can_take_roll_calls()), the server's service role, or the database's owner (no claims).
-- Signatures and privileges are unchanged, so the previous release keeps working.
create or replace function public.roll_call_prefill_mark(
  p_block_source text,
  p_location_id bigint,
  p_facility_id bigint default public.current_facility_id()
)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.roll_call_mark_locations l
  join public.roll_call_marks m on m.id = l.mark_id and m.facility_id = l.facility_id
  where p_block_source = 'exception'
    and l.location_id = p_location_id
    and l.facility_id = p_facility_id
    and m.retired_at is null
    and (
      auth.role() = 'service_role'
      or (auth.uid() is null and nullif(auth.role(), '') is null)
      or (l.facility_id = (select public.current_facility_id()) and (select public.can_take_roll_calls()))
    );
$$;

create or replace function public.location_in_facility(p_location_id bigint, p_facility_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.locations l
    where l.id = p_location_id
      and l.facility_id = p_facility_id
      and (
        auth.role() = 'service_role'
        or (auth.uid() is null and nullif(auth.role(), '') is null)
        or (l.facility_id = (select public.current_facility_id()) and (select public.can_take_roll_calls()))
      )
  );
$$;
