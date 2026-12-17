-- ─────────────────────────────────────────────────────────────
-- Schedules Module one-time Facility settings copy helper (#308, parent spec #299):
--
-- Internal helper public.schedules_copy_facility_settings(p_source_facility_id, p_target_facility_id)
-- called atomically by public.create_facility() when copying starting settings from an existing
-- Facility:
--   - Seeds fresh schedules_settings (holiday_mode = false, uni_plans_expected_from = null).
--   - Copies all locations (preserving system roles, renamed names, and colours).
--   - Returns a JSONB map {"<source_location_id>": <target_location_id>, ...} so Attendance can
--     re-wire roll_call_mark_locations.
--   - Never copies holiday_periods, schedule entries, exceptions, submissions, or archives.
-- ─────────────────────────────────────────────────────────────

create function public.schedules_copy_facility_settings(
  p_source_facility_id bigint,
  p_target_facility_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loc          record;
  v_new_loc_id   bigint;
  v_location_map jsonb := '{}'::jsonb;
begin
  if p_source_facility_id is null or p_target_facility_id is null then
    raise exception 'Source and target facility ids are required.'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.schedules_settings (facility_id, holiday_mode, uni_plans_expected_from)
  values (p_target_facility_id, false, null)
  on conflict (facility_id) do nothing;

  for v_loc in
    select l.id, l.name, l.color, l.role
    from public.locations l
    where l.facility_id = p_source_facility_id
    order by l.id
  loop
    insert into public.locations (facility_id, name, color, role)
    values (p_target_facility_id, v_loc.name, v_loc.color, v_loc.role)
    returning id into v_new_loc_id;

    v_location_map := v_location_map || jsonb_build_object(v_loc.id::text, v_new_loc_id);
  end loop;

  perform public.schedules_seed_facility(p_target_facility_id);

  return v_location_map;
end;
$$;

revoke execute on function public.schedules_copy_facility_settings(bigint, bigint) from public, anon, authenticated;
grant execute on function public.schedules_copy_facility_settings(bigint, bigint) to service_role;
