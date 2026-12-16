-- Schedules Module one-time Facility settings copy (#308, parent spec #299):
-- 1. Privilege hygiene & parameter validation for schedules_copy_facility_settings().
-- 2. Copies all locations (preserving system roles, renamed names, colours) and returns source->target map.
-- 3. Keeps fresh schedules_settings (holiday_mode = false, uni_plans_expected_from = null).
-- 4. Never copies holiday_periods, schedules entries, exceptions, submissions, or archives.
-- 5. Post-copy edits/deletes in either Facility have zero effect on the other.

do $body$
declare
  v_fac_src      bigint := pg_temp.create_facility('Sched Copy Src', true);
  v_fac_dst      bigint;
  v_fadmin_src   uuid := pg_temp.create_user('facility_admin', v_fac_src);
  v_staff_src    uuid := pg_temp.create_user('staff', v_fac_src);
  v_sysadmin     uuid := pg_temp.create_user('system_admin', null);
  v_stu_src      bigint := pg_temp.create_student('Ada', 'Copy', true, false, v_fac_src);
  v_grp_src      bigint := pg_temp.create_group('Copy Group', array[v_stu_src]::bigint[], v_fac_src);

  v_loc_fac_src  bigint := pg_temp.facility_id(v_fac_src);
  v_loc_uni_src  bigint := pg_temp.uni_id(v_fac_src);
  v_loc_custom   bigint;
  v_map          jsonb;
  v_loc_fac_dst  bigint;
  v_loc_uni_dst  bigint;
  v_loc_cus_dst  bigint;
begin
  -- Configure source Schedules settings & locations + operational data.
  update public.schedules_settings
  set holiday_mode = true,
      uni_plans_expected_from = date '2026-09-01'
  where facility_id = v_fac_src;

  update public.locations
  set name = 'Main Dormitory', color = '#112233'
  where id = v_loc_fac_src and facility_id = v_fac_src;

  update public.locations
  set name = 'Campus North', color = '#445566'
  where id = v_loc_uni_src and facility_id = v_fac_src;

  insert into public.locations (facility_id, name, color)
  values (v_fac_src, 'Library', '#778899')
  returning id into v_loc_custom;

  insert into public.holiday_periods (facility_id, name, first_day, last_day)
  values (v_fac_src, 'Winter Break', date '2026-12-20', date '2027-01-05');

  insert into public.student_schedule_entries (facility_id, student_id, weekday, start_time, end_time, title)
  values (v_fac_src, v_stu_src, 1, time '09:00', time '11:00', 'Lecture');

  insert into public.group_schedule_entries (facility_id, group_id, location_id, weekday, start_time, end_time, title)
  values (v_fac_src, v_grp_src, v_loc_custom, 2, time '14:00', time '16:00', 'Study');

  insert into public.student_exceptions (facility_id, student_id, location_id, starts_at, ends_at, title)
  values (v_fac_src, v_stu_src, v_loc_custom, timestamptz '2026-06-01 10:00+02', timestamptz '2026-06-01 12:00+02', 'Visit');

  insert into public.facilities (name, is_active)
  values (pg_temp.unique_name('Sched Copy Dst'), true)
  returning id into v_fac_dst;

  -- 1. Privilege hygiene: non-owner roles cannot call internal helper.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select public.schedules_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'anon cannot call schedules_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_fadmin_src);
  perform pg_temp.assert_raises(
    format('select public.schedules_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'facility_admin cannot call schedules_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_staff_src);
  perform pg_temp.assert_raises(
    format('select public.schedules_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'staff cannot call schedules_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_sysadmin);
  perform pg_temp.assert_raises(
    format('select public.schedules_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'system_admin cannot call schedules_copy_facility_settings', '42501'
  );

  -- 2. Parameter validation & copy execution.
  perform pg_temp.act_as_owner();
  perform pg_temp.assert_raises(
    format('select public.schedules_copy_facility_settings(null, %s)', v_fac_dst),
    'null source fails', '22023'
  );
  perform pg_temp.assert_raises(
    format('select public.schedules_copy_facility_settings(%s, null)', v_fac_src),
    'null target fails', '22023'
  );

  v_map := public.schedules_copy_facility_settings(v_fac_src, v_fac_dst);

  -- Fresh schedules_settings despite source having holiday_mode = true and uni_plans_expected_from set.
  perform pg_temp.assert_rows(
    format('select holiday_mode, uni_plans_expected_from from public.schedules_settings where facility_id = %s', v_fac_dst),
    'select false, null::date',
    'schedules_copy_facility_settings seeds fresh schedules_settings'
  );

  -- All 3 locations copied with roles, names, and colours, and mapped in returned JSONB.
  v_loc_fac_dst := (v_map ->> v_loc_fac_src::text)::bigint;
  v_loc_uni_dst := (v_map ->> v_loc_uni_src::text)::bigint;
  v_loc_cus_dst := (v_map ->> v_loc_custom::text)::bigint;

  perform pg_temp.assert(
    v_loc_fac_dst is not null and v_loc_fac_dst <> v_loc_fac_src
    and v_loc_uni_dst is not null and v_loc_uni_dst <> v_loc_uni_src
    and v_loc_cus_dst is not null and v_loc_cus_dst <> v_loc_custom,
    'returned location map contains distinct target ids for every source location'
  );

  perform pg_temp.assert_rows(
    format('select id, name, color, role::text from public.locations where facility_id = %s order by id', v_fac_dst),
    format($$
      select %s::bigint, 'Main Dormitory'::text, '#112233'::text, 'facility'::text union all
      select %s::bigint, 'Campus North'::text, '#445566'::text, 'uni'::text union all
      select %s::bigint, 'Library'::text, '#778899'::text, null::text
    $$, v_loc_fac_dst, v_loc_uni_dst, v_loc_cus_dst),
    'locations are copied preserving roles, renamed names, and colours'
  );

  -- 4. Zero operational Schedules data copied.
  perform pg_temp.assert_eq((select count(*)::int from public.holiday_periods where facility_id = v_fac_dst), 0, 'holiday_periods not copied');
  perform pg_temp.assert_eq((select count(*)::int from public.student_schedule_entries where facility_id = v_fac_dst), 0, 'student_schedule_entries not copied');
  perform pg_temp.assert_eq((select count(*)::int from public.group_schedule_entries where facility_id = v_fac_dst), 0, 'group_schedule_entries not copied');
  perform pg_temp.assert_eq((select count(*)::int from public.student_exceptions where facility_id = v_fac_dst), 0, 'student_exceptions not copied');

  -- 5. Post-creation independence.
  update public.locations set name = 'Target Library Renamed', color = '#abcdef' where id = v_loc_cus_dst;
  perform pg_temp.assert_eq(
    (select name from public.locations where id = v_loc_custom),
    'Library'::text,
    'renaming target location does not affect source location'
  );
end;
$body$;
