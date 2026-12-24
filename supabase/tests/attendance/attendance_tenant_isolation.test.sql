-- Attendance Module multi-tenancy isolation, same-Facility DB invariants,
-- attendance_seed_facility(), system_admin denial, and inactive-Facility blocking (#303).

do $body$
declare
  v_fac_a         bigint := pg_temp.create_facility('Att Alpha', true);
  v_fac_b         bigint := pg_temp.create_facility('Att Beta', true);
  v_fac_inactive  bigint := pg_temp.create_facility('Att Inactive', false);
  v_fac_raw       bigint;
  v_fac_cascade   bigint;

  v_fadmin_a      uuid := pg_temp.create_user('facility_admin', v_fac_a);
  v_staff_a       uuid := pg_temp.create_user('staff', v_fac_a);
  v_fadmin_b      uuid := pg_temp.create_user('facility_admin', v_fac_b);
  v_staff_b       uuid := pg_temp.create_user('staff', v_fac_b);
  v_fadmin_inact  uuid := pg_temp.create_user('facility_admin', v_fac_inactive);
  v_staff_inact   uuid := pg_temp.create_user('staff', v_fac_inactive);
  v_sysadmin      uuid := pg_temp.create_user('system_admin', null);

  v_stu_a         bigint := pg_temp.create_student('Ada', 'Alpha', true, false, v_fac_a);
  v_stu_a2        bigint := pg_temp.create_student('Ben', 'Alpha', true, false, v_fac_a);
  v_stu_b         bigint := pg_temp.create_student('Grace', 'Beta', true, false, v_fac_b);
  v_stu_inact_fac bigint := pg_temp.create_student('Alan', 'InactiveFac', true, false, v_fac_inactive);
  v_stu_taker_i   bigint := pg_temp.create_student('Taker', 'InactiveFac', true, false, v_fac_inactive);

  v_u_stu_a       uuid := pg_temp.create_student_account(v_stu_a);
  v_u_stu_b       uuid := pg_temp.create_student_account(v_stu_b);
  v_u_taker_a     uuid := pg_temp.create_student_account(v_stu_a2);
  v_u_stu_inact   uuid := pg_temp.create_student_account(v_stu_inact_fac);
  v_u_taker_inact uuid := pg_temp.create_student_account(v_stu_taker_i);

  v_u_guest_a     uuid := pg_temp.create_guest('{laundry}', v_fac_a);
  v_u_pending_a   uuid := pg_temp.create_user('pending', v_fac_a);
  v_who           uuid;

  v_loc_a         bigint := pg_temp.create_location('Home A', v_fac_a);
  v_loc_a2        bigint := pg_temp.create_location('Yard A', v_fac_a);
  v_loc_b         bigint := pg_temp.create_location('Home B', v_fac_b);

  v_grp_a         bigint := pg_temp.create_group('Alpha Group', array[v_stu_a]::bigint[], v_fac_a);
  v_grp_b         bigint := pg_temp.create_group('Beta Group', array[v_stu_b]::bigint[], v_fac_b);

  v_title_a       bigint := pg_temp.create_roll_call_title('Morning', v_fac_a);
  v_title_a2      bigint := pg_temp.create_roll_call_title('Evening', v_fac_a);
  v_title_b       bigint;
  v_title_inact   bigint := pg_temp.create_roll_call_title('Inactive Title', v_fac_inactive);

  v_present_a     bigint := pg_temp.mark('present', v_fac_a);
  v_absent_a      bigint := pg_temp.mark('absent', v_fac_a);
  v_excused_a     bigint := pg_temp.mark('excused', v_fac_a);
  v_present_b     bigint := pg_temp.mark('present', v_fac_b);
  v_absent_b      bigint := pg_temp.mark('absent', v_fac_b);

  v_mark_a        bigint;
  v_mark_b        bigint;
  v_mark_link_id  bigint;

  v_rc_a_saved    bigint;
  v_rc_a_open     bigint;
  v_rc_b_saved    bigint;
  v_rc_b_open     bigint;
  v_rc_inact      bigint;

  v_count         int;
begin
  -- Grant roll_call_taker to v_u_taker_a and v_u_taker_inact.
  update public.profiles set roll_call_taker = true where id in (v_u_taker_a, v_u_taker_inact);

  -- ── 1. attendance_seed_facility() idempotency and privilege hygiene ──
  insert into public.facilities (name, is_active)
  values (pg_temp.unique_name('Raw Seeded'), true)
  returning id into v_fac_raw;

  perform public.attendance_seed_facility(v_fac_raw);
  perform pg_temp.assert_eq(
    (select count(*)::int from public.attendance_settings
     where facility_id = v_fac_raw and yellow_from = 75 and green_from = 90),
    1, 'attendance_seed_facility creates default attendance_settings'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_marks
     where facility_id = v_fac_raw and key in ('present', 'absent', 'excused')),
    3, 'attendance_seed_facility creates all three seeded marks'
  );

  -- Rename/recode seeded marks and add custom marks with their old names/codes; re-running must stay idempotent.
  update public.roll_call_marks
  set name = pg_temp.unique_name('Here'), code = 'h1'
  where facility_id = v_fac_raw and key = 'present';
  update public.roll_call_marks
  set name = pg_temp.unique_name('Away'), code = 'a1'
  where facility_id = v_fac_raw and key = 'absent';
  update public.roll_call_marks
  set name = pg_temp.unique_name('Leave'), code = 'e1'
  where facility_id = v_fac_raw and key = 'excused';
  insert into public.roll_call_marks (facility_id, name, code, position) values
    (v_fac_raw, 'Var',    'p', 4),
    (v_fac_raw, 'Yok',    'a', 5),
    (v_fac_raw, 'İzinli', 'e', 6);
  perform public.attendance_seed_facility(v_fac_raw);
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_marks where facility_id = v_fac_raw and key is not null),
    3, 'attendance_seed_facility is idempotent after renaming/recoding seeded marks'
  );

  -- Privilege hygiene: anon and authenticated cannot call internal helpers.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select public.attendance_seed_facility(%s)', v_fac_raw),
    'anon cannot call attendance_seed_facility', '42501'
  );
  perform pg_temp.act_as(v_fadmin_a);
  perform pg_temp.assert_raises(
    format('select public.attendance_seed_facility(%s)', v_fac_raw),
    'authenticated cannot call attendance_seed_facility', '42501'
  );
  -- Even if authenticated sets attendance.seeding_facility, inserting a mark with key is refused.
  perform set_config('attendance.seeding_facility', 'on', true);
  perform pg_temp.assert_raises(
    $$ insert into public.roll_call_marks (key, name, code, position) values ('present', 'Spoofed', 'sp', 99) $$,
    'authenticated cannot spoof attendance.seeding_facility to insert a keyed mark', '23514'
  );
  perform set_config('attendance.seeding_facility', '', true);

  -- ── 2. Per-Facility uniqueness, ordering, and seeded-mark protection ──
  perform pg_temp.act_as_owner();

  -- Same title name, mark name, and mark code allowed across Facilities; duplicate in same Facility fails.
  insert into public.roll_call_titles (facility_id, name, position)
  values (v_fac_b, (select name from public.roll_call_titles where id = v_title_a), 1)
  returning id into v_title_b;

  perform pg_temp.assert_raises(
    format('insert into public.roll_call_titles (facility_id, name, position) values (%s, %L, 99)',
      v_fac_a, (select name from public.roll_call_titles where id = v_title_a)),
    'duplicate roll_call_titles name in same Facility fails', '23505'
  );

  insert into public.roll_call_marks (facility_id, name, code, color, weight, position)
  values (v_fac_a, pg_temp.unique_name('Late'), 'lt', '#7c3aed', 50, 4)
  returning id into v_mark_a;

  insert into public.roll_call_marks (facility_id, name, code, color, weight, position)
  values (v_fac_b, (select name from public.roll_call_marks where id = v_mark_a), 'lt', '#7c3aed', 25, 4)
  returning id into v_mark_b;

  perform pg_temp.assert_raises(
    format('insert into public.roll_call_marks (facility_id, name, code, position) values (%s, %L, ''x1'', 5)',
      v_fac_a, (select name from public.roll_call_marks where id = v_mark_a)),
    'duplicate roll_call_marks name in same Facility fails', '23505'
  );
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_marks (facility_id, name, code, position) values (%s, %L, ''lt'', 5)',
      v_fac_a, pg_temp.unique_name('Other')),
    'duplicate roll_call_marks code in same Facility fails', '23505'
  );
  perform pg_temp.assert(v_present_a <> v_present_b and v_absent_a <> v_absent_b,
    'Facility A and Facility B have distinct seeded mark ids');

  -- Direct deletion or key change on seeded marks is blocked while Facility exists; ON DELETE CASCADE on Facility delete succeeds.
  perform pg_temp.assert_raises(
    format('delete from public.roll_call_marks where id = %s', v_present_a),
    'cannot delete seeded mark while Facility exists', '23514'
  );
  perform pg_temp.assert_raises(
    format('update public.roll_call_marks set key = ''absent'' where id = %s', v_present_a),
    'cannot change seeded mark key', '23514'
  );

  insert into public.facilities (name, is_active)
  values (pg_temp.unique_name('Att Cascade'), true)
  returning id into v_fac_cascade;
  perform public.attendance_seed_facility(v_fac_cascade);
  delete from public.facilities where id = v_fac_cascade;
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_marks where facility_id = v_fac_cascade),
    0, 'deleting an unused Facility cascades over its seeded marks and settings'
  );

  -- Per-Facility mark ordering: reordering in Facility A does not disturb Facility B.
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_marks (facility_id, name, code, position) values (%s, %L, ''e9'', 1)',
      v_fac_a, pg_temp.unique_name('Too Early')),
    'cannot insert custom mark above absent in Facility A', '23514'
  );
  perform pg_temp.act_as(v_fadmin_a);
  perform pg_temp.assert_eq(public.move_roll_call_mark(v_mark_a, true), true,
    'Facility A admin moves custom mark above excused');
  perform pg_temp.assert_eq(
    (select position from public.roll_call_marks where id = v_mark_a), 3,
    'Facility A mark moved to position 3'
  );
  perform pg_temp.act_as(v_fadmin_b);
  perform pg_temp.assert_eq(
    (select position from public.roll_call_marks where id = v_mark_b), 4,
    'Facility B mark position remained 4'
  );
  perform pg_temp.assert_raises(
    format('select public.move_roll_call_mark(%s, true)', v_mark_a),
    'Facility B admin cannot move Facility A mark', '22023'
  );
  perform pg_temp.assert_raises(
    format('select public.move_roll_call_title(%s, true)', v_title_a),
    'Facility B admin cannot move Facility A title', '22023'
  );

  -- Create Mark link in Facility A and saved/open Roll calls in both Facilities + inactive Facility.
  perform pg_temp.act_as_owner();
  insert into public.roll_call_mark_locations (facility_id, mark_id, location_id)
  values (v_fac_a, v_mark_a, v_loc_a)
  returning id into v_mark_link_id;

  perform pg_temp.act_as(v_staff_a);
  v_rc_a_saved := public.start_roll_call(v_title_a, 'selection', null, jsonb_build_array(
    jsonb_build_object('student_id', v_stu_a, 'block_label', 'Home A', 'block_source', 'exception',
      'block_location_name', 'Home A', 'block_location_id', v_loc_a),
    jsonb_build_object('student_id', v_stu_a2, 'block_label', 'Facility', 'block_source', 'default')
  ));
  update public.roll_call_students set mark_id = v_present_a
    where roll_call_id = v_rc_a_saved and student_id = v_stu_a;
  update public.roll_call_students set mark_id = v_absent_a
    where roll_call_id = v_rc_a_saved and student_id = v_stu_a2;
  perform public.save_roll_call(v_rc_a_saved);

  v_rc_a_open := public.start_roll_call(v_title_a2, 'selection', null, jsonb_build_array(
    jsonb_build_object('student_id', v_stu_a)
  ));

  perform pg_temp.act_as(v_staff_b);
  v_rc_b_saved := public.start_roll_call(v_title_b, 'selection', null, jsonb_build_array(
    jsonb_build_object('student_id', v_stu_b, 'block_label', 'Home B', 'block_source', 'exception',
      'block_location_name', 'Home B', 'block_location_id', v_loc_b)
  ));
  update public.roll_call_students set mark_id = v_absent_b
    where roll_call_id = v_rc_b_saved and student_id = v_stu_b;
  perform public.save_roll_call(v_rc_b_saved);

  v_rc_b_open := public.start_roll_call(v_title_b, 'selection', null, jsonb_build_array(
    jsonb_build_object('student_id', v_stu_b)
  ));

  perform pg_temp.act_as_owner();
  insert into public.roll_calls (facility_id, title_id) values (v_fac_inactive, v_title_inact)
  returning id into v_rc_inact;
  insert into public.roll_call_students (facility_id, roll_call_id, student_id, mark_id)
  values (v_fac_inactive, v_rc_inact, v_stu_inact_fac, pg_temp.mark('present', v_fac_inactive));

  -- ── 3. facility_id immutability on all 6 Attendance tables ──
  perform pg_temp.assert_raises(
    format('update public.attendance_settings set facility_id = %s where facility_id = %s', v_fac_b, v_fac_a),
    'attendance_settings.facility_id is immutable', '23514'
  );
  perform pg_temp.assert_raises(
    format('update public.roll_call_titles set facility_id = %s where id = %s', v_fac_b, v_title_a),
    'roll_call_titles.facility_id is immutable', '23514'
  );
  perform pg_temp.assert_raises(
    format('update public.roll_call_marks set facility_id = %s where id = %s', v_fac_b, v_mark_a),
    'roll_call_marks.facility_id is immutable', '23514'
  );
  perform pg_temp.assert_raises(
    format('update public.roll_call_mark_locations set facility_id = %s where id = %s', v_fac_b, v_mark_link_id),
    'roll_call_mark_locations.facility_id is immutable', '23514'
  );
  perform pg_temp.assert_raises(
    format('update public.roll_calls set facility_id = %s where id = %s', v_fac_b, v_rc_a_open),
    'roll_calls.facility_id is immutable', '23514'
  );
  perform pg_temp.assert_raises(
    format('update public.roll_call_students set facility_id = %s where roll_call_id = %s and student_id = %s',
      v_fac_b, v_rc_a_open, v_stu_a),
    'roll_call_students.facility_id is immutable', '23514'
  );

  -- ── 4. Same-Facility FK and block_location_id invariants ──
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_mark_locations (facility_id, mark_id, location_id) values (%s, %s, %s)',
      v_fac_a, v_mark_a, v_loc_b),
    'roll_call_mark_locations rejects cross-Facility location', '23503'
  );
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_mark_locations (facility_id, mark_id, location_id) values (%s, %s, %s)',
      v_fac_a, v_mark_b, v_loc_a2),
    'roll_call_mark_locations rejects cross-Facility mark', '23503'
  );
  perform pg_temp.assert_raises(
    format('insert into public.roll_calls (facility_id, title_id) values (%s, %s)', v_fac_a, v_title_b),
    'roll_calls rejects cross-Facility title', '23503'
  );
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_students (facility_id, roll_call_id, student_id) values (%s, %s, %s)',
      v_fac_a, v_rc_a_open, v_stu_b),
    'roll_call_students rejects cross-Facility student', '23503'
  );
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_students (facility_id, roll_call_id, student_id) values (%s, %s, %s)',
      v_fac_b, v_rc_a_open, v_stu_b),
    'roll_call_students rejects cross-Facility roll_call', '23503'
  );
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_students (facility_id, roll_call_id, student_id, mark_id) values (%s, %s, %s, %s)',
      v_fac_a, v_rc_a_open, v_stu_a2, v_present_b),
    'roll_call_students rejects cross-Facility mark', '23503'
  );
  perform pg_temp.assert_raises(
    format('insert into public.roll_call_students (facility_id, roll_call_id, student_id, block_source, block_location_id) values (%s, %s, %s, ''exception'', %s)',
      v_fac_a, v_rc_a_open, v_stu_a2, v_loc_b),
    'roll_call_students rejects cross-Facility block_location_id', '23514'
  );

  -- ── 5. Two-Facility isolation across RLS, view, and every Attendance RPC ──
  -- Independent attendance_settings.
  perform pg_temp.act_as(v_fadmin_a);
  update public.attendance_settings set yellow_from = 60, green_from = 80 where facility_id = v_fac_a;
  update public.attendance_settings set yellow_from = 50 where facility_id = v_fac_b;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'facility_admin A cannot update Facility B attendance_settings');

  perform pg_temp.act_as(v_staff_b);
  perform pg_temp.assert_rows(
    'select yellow_from, green_from from public.attendance_settings',
    'select 75::smallint, 90::smallint',
    'staff B sees Facility B default Rate band levels'
  );
  perform pg_temp.assert_eq(
    public.roll_call_prefill_mark('exception', v_loc_a, v_fac_a),
    null::bigint,
    'staff B cannot probe Facility A Mark link via roll_call_prefill_mark'
  );
  perform pg_temp.assert(not public.location_in_facility(v_loc_a, v_fac_a),
    'staff B cannot probe Facility A Locations via location_in_facility');

  -- Staff A only sees Facility A rows across tables, views, and RPCs.
  perform pg_temp.act_as(v_staff_a);
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_titles), 2, 'staff A sees only Facility A titles');
  perform pg_temp.assert(public.location_in_facility(v_loc_a, v_fac_a) and not public.location_in_facility(v_loc_b, v_fac_b)
    and public.roll_call_prefill_mark('exception', v_loc_a, v_fac_a) is not null,
    'staff A gets answers about Facility A''s Locations and Mark links only');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_marks), 4, 'staff A sees only Facility A marks');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_mark_locations), 1, 'staff A sees only Facility A Mark links');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_calls), 2, 'staff A sees only Facility A roll_calls');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_summaries), 2, 'staff A sees only Facility A roll_call_summaries');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_students), 3, 'staff A sees only Facility A roll_call_students');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_mark_weights()), 4, 'staff A sees only Facility A mark weights');
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_candidates() where id = v_stu_b),
    0, 'staff A roll_call_candidates excludes Facility B students'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_groups() where id = v_grp_b),
    0, 'staff A roll_call_groups excludes Facility B groups'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_roster(v_rc_b_open)),
    0, 'staff A roll_call_roster hides Facility B roll call'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_blocks(v_rc_b_saved, null)),
    0, 'staff A roll_call_blocks hides Facility B blocks'
  );
  perform pg_temp.assert_eq(
    public.student_is_active(v_stu_b),
    null::boolean,
    'staff A student_is_active returns null for Facility B student'
  );
  perform pg_temp.assert_eq(public.can_use_roll_call(v_rc_b_open), false, 'staff A cannot use Facility B roll call');
  perform pg_temp.assert_raises(
    format('select public.can_read_roll_call(%s)', v_rc_b_saved),
    'authenticated staff cannot call internal can_read_roll_call', '42501'
  );
  perform pg_temp.assert_eq(public.save_roll_call(v_rc_b_open), false, 'staff A cannot save Facility B roll call');
  perform pg_temp.assert_eq(
    (select count(*)::int from public.saved_mark_counts(now() - interval '1 day', now() + interval '1 day')
     where roll_call_id = v_rc_b_saved),
    0, 'staff A saved_mark_counts excludes Facility B'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.roll_call_lists_used()
     where (list = 'title' and id = v_title_b)
        or (list = 'mark' and id in (v_mark_b, v_absent_b))),
    0, 'staff A roll_call_lists_used excludes Facility B'
  );

  -- Cross-Facility RPC writes fail for Facility A staff/admin.
  perform pg_temp.assert_raises(
    format('select public.start_roll_call(%s, ''selection'', null, jsonb_build_array(jsonb_build_object(''student_id'', %s)))',
      v_title_b, v_stu_a),
    'start_roll_call rejects cross-Facility title', '22023'
  );
  perform pg_temp.assert_raises(
    format('select public.start_roll_call(%s, ''selection'', null, jsonb_build_array(jsonb_build_object(''student_id'', %s)))',
      v_title_a, v_stu_b),
    'start_roll_call rejects cross-Facility student', '23503'
  );
  perform pg_temp.assert_raises(
    format('select public.set_roll_call_students(%s, ''selection'', null, jsonb_build_array(jsonb_build_object(''student_id'', %s)))',
      v_rc_b_open, v_stu_b),
    'set_roll_call_students rejects cross-Facility roll call', '22023'
  );
  perform pg_temp.assert_raises(
    format('select public.copy_roll_call(%s, jsonb_build_array(jsonb_build_object(''student_id'', %s)))',
      v_rc_b_saved, v_stu_b),
    'copy_roll_call rejects cross-Facility roll call', '22023'
  );
  perform pg_temp.assert_raises(
    format('select * from public.batch_update_roll_call_marks(jsonb_build_array(jsonb_build_object(''roll_call_id'', %s, ''student_id'', %s, ''expected_mark_id'', %s, ''mark_id'', %s)))',
      v_rc_b_saved, v_stu_b, v_absent_b, v_present_b),
    'batch_update_roll_call_marks rejects cross-Facility roll call', '22023'
  );
  perform pg_temp.assert_raises(
    format('select * from public.batch_update_roll_call_marks(jsonb_build_array(jsonb_build_object(''roll_call_id'', %s, ''student_id'', %s, ''expected_mark_id'', %s, ''mark_id'', %s)))',
      v_rc_a_saved, v_stu_a, v_present_a, v_present_b),
    'batch_update_roll_call_marks rejects cross-Facility mark', '22023'
  );

  perform pg_temp.act_as(v_fadmin_a);
  perform pg_temp.assert_raises(
    format('select public.set_roll_call_mark_locations(%s, array[%s]::bigint[])', v_mark_a, v_loc_b),
    'set_roll_call_mark_locations rejects cross-Facility location', '23503'
  );
  perform pg_temp.assert_raises(
    format('select public.set_roll_call_mark_locations(%s, array[%s]::bigint[])', v_mark_b, v_loc_b),
    'set_roll_call_mark_locations rejects cross-Facility mark', '22023'
  );
  perform pg_temp.assert_raises(
    format('select public.update_roll_call_mark(%s, ''Hijacked'', ''#000000'', ''hj'')', v_mark_b),
    'update_roll_call_mark rejects cross-Facility mark', '22023'
  );

  -- Roll call taker A sees only Facility A's non-location Roll calls of today (open and saved), candidates, groups, titles, marks.
  perform pg_temp.act_as(v_u_taker_a);
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_titles), 2, 'taker A sees only Facility A titles');
  perform pg_temp.assert(public.location_in_facility(v_loc_a, v_fac_a) and not public.location_in_facility(v_loc_b, v_fac_b)
    and public.roll_call_prefill_mark('exception', v_loc_a, v_fac_a) is not null,
    'taker A gets answers about Facility A''s Locations and Mark links only');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_marks), 4, 'taker A sees only Facility A marks');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_calls), 2, 'taker A sees only Facility A''s open and saved roll_calls');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_candidates()), 2, 'taker A sees only Facility A candidates');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_groups()), 1, 'taker A sees only Facility A groups');
  perform pg_temp.assert_eq(public.can_use_roll_call(v_rc_b_open), false, 'taker A cannot use Facility B open roll call');
  perform pg_temp.assert_eq(public.student_is_active(v_stu_b), null::boolean, 'taker A student_is_active hides Facility B');

  -- My attendance and Rate band levels per Student account.
  perform pg_temp.act_as(v_u_stu_a);
  perform pg_temp.assert_rows(
    'select roll_call_id, mark_id, weight from public.my_attendance()',
    format('select %s::bigint, %s::bigint, 100::smallint', v_rc_a_saved, v_present_a),
    'student A my_attendance returns only own Facility A saved mark'
  );
  perform pg_temp.assert_rows(
    'select yellow_from, green_from from public.my_rate_levels()',
    'select 60::smallint, 80::smallint',
    'student A my_rate_levels returns exactly Facility A single row'
  );

  perform pg_temp.act_as(v_u_stu_b);
  perform pg_temp.assert_rows(
    'select roll_call_id, mark_id, weight from public.my_attendance()',
    format('select %s::bigint, %s::bigint, 0::smallint', v_rc_b_saved, v_absent_b),
    'student B my_attendance returns only own Facility B saved mark'
  );
  perform pg_temp.assert_rows(
    'select yellow_from, green_from from public.my_rate_levels()',
    'select 75::smallint, 90::smallint',
    'student B my_rate_levels returns exactly Facility B single row'
  );

  -- ── 6. Inactive-Facility blocking (including Roll call takers) ──
  perform pg_temp.act_as(v_fadmin_inact);
  perform pg_temp.assert_eq((select count(*)::int from public.attendance_settings), 0, 'inactive facility_admin reads no attendance_settings');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_titles), 0, 'inactive facility_admin reads no titles');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_marks), 0, 'inactive facility_admin reads no marks');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_calls), 0, 'inactive facility_admin reads no roll_calls');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_summaries), 0, 'inactive facility_admin reads no summaries');

  perform pg_temp.act_as(v_staff_inact);
  perform pg_temp.assert_eq(public.can_take_roll_calls(), false, 'inactive staff cannot take roll calls');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_candidates()), 0, 'inactive staff gets 0 candidates');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_mark_weights()), 0, 'inactive staff gets 0 weights');
  perform pg_temp.assert_eq((select count(*)::int from public.saved_mark_counts(now() - interval '1 day', now() + interval '1 day')), 0, 'inactive staff gets 0 counts');
  perform pg_temp.assert_raises(
    format('select public.start_roll_call(%s, ''selection'', null, jsonb_build_array(jsonb_build_object(''student_id'', %s)))',
      v_title_inact, v_stu_inact_fac),
    'inactive staff cannot start_roll_call', '42501'
  );

  perform pg_temp.act_as(v_u_taker_inact);
  perform pg_temp.assert_eq(public.is_roll_call_taker(), false, 'inactive taker is_roll_call_taker is false');
  perform pg_temp.assert_eq(public.can_take_roll_calls(), false, 'inactive taker can_take_roll_calls is false');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_titles), 0, 'inactive taker reads no titles');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_marks), 0, 'inactive taker reads no marks');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_candidates()), 0, 'inactive taker gets 0 candidates');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_groups()), 0, 'inactive taker gets 0 groups');
  perform pg_temp.assert_eq(public.student_is_active(v_stu_inact_fac), null::boolean, 'inactive taker student_is_active is null');
  perform pg_temp.assert_raises(
    format('select public.start_roll_call(null, ''selection'', null, jsonb_build_array(jsonb_build_object(''student_id'', %s)))',
      v_stu_inact_fac),
    'inactive taker cannot start_roll_call', '42501'
  );

  perform pg_temp.act_as(v_u_stu_inact);
  perform pg_temp.assert_eq((select count(*)::int from public.my_attendance()), 0, 'inactive Facility student gets 0 my_attendance');
  perform pg_temp.assert_eq((select count(*)::int from public.my_rate_levels()), 0, 'inactive Facility student gets 0 my_rate_levels');

  -- ── 7. system_admin denial on all Attendance tables, views, and RPCs ──
  perform pg_temp.act_as(v_sysadmin);
  perform pg_temp.assert_eq((select count(*)::int from public.attendance_settings), 0, 'system_admin reads no attendance_settings');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_titles), 0, 'system_admin reads no roll_call_titles');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_marks), 0, 'system_admin reads no roll_call_marks');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_mark_locations), 0, 'system_admin reads no roll_call_mark_locations');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_calls), 0, 'system_admin reads no roll_calls');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_students), 0, 'system_admin reads no roll_call_students');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_summaries), 0, 'system_admin reads no roll_call_summaries');
  perform pg_temp.assert_eq(public.can_take_roll_calls(), false, 'system_admin can_take_roll_calls is false');
  perform pg_temp.assert_eq(public.can_use_roll_call(v_rc_a_open), false, 'system_admin can_use_roll_call is false');
  perform pg_temp.assert_raises(
    format('select public.can_read_roll_call(%s)', v_rc_a_saved),
    'system_admin cannot call internal can_read_roll_call', '42501'
  );
  perform pg_temp.assert_eq(public.save_roll_call(v_rc_a_open), false, 'system_admin save_roll_call returns false');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_mark_weights()), 0, 'system_admin gets 0 weights');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_candidates()), 0, 'system_admin gets 0 candidates');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_groups()), 0, 'system_admin gets 0 groups');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_roster(v_rc_a_saved)), 0, 'system_admin gets 0 roster');
  perform pg_temp.assert_eq((select count(*)::int from public.roll_call_blocks(v_rc_a_saved, null)), 0, 'system_admin gets 0 blocks');
  perform pg_temp.assert_eq((select count(*)::int from public.saved_mark_counts(now() - interval '1 day', now() + interval '1 day')), 0, 'system_admin gets 0 counts');
  perform pg_temp.assert_eq((select count(*)::int from public.my_attendance()), 0, 'system_admin gets 0 my_attendance');
  perform pg_temp.assert_eq((select count(*)::int from public.my_rate_levels()), 0, 'system_admin gets 0 my_rate_levels');
  perform pg_temp.assert_raises(
    format('select public.start_roll_call(%s, ''selection'', null, jsonb_build_array(jsonb_build_object(''student_id'', %s)))',
      v_title_a, v_stu_a),
    'system_admin cannot start_roll_call', '42501'
  );
  perform pg_temp.assert_raises(
    format('select public.move_roll_call_title(%s, true)', v_title_a),
    'system_admin cannot move_roll_call_title', '42501'
  );
  perform pg_temp.assert_raises(
    format('select public.move_roll_call_mark(%s, true)', v_mark_a),
    'system_admin cannot move_roll_call_mark', '42501'
  );
  perform pg_temp.assert_raises(
    format('select public.set_roll_call_mark_locations(%s, array[%s]::bigint[])', v_mark_a, v_loc_a),
    'system_admin cannot set_roll_call_mark_locations', '42501'
  );
  perform pg_temp.assert_raises(
    format('select * from public.batch_update_roll_call_marks(jsonb_build_array(jsonb_build_object(''roll_call_id'', %s, ''student_id'', %s, ''expected_mark_id'', %s, ''mark_id'', %s)))',
      v_rc_a_saved, v_stu_a, v_present_a, v_absent_a),
    'system_admin cannot batch_update_roll_call_marks', '42501'
  );

  -- ── 8. A Guest (ADR 0021) and a pending User of the Facility itself: it is theirs, and opens nothing ──
  -- What the catalogue can check of a Guest: client_functions.test.sql. These need real ids or today's
  -- Roll calls, and give staff something.
  perform pg_temp.act_as(v_staff_a);
  perform public.record_roll_call_working_on(v_rc_a_open);
  perform pg_temp.act_as(v_u_taker_a);
  perform pg_temp.assert(
    public.student_is_active(v_stu_a)
      and exists (select 1 from public.roll_call_titles_used_today())
      and exists (select 1 from public.roll_calls_used_today())
      and exists (select 1 from public.roll_calls_working_on(array[v_rc_a_open])),
    'a Roll call taker learns about today''s Roll calls and a Student');
  foreach v_who in array array[v_u_guest_a, v_u_pending_a] loop
    perform pg_temp.act_as(v_who);
    perform pg_temp.assert(not public.location_in_facility(v_loc_a, v_fac_a),
      'a Guest or pending User cannot probe Locations');
    perform pg_temp.assert_eq(public.roll_call_prefill_mark('exception', v_loc_a, v_fac_a), null::bigint,
      'nor Mark links');
    perform pg_temp.assert(not public.can_use_roll_call(v_rc_a_open), 'nor use a Roll call');
    perform pg_temp.assert(not public.save_roll_call(v_rc_a_open), 'nor save one');
    perform pg_temp.assert(not public.set_roll_call_date(v_rc_a_open, now()), 'nor date one');
    perform pg_temp.assert_raises(format('select public.copy_roll_call(%s, ''[]'')', v_rc_a_open),
      'nor copy one', '22023');
    perform pg_temp.assert_raises(
      format('select public.update_roll_call_mark(%s, ''X'', ''#000000'', ''X'')', v_mark_a),
      'nor change a mark', '22023');
    perform pg_temp.assert_eq((select count(*)::int from public.roll_call_roster(v_rc_a_open)), 0, 'nor read a roster');
    perform pg_temp.assert(public.roll_call_starter_name(v_rc_a_open) is null, 'nor learn who started one');
    perform pg_temp.assert(public.student_is_active(v_stu_a) is null, 'nor whether a Student is active');
    perform pg_temp.assert_eq((select count(*)::int from public.roll_call_titles_used_today()), 0, 'nor today''s titles');
    perform pg_temp.assert_eq((select count(*)::int from public.roll_calls_used_today()), 0, 'nor today''s Roll calls');
    perform pg_temp.assert_eq((select count(*)::int from public.roll_calls_working_on(array[v_rc_a_open])), 0,
      'nor who is working on one');
    perform public.record_roll_call_working_on(v_rc_a_open);
  end loop;
  perform pg_temp.act_as_owner();
  perform pg_temp.assert(
    not exists (select 1 from public.roll_call_working_on where user_id in (v_u_guest_a, v_u_pending_a)),
    'nor count as working on one');
  perform pg_temp.assert(
    (select status = 'open' and started_by is not null from public.roll_calls where id = v_rc_a_open),
    'the Roll call is as it was, and had something to give away');
end;
$body$;
