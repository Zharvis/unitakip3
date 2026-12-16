-- ─────────────────────────────────────────────────────────────
-- Duties Module one-time Facility settings copy helper (#308, parent spec #299):
--
-- Internal helper public.duties_copy_facility_settings(p_source_facility_id, p_target_facility_id)
-- called atomically by public.create_facility() when copying starting settings from an existing
-- Facility:
--   - Copies all duty_areas in position order (preserving is_default, name, position).
--   - Copies all active (retired_at is null) duty_types in position order mapped to their newly
--     created target area_id (preserving name, code, description, position).
--   - Never copies retired duty_types, duty_plans, or duty_assignments.
-- ─────────────────────────────────────────────────────────────

create function public.duties_copy_facility_settings(
  p_source_facility_id bigint,
  p_target_facility_id bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_area        record;
  v_new_area_id bigint;
begin
  if p_source_facility_id is null or p_target_facility_id is null then
    raise exception 'Source and target facility ids are required.'
      using errcode = 'invalid_parameter_value';
  end if;

  for v_area in
    select a.id, a.name, a.position, a.is_default
    from public.duty_areas a
    where a.facility_id = p_source_facility_id
    order by a.position, a.name, a.id
  loop
    insert into public.duty_areas (facility_id, name, position, is_default)
    values (p_target_facility_id, v_area.name, v_area.position, v_area.is_default)
    returning id into v_new_area_id;

    insert into public.duty_types (facility_id, area_id, name, code, description, position)
    select p_target_facility_id, v_new_area_id, dt.name, dt.code, dt.description, dt.position
    from public.duty_types dt
    where dt.facility_id = p_source_facility_id
      and dt.area_id = v_area.id
      and dt.retired_at is null
    order by dt.position, dt.name, dt.id;
  end loop;

  perform public.duties_seed_facility(p_target_facility_id);
end;
$$;

revoke execute on function public.duties_copy_facility_settings(bigint, bigint) from public, anon, authenticated;
grant execute on function public.duties_copy_facility_settings(bigint, bigint) to service_role;
