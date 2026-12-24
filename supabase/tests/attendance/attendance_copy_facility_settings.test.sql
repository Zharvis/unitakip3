-- Attendance Module one-time Facility settings copy (#308, parent spec #299):
-- 1. Privilege hygiene & parameter validation for attendance_copy_facility_settings().
-- 2. Copies attendance_settings rate bands, all roll_call_titles in position order, active
--    roll_call_marks in position order (preserving key, name, code, color, weight, position, on_tap), and
--    roll_call_mark_locations re-wired to newly created marks & locations.
-- 3. Never copies retired roll_call_marks, links to retired marks, roll_calls, or roll_call_students.
-- 4. Post-copy edits/deletes in either Facility have zero effect on the other.

do $body$
declare
  v_fac_src        bigint := pg_temp.create_facility('Att Copy Src', true);
  v_fac_dst        bigint;
  v_fadmin_src     uuid := pg_temp.create_user('facility_admin', v_fac_src);
  v_staff_src      uuid := pg_temp.create_user('staff', v_fac_src);
  v_sysadmin       uuid := pg_temp.create_user('system_admin', null);
  v_stu_src        bigint := pg_temp.create_student('Ada', 'Att', true, false, v_fac_src);

  v_loc_src_1      bigint := pg_temp.create_location('Infirmary', v_fac_src);
  v_loc_src_2      bigint := pg_temp.create_location('Home Leave', v_fac_src);
  v_loc_dst_1      bigint;
  v_loc_dst_2      bigint;
  v_loc_map        jsonb;

  v_title_src_1    bigint;
  v_title_src_2    bigint;
  v_present_src    bigint := pg_temp.mark('present', v_fac_src);
  v_absent_src     bigint := pg_temp.mark('absent', v_fac_src);
  v_excused_src    bigint := pg_temp.mark('excused', v_fac_src);
  v_mark_active    bigint;
  v_mark_retired   bigint;
  v_rc_src         bigint;
begin
  -- Configure source Attendance settings, titles, marks, links, and operational roll calls.
  update public.attendance_settings
  set yellow_from = 60, green_from = 85
  where facility_id = v_fac_src;

  insert into public.roll_call_titles (facility_id, name, position)
  values (v_fac_src, 'Evening', 2)
  returning id into v_title_src_2;

  insert into public.roll_call_titles (facility_id, name, position, usual_time)
  values (v_fac_src, 'Morning', 1, '07:30')
  returning id into v_title_src_1;

  insert into public.roll_call_titles (facility_id, name, position, retired_at)
  values (v_fac_src, 'Retired Title', 3, now());

  update public.roll_call_marks
  set name = 'Here', code = 'h', color = '#123456'
  where id = v_present_src;

  update public.roll_call_marks
  set name = 'Away', code = 'aw', color = '#654321'
  where id = v_absent_src;

  update public.roll_call_marks
  set name = 'Approved', code = 'ap', color = '#224466', weight = 50, position = 3
  where id = v_excused_src;

  insert into public.roll_call_marks (facility_id, name, code, color, weight, position, on_tap)
  values (v_fac_src, 'Late', 'l', '#f59e0b', 80, 4, true)
  returning id into v_mark_active;

  insert into public.roll_call_marks (facility_id, name, code, color, weight, position, retired_at)
  values (v_fac_src, 'Retired Mark', 'rm', '#999999', 25, 5, now())
  returning id into v_mark_retired;

  insert into public.roll_call_mark_locations (facility_id, mark_id, location_id)
  values
    (v_fac_src, v_excused_src, v_loc_src_1),
    (v_fac_src, v_mark_retired, v_loc_src_2);

  insert into public.roll_calls (facility_id, title_id, scope_kind, scope_label)
  values (v_fac_src, v_title_src_1, 'everyone', 'Everyone')
  returning id into v_rc_src;

  insert into public.roll_call_students (facility_id, roll_call_id, student_id, mark_id)
  values (v_fac_src, v_rc_src, v_stu_src, v_present_src);

  -- Prepare target Facility + target locations map.
  insert into public.facilities (name, is_active)
  values (pg_temp.unique_name('Att Copy Dst'), true)
  returning id into v_fac_dst;

  v_loc_dst_1 := pg_temp.create_location('Infirmary', v_fac_dst);
  v_loc_dst_2 := pg_temp.create_location('Home Leave', v_fac_dst);
  v_loc_map := jsonb_build_object(
    v_loc_src_1::text, v_loc_dst_1,
    v_loc_src_2::text, v_loc_dst_2
  );

  -- 1. Privilege hygiene.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select public.attendance_copy_facility_settings(%s, %s, %L::jsonb)', v_fac_src, v_fac_dst, v_loc_map::text),
    'anon cannot call attendance_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_fadmin_src);
  perform pg_temp.assert_raises(
    format('select public.attendance_copy_facility_settings(%s, %s, %L::jsonb)', v_fac_src, v_fac_dst, v_loc_map::text),
    'facility_admin cannot call attendance_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_staff_src);
  perform pg_temp.assert_raises(
    format('select public.attendance_copy_facility_settings(%s, %s, %L::jsonb)', v_fac_src, v_fac_dst, v_loc_map::text),
    'staff cannot call attendance_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_sysadmin);
  perform pg_temp.assert_raises(
    format('select public.attendance_copy_facility_settings(%s, %s, %L::jsonb)', v_fac_src, v_fac_dst, v_loc_map::text),
    'system_admin cannot call attendance_copy_facility_settings', '42501'
  );

  -- 2. Copy execution & verification.
  perform pg_temp.act_as_owner();
  perform pg_temp.assert_raises(
    format('select public.attendance_copy_facility_settings(null, %s, %L::jsonb)', v_fac_dst, v_loc_map::text),
    'null source fails', '22023'
  );
  perform pg_temp.assert_raises(
    format('select public.attendance_copy_facility_settings(%s, null, %L::jsonb)', v_fac_src, v_loc_map::text),
    'null target fails', '22023'
  );

  perform public.attendance_copy_facility_settings(v_fac_src, v_fac_dst, v_loc_map);

  -- Rate bands
  perform pg_temp.assert_rows(
    format('select yellow_from, green_from from public.attendance_settings where facility_id = %s', v_fac_dst),
    'select 60::smallint, 85::smallint',
    'attendance_settings rate bands are copied'
  );

  -- Active titles only in position order (retired titles excluded)
  perform pg_temp.assert_rows(
    format('select name, position, usual_time, retired_at from public.roll_call_titles where facility_id = %s order by position, id', v_fac_dst),
    $$ select 'Morning'::text, 1, '07:30'::time, null::timestamptz union all select 'Evening'::text, 2, null::time, null::timestamptz $$,
    'active roll_call_titles are copied in position order with their usual time, and retired titles are excluded'
  );

  -- Active marks only, preserving key, name, code, color, weight, position, on_tap
  perform pg_temp.assert_rows(
    format('select key, name, code, color, weight, position, on_tap from public.roll_call_marks where facility_id = %s order by position, id', v_fac_dst),
    $$
      select 'present'::text, 'Here'::text,     'h'::text,  '#123456'::text, 100::smallint, 1, true union all
      select 'absent'::text,  'Away'::text,     'aw'::text, '#654321'::text,   0::smallint, 2, true union all
      select 'excused'::text, 'Approved'::text, 'ap'::text, '#224466'::text,  50::smallint, 3, false union all
      select null::text,      'Late'::text,     'l'::text,  '#f59e0b'::text,  80::smallint, 4, true
    $$,
    'active roll_call_marks are copied and retired marks are excluded'
  );

  -- Mark links re-wired to target mark & target location (and retired mark link skipped)
  perform pg_temp.assert_rows(
    format($$
      select m.key, l.location_id
      from public.roll_call_mark_locations l
      join public.roll_call_marks m on m.id = l.mark_id and m.facility_id = l.facility_id
      where l.facility_id = %s
    $$, v_fac_dst),
    format('select ''excused''::text, %s::bigint', v_loc_dst_1),
    'roll_call_mark_locations re-wired to target mark and location, excluding retired marks'
  );

  -- Zero operational data copied
  perform pg_temp.assert_eq((select count(*)::int from public.roll_calls where facility_id = v_fac_dst), 0, 'roll_calls not copied');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_students where facility_id = v_fac_dst), 0, 'roll_call_students not copied');

  -- Post-creation independence
  delete from public.roll_call_marks where facility_id = v_fac_dst and code = 'l';
  perform pg_temp.assert(
    exists (select 1 from public.roll_call_marks where id = v_mark_active),
    'deleting copied mark in target does not affect source mark'
  );
end;
$body$;
