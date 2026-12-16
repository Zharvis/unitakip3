-- ─────────────────────────────────────────────────────────────
-- Attendance Module one-time Facility settings copy helper (#308, parent spec #299):
--
-- Internal helper public.attendance_copy_facility_settings(p_source_facility_id, p_target_facility_id, p_location_map)
-- called atomically by public.create_facility() when copying starting settings from an existing
-- Facility:
--   - Copies attendance_settings rate band thresholds (yellow_from, green_from).
--   - Copies all roll_call_titles in position order.
--   - Copies all active (retired_at is null) roll_call_marks in position order (preserving seeded
--     keys, names, codes, colours, weights, and positions).
--   - Copies roll_call_mark_locations re-wired to newly created target marks & target locations.
--   - Never copies retired marks, roll_calls, or roll_call_students.
-- ─────────────────────────────────────────────────────────────

create function public.attendance_copy_facility_settings(
  p_source_facility_id bigint,
  p_target_facility_id bigint,
  p_location_map       jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mark        record;
  v_new_mark_id bigint;
  v_mark_map    jsonb := '{}'::jsonb;
  v_loc_map     jsonb := coalesce(p_location_map, '{}'::jsonb);
begin
  if p_source_facility_id is null or p_target_facility_id is null then
    raise exception 'Source and target facility ids are required.'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.attendance_settings (facility_id, yellow_from, green_from)
  select p_target_facility_id, s.yellow_from, s.green_from
  from public.attendance_settings s
  where s.facility_id = p_source_facility_id
  on conflict (facility_id) do nothing;

  insert into public.roll_call_titles (facility_id, name, position, retired_at)
  select p_target_facility_id, t.name, t.position, t.retired_at
  from public.roll_call_titles t
  where t.facility_id = p_source_facility_id
  order by t.position, t.name, t.id;

  perform set_config('attendance.seeding_facility', 'on', true);
  begin
    for v_mark in
      select m.id, m.key, m.name, m.code, m.color, m.weight, m.position
      from public.roll_call_marks m
      where m.facility_id = p_source_facility_id
        and m.retired_at is null
      order by
        case m.key when 'present' then 0 when 'absent' then 1 else 2 end,
        m.position,
        m.name,
        m.id
    loop
      insert into public.roll_call_marks (facility_id, key, name, code, color, weight, position)
      values (
        p_target_facility_id,
        v_mark.key,
        v_mark.name,
        v_mark.code,
        v_mark.color,
        v_mark.weight,
        v_mark.position
      )
      returning id into v_new_mark_id;

      v_mark_map := v_mark_map || jsonb_build_object(v_mark.id::text, v_new_mark_id);
    end loop;
  exception when others then
    perform set_config('attendance.seeding_facility', '', true);
    raise;
  end;
  perform set_config('attendance.seeding_facility', '', true);

  perform public.attendance_seed_facility(p_target_facility_id);

  insert into public.roll_call_mark_locations (facility_id, mark_id, location_id)
  select
    p_target_facility_id,
    (v_mark_map ->> l.mark_id::text)::bigint,
    (v_loc_map ->> l.location_id::text)::bigint
  from public.roll_call_mark_locations l
  where l.facility_id = p_source_facility_id
    and (v_mark_map ->> l.mark_id::text) is not null
    and (v_loc_map ->> l.location_id::text) is not null
  order by l.id;
end;
$$;

revoke execute on function public.attendance_copy_facility_settings(bigint, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.attendance_copy_facility_settings(bigint, bigint, jsonb) to service_role;
