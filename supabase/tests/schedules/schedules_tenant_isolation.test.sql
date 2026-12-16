-- Schedules Module multi-tenancy isolation, same-Facility DB invariants,
-- schedules_seed_facility(), system_admin denial, and inactive-Facility blocking (#302).

do $body$
declare
  v_fac_a          bigint := pg_temp.create_facility('Sched Alpha', true);
  v_fac_b          bigint := pg_temp.create_facility('Sched Beta', true);
  v_fac_inactive   bigint := pg_temp.create_facility('Sched Inactive', false);
  v_fac_raw        bigint;

  v_fadmin_a       uuid := pg_temp.create_user('facility_admin', v_fac_a);
  v_legacy_admin_a uuid := pg_temp.create_user('admin', v_fac_a);
  v_staff_a        uuid := pg_temp.create_user('staff', v_fac_a);
  v_fadmin_b       uuid := pg_temp.create_user('facility_admin', v_fac_b);
  v_staff_b        uuid := pg_temp.create_user('staff', v_fac_b);
  v_fadmin_inact   uuid := pg_temp.create_user('facility_admin', v_fac_inactive);
  v_staff_inact    uuid := pg_temp.create_user('staff', v_fac_inactive);
  v_sysadmin       uuid := pg_temp.create_user('system_admin', null);

  v_stu_a          bigint := pg_temp.create_student('Ada', 'Alpha', true, false, v_fac_a);
  v_stu_b          bigint := pg_temp.create_student('Grace', 'Beta', true, false, v_fac_b);
  v_stu_b_fresh    bigint := pg_temp.create_student('Fresh', 'Beta', true, false, v_fac_b);
  v_stu_inact_fac  bigint := pg_temp.create_student('Alan', 'InactiveFac', true, false, v_fac_inactive);

  v_u_stu_a        uuid := pg_temp.create_student_account(v_stu_a);
  v_u_stu_b        uuid := pg_temp.create_student_account(v_stu_b);
  v_u_stu_inact    uuid := pg_temp.create_student_account(v_stu_inact_fac);

  v_fac_loc_a      bigint := pg_temp.facility_id(v_fac_a);
  v_uni_loc_a      bigint := pg_temp.uni_id(v_fac_a);
  v_fac_loc_b      bigint := pg_temp.facility_id(v_fac_b);
  v_uni_loc_b      bigint := pg_temp.uni_id(v_fac_b);

  v_loc_a          bigint := pg_temp.create_location('Shared Room', v_fac_a);
  v_loc_b          bigint;

  v_grp_a          bigint := pg_temp.create_group('Alpha Study', array[v_stu_a]::bigint[], v_fac_a);
  v_grp_b          bigint := pg_temp.create_group('Beta Study', array[v_stu_b]::bigint[], v_fac_b);

  v_uni_entry_a    bigint;
  v_uni_entry_b    bigint;
  v_grp_entry_a    bigint;
  v_grp_entry_b    bigint;
  v_exc_a          bigint;
  v_exc_b          bigint;
  v_hp_a           bigint;
  v_hp_b           bigint;
  v_arch_a         bigint;
  v_arch_b         bigint;
  v_arch_entry_a   bigint;
  v_sub_a          bigint;
  v_sub_b          bigint;
  v_sub_entry_a    bigint;
  v_notif_a        bigint;
  v_notif_b        bigint;
  v_count          int;
begin
  -- ── 1. schedules_seed_facility() idempotency and privilege hygiene ──
  insert into public.facilities (name, is_active)
  values (pg_temp.unique_name('Raw Seeded'), true)
  returning id into v_fac_raw;

  perform public.schedules_seed_facility(v_fac_raw);
  perform pg_temp.assert_eq(
    (select count(*)::int from public.schedules_settings where facility_id = v_fac_raw and not holiday_mode and uni_plans_expected_from is null),
    1, 'schedules_seed_facility creates default schedules_settings'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.locations where facility_id = v_fac_raw and role in ('facility', 'uni')),
    2, 'schedules_seed_facility creates both system locations'
  );

  -- Rename system locations and create custom locations named 'Facility' / 'Uni', then re-run seed: must stay idempotent.
  update public.locations set name = pg_temp.unique_name('Main House') where facility_id = v_fac_raw and role = 'facility';
  update public.locations set name = pg_temp.unique_name('Campus') where facility_id = v_fac_raw and role = 'uni';
  insert into public.locations (facility_id, name) values (v_fac_raw, 'Facility'), (v_fac_raw, 'Uni');
  perform public.schedules_seed_facility(v_fac_raw);
  perform pg_temp.assert_eq(
    (select count(*)::int from public.locations where facility_id = v_fac_raw and role in ('facility', 'uni')),
    2, 'schedules_seed_facility is idempotent even after renaming system locations'
  );

  -- Privilege hygiene: anon and authenticated cannot call schedules_seed_facility.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select public.schedules_seed_facility(%s)', v_fac_raw),
    'anon cannot call schedules_seed_facility', '42501'
  );
  perform pg_temp.act_as(v_fadmin_a);
  perform pg_temp.assert_raises(
    format('select public.schedules_seed_facility(%s)', v_fac_raw),
    'authenticated cannot call schedules_seed_facility', '42501'
  );

  -- ── 2. Per-Facility uniqueness & system-location protection ──
  perform pg_temp.act_as_owner();

  -- Same custom Location name allowed in Facility B as in Facility A; duplicate in same Facility fails.
  insert into public.locations (facility_id, name)
  values (v_fac_b, (select name from public.locations where id = v_loc_a))
  returning id into v_loc_b;

  perform pg_temp.assert_raises(
    format('insert into public.locations (facility_id, name) values (%s, %L)',
      v_fac_a, (select name from public.locations where id = v_loc_a)),
    'duplicate location name in same Facility fails', '23505'
  );

  -- Duplicate system role in same Facility fails, while each Facility has its own pair.
  perform pg_temp.assert_raises(
    format('insert into public.locations (facility_id, name, role) values (%s, %L, ''facility'')',
      v_fac_a, pg_temp.unique_name('Extra Facility')),
    'duplicate facility system location in same Facility fails', '23505'
  );
  perform pg_temp.assert_raises(
    format('insert into public.locations (facility_id, name, role) values (%s, %L, ''uni'')',
      v_fac_a, pg_temp.unique_name('Extra Uni')),
    'duplicate uni system location in same Facility fails', '23505'
  );
  perform pg_temp.assert(v_fac_loc_a <> v_fac_loc_b and v_uni_loc_a <> v_uni_loc_b,
    'Facility A and Facility B have distinct system location ids');

  -- Direct deletion or role change of a system location is blocked while its Facility exists.
  perform pg_temp.assert_raises(
    format('delete from public.locations where id = %s', v_fac_loc_a),
    'cannot delete system location while Facility exists', 'P0001'
  );
  perform pg_temp.assert_raises(
    format('update public.locations set role = ''uni'' where id = %s', v_fac_loc_a),
    'cannot change system location role', 'P0001'
  );

  -- Seed rows for immutability, FK, RLS, and RPC checks.
  v_uni_entry_a := pg_temp.add_uni_entry(v_stu_a, 1, '08:00', '12:00', 'Alpha Lecture');
  v_uni_entry_b := pg_temp.add_uni_entry(v_stu_b, 1, '08:00', '12:00', 'Beta Lecture');
  v_grp_entry_a := pg_temp.add_group_entry(v_grp_a, 1, '15:00', '17:00', v_loc_a, 'Alpha Study');
  v_grp_entry_b := pg_temp.add_group_entry(v_grp_b, 1, '15:00', '17:00', v_loc_b, 'Beta Study');
  v_exc_a := pg_temp.add_exception(v_stu_a, '2098-06-15 10:00 Europe/Berlin', '2098-06-15 11:00 Europe/Berlin', v_loc_a, 'Alpha Exc');
  v_exc_b := pg_temp.add_exception(v_stu_b, '2098-06-15 10:00 Europe/Berlin', '2098-06-15 11:00 Europe/Berlin', v_loc_b, 'Beta Exc');
  insert into public.holiday_periods (facility_id, first_day, last_day, name)
  values (v_fac_a, '2098-07-01', '2098-07-05', 'Alpha Break') returning id into v_hp_a;
  insert into public.holiday_periods (facility_id, first_day, last_day, name)
  values (v_fac_b, '2098-08-01', '2098-08-05', 'Beta Break') returning id into v_hp_b;
  v_arch_a := pg_temp.create_group_plan_archive(v_grp_a, 'Alpha Archive');
  v_arch_b := pg_temp.create_group_plan_archive(v_grp_b, 'Beta Archive');
  v_arch_entry_a := pg_temp.add_group_plan_archive_entry(v_arch_a, 2, '15:00', '17:00', v_loc_a, 'Alpha Archived');
  perform pg_temp.add_group_plan_archive_entry(v_arch_b, 2, '15:00', '17:00', v_loc_b, 'Beta Archived');

  perform pg_temp.act_as(v_u_stu_a);
  v_sub_a := public.submit_uni_plan('[{"weekday": 2, "start_time": "09:00", "end_time": "10:00", "title": "Sub A"}]'::jsonb);
  perform pg_temp.act_as(v_u_stu_b);
  v_sub_b := public.submit_uni_plan('[{"weekday": 2, "start_time": "09:00", "end_time": "10:00", "title": "Sub B"}]'::jsonb);
  perform pg_temp.act_as_owner();

  select id into v_sub_entry_a from public.uni_plan_submission_entries where submission_id = v_sub_a limit 1;

  -- ── 3. facility_id immutability on all 11 Schedules tables ──
  perform pg_temp.assert_raises(
    format('update public.schedules_settings set facility_id = %s where facility_id = %s', v_fac_b, v_fac_a),
    'schedules_settings.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.locations set facility_id = %s where id = %s', v_fac_b, v_loc_a),
    'locations.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.holiday_periods set facility_id = %s where id = %s', v_fac_b, v_hp_a),
    'holiday_periods.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.student_schedule_entries set facility_id = %s where id = %s', v_fac_b, v_uni_entry_a),
    'student_schedule_entries.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.group_schedule_entries set facility_id = %s where id = %s', v_fac_b, v_grp_entry_a),
    'group_schedule_entries.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.student_exceptions set facility_id = %s where id = %s', v_fac_b, v_exc_a),
    'student_exceptions.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.uni_plan_submissions set facility_id = %s where id = %s', v_fac_b, v_sub_a),
    'uni_plan_submissions.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.uni_plan_submission_entries set facility_id = %s where id = %s', v_fac_b, v_sub_entry_a),
    'uni_plan_submission_entries.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.group_plan_archives set facility_id = %s where id = %s', v_fac_b, v_arch_a),
    'group_plan_archives.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.group_plan_archive_entries set facility_id = %s where id = %s', v_fac_b, v_arch_entry_a),
    'group_plan_archive_entries.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.student_uni_plan_changes set facility_id = %s where student_id = %s', v_fac_b, v_stu_a),
    'student_uni_plan_changes.facility_id is immutable', '23514');

  -- ── 4. Same-Facility foreign key invariants ──
  perform pg_temp.assert_raises(
    format('insert into public.student_schedule_entries (facility_id, student_id, weekday, start_time, end_time) values (%s, %s, 1, ''09:00'', ''10:00'')',
      v_fac_a, v_stu_b),
    'student_schedule_entries rejects cross-Facility student', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.group_schedule_entries (facility_id, group_id, weekday, start_time, end_time, location_id) values (%s, %s, 1, ''09:00'', ''10:00'', %s)',
      v_fac_a, v_grp_a, v_loc_b),
    'group_schedule_entries rejects cross-Facility location', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.group_schedule_entries (facility_id, group_id, weekday, start_time, end_time, location_id) values (%s, %s, 1, ''09:00'', ''10:00'', %s)',
      v_fac_a, v_grp_b, v_loc_a),
    'group_schedule_entries rejects cross-Facility group', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.student_exceptions (facility_id, student_id, starts_at, ends_at, location_id, title) values (%s, %s, ''2098-06-16 09:00 Europe/Berlin'', ''2098-06-16 10:00 Europe/Berlin'', %s, ''Cross'')',
      v_fac_a, v_stu_a, v_loc_b),
    'student_exceptions rejects cross-Facility location', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.student_exceptions (facility_id, student_id, starts_at, ends_at, location_id, title) values (%s, %s, ''2098-06-16 09:00 Europe/Berlin'', ''2098-06-16 10:00 Europe/Berlin'', %s, ''Cross'')',
      v_fac_a, v_stu_b, v_loc_a),
    'student_exceptions rejects cross-Facility student', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.uni_plan_submissions (facility_id, student_id, status, withdrawn_at) values (%s, %s, ''withdrawn'', now())',
      v_fac_a, v_stu_b),
    'uni_plan_submissions rejects cross-Facility student', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.uni_plan_submission_entries (facility_id, submission_id, weekday, start_time, end_time) values (%s, %s, 1, ''09:00'', ''10:00'')',
      v_fac_b, v_sub_a),
    'uni_plan_submission_entries rejects cross-Facility submission', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.group_plan_archives (facility_id, group_id, name) values (%s, %s, ''Cross'')',
      v_fac_a, v_grp_b),
    'group_plan_archives rejects cross-Facility group', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.group_plan_archive_entries (facility_id, archive_id, weekday, start_time, end_time, location_id) values (%s, %s, 1, ''09:00'', ''10:00'', %s)',
      v_fac_a, v_arch_a, v_loc_b),
    'group_plan_archive_entries rejects cross-Facility location', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.student_uni_plan_changes (facility_id, student_id, changed_at) values (%s, %s, now())',
      v_fac_a, v_stu_b_fresh),
    'student_uni_plan_changes rejects cross-Facility student', '23503');

  -- ── 5. Two-Facility isolation: independent Holiday mode, board resolution, RLS, and RPCs ──
  -- Turn Holiday mode ON only in Facility A (via facility_admin A, and verify legacy admin alias works too).
  perform pg_temp.act_as(v_legacy_admin_a);
  update public.schedules_settings set holiday_mode = true where facility_id = v_fac_a;
  perform pg_temp.act_as(v_fadmin_a);
  update public.schedules_settings set uni_plans_expected_from = '2098-01-01' where facility_id = v_fac_a;
  update public.schedules_settings set holiday_mode = false where facility_id = v_fac_b;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'facility_admin A cannot update Facility B schedules_settings');

  -- Facility A board sees ONLY stu_a, paused by Facility A Holiday mode -> Facility A's system location.
  perform pg_temp.act_as(v_staff_a);
  perform pg_temp.assert_eq((select manual from public.holiday_at('2098-06-16 09:00 Europe/Berlin')), true,
    'staff A sees Facility A Holiday mode ON');
  perform pg_temp.assert_eq((select count(*)::int from public.holiday_periods), 1,
    'staff A reads only Facility A holiday_periods');
  perform pg_temp.assert_eq((select count(*)::int from public.locations), 3,
    'staff A reads only Facility A locations (2 system + 1 custom)');
  perform pg_temp.assert_rows(
    $$ select student_id, location_id, source from public.board_at('2098-06-16 09:00 Europe/Berlin') $$,
    format('values (%s::bigint, %s::bigint, ''default''::text)', v_stu_a, v_fac_loc_a),
    'board_at for staff A sees only Facility A student paused at Facility A default location'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.board_week('2098-06-16 09:00 Europe/Berlin') where student_id = v_stu_b),
    0, 'board_week for staff A excludes Facility B students'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.uni_plan_last_changed() where student_id = v_stu_b),
    0, 'uni_plan_last_changed() for staff A excludes Facility B students'
  );
  perform pg_temp.assert_eq(
    (select count(*)::int from public.uni_plan_last_changed(v_stu_b)),
    0, 'uni_plan_last_changed(stu_b) for staff A returns 0 rows'
  );

  -- Facility B board sees ONLY Facility B students, NOT paused by Facility A Holiday mode -> Uni plan at Facility B's Uni location.
  perform pg_temp.act_as(v_staff_b);
  perform pg_temp.assert_eq((select manual from public.holiday_at('2098-06-16 09:00 Europe/Berlin')), false,
    'staff B sees Facility B Holiday mode OFF');
  perform pg_temp.assert_rows(
    $$ select student_id, location_id, source from public.board_at('2098-06-16 09:00 Europe/Berlin') $$,
    format(
      'values (%s::bigint, %s::bigint, ''uni_plan''::text), (%s::bigint, %s::bigint, ''default''::text)',
      v_stu_b, v_uni_loc_b, v_stu_b_fresh, v_fac_loc_b
    ),
    'board_at for staff B resolves Facility B students at Facility B locations'
  );
  perform pg_temp.assert_rows(
    $$ select student_id, change_at, location_id, source from public.board_next('2098-06-16 07:00 Europe/Berlin') $$,
    format('values (%s::bigint, ''2098-06-16 08:00 Europe/Berlin''::timestamptz, %s::bigint, ''uni_plan''::text)', v_stu_b, v_uni_loc_b),
    'board_next for staff B resolves only Facility B transitions'
  );

  -- Student A sees own Facility A Holiday mode & own blocks; Student B sees own Uni plan.
  perform pg_temp.act_as(v_u_stu_a);
  perform pg_temp.assert_eq((select manual from public.holiday_at('2098-06-16 09:00 Europe/Berlin')), true,
    'student A sees Facility A Holiday mode ON');
  perform pg_temp.assert_rows(
    $$ select student_id, location_id, source from public.board_at('2098-06-16 09:00 Europe/Berlin') $$,
    format('values (%s::bigint, %s::bigint, ''default''::text)', v_stu_a, v_fac_loc_a),
    'student A board_at resolves at Facility A default location'
  );
  perform pg_temp.act_as(v_u_stu_b);
  perform pg_temp.assert_rows(
    $$ select student_id, location_id, source from public.board_at('2098-06-16 09:00 Europe/Berlin') $$,
    format('values (%s::bigint, %s::bigint, ''uni_plan''::text)', v_stu_b, v_uni_loc_b),
    'student B board_at resolves at Facility B Uni location'
  );

  -- Cross-Facility RPC rejections.
  perform pg_temp.act_as(v_staff_a);
  perform pg_temp.assert_raises(
    format('select public.confirm_uni_plan_submission(%s)', v_sub_b),
    'staff A cannot confirm Facility B submission', 'P0002');
  perform pg_temp.assert_raises(
    format('select public.reject_uni_plan_submission(%s, ''cross'')', v_sub_b),
    'staff A cannot reject Facility B submission', 'P0002');
  perform pg_temp.assert_raises(
    format('select public.archive_group_plan(%s, ''cross'')', v_grp_b),
    'staff A cannot archive Facility B group plan', '23503');
  perform pg_temp.assert_raises(
    format('select public.activate_group_plan_archive(%s, null, false)', v_arch_b),
    'staff A cannot activate Facility B group plan archive', '23503');

  perform pg_temp.act_as(v_u_stu_a);
  perform pg_temp.assert_raises(
    format('select public.withdraw_uni_plan_submission(%s)', v_sub_b),
    'student A cannot withdraw Facility B submission', 'P0002');

  -- Notification settle trigger scopes to the submission's Facility.
  perform pg_temp.act_as_owner();
  insert into public.notifications (facility_id, user_id, module, kind, link, settle_key)
  values (v_fac_a, v_staff_a, 'schedules', 'uni_plan_submission_waiting', '/submissions', 'uni-plan-submission:' || v_sub_a)
  returning id into v_notif_a;
  insert into public.notifications (facility_id, user_id, module, kind, link, settle_key)
  values (v_fac_b, v_staff_b, 'schedules', 'uni_plan_submission_waiting', '/submissions', 'uni-plan-submission:' || v_sub_a)
  returning id into v_notif_b;

  perform pg_temp.act_as(v_staff_a);
  perform public.confirm_uni_plan_submission(v_sub_a);
  perform pg_temp.act_as_owner();
  perform pg_temp.assert(
    (select settled_at is not null from public.notifications where id = v_notif_a),
    'confirming submission A settles Facility A notification'
  );
  perform pg_temp.assert(
    (select settled_at is null from public.notifications where id = v_notif_b),
    'confirming submission A does not settle notifications in Facility B'
  );

  -- ── 6. system_admin denial & inactive-Facility blocking across all Schedules tables & RPCs ──
  for v_count in 1..4 loop
    if v_count = 1 then
      perform pg_temp.act_as(v_sysadmin);
    elsif v_count = 2 then
      perform pg_temp.act_as(v_fadmin_inact);
    elsif v_count = 3 then
      perform pg_temp.act_as(v_staff_inact);
    else
      perform pg_temp.act_as(v_u_stu_inact);
    end if;

    perform pg_temp.assert_eq((select count(*)::int from public.schedules_settings), 0, 'denied role sees 0 schedules_settings');
    perform pg_temp.assert_eq((select count(*)::int from public.locations), 0, 'denied role sees 0 locations');
    perform pg_temp.assert_eq((select count(*)::int from public.holiday_periods), 0, 'denied role sees 0 holiday_periods');
    perform pg_temp.assert_eq((select count(*)::int from public.student_schedule_entries), 0, 'denied role sees 0 student_schedule_entries');
    perform pg_temp.assert_eq((select count(*)::int from public.group_schedule_entries), 0, 'denied role sees 0 group_schedule_entries');
    perform pg_temp.assert_eq((select count(*)::int from public.student_exceptions), 0, 'denied role sees 0 student_exceptions');
    perform pg_temp.assert_eq((select count(*)::int from public.uni_plan_submissions), 0, 'denied role sees 0 uni_plan_submissions');
    perform pg_temp.assert_eq((select count(*)::int from public.uni_plan_submission_entries), 0, 'denied role sees 0 uni_plan_submission_entries');
    perform pg_temp.assert_eq((select count(*)::int from public.group_plan_archives), 0, 'denied role sees 0 group_plan_archives');
    perform pg_temp.assert_eq((select count(*)::int from public.group_plan_archive_entries), 0, 'denied role sees 0 group_plan_archive_entries');

    perform pg_temp.assert_eq((select count(*)::int from public.holiday_at()), 0, 'denied role gets 0 holiday_at rows');
    perform pg_temp.assert_eq((select count(*)::int from public.travel_windows()), 0, 'denied role gets 0 travel_windows rows');
    perform pg_temp.assert_eq((select count(*)::int from public.board_at()), 0, 'denied role gets 0 board_at rows');
    perform pg_temp.assert_eq((select count(*)::int from public.board_next()), 0, 'denied role gets 0 board_next rows');
    perform pg_temp.assert_eq((select count(*)::int from public.board_week()), 0, 'denied role gets 0 board_week rows');

    perform pg_temp.assert_raises('select * from public.uni_plan_last_changed()',
      'denied role cannot call uni_plan_last_changed', '42501');
    perform pg_temp.assert_raises($$ select public.submit_uni_plan('[]') $$,
      'denied role cannot call submit_uni_plan', '42501');
    perform pg_temp.assert_raises(format('select public.withdraw_uni_plan_submission(%s)', v_sub_b),
      'denied role cannot call withdraw_uni_plan_submission', 'P0002');
    perform pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', v_sub_b),
      'denied role cannot call confirm_uni_plan_submission', '42501');
    perform pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', v_sub_b),
      'denied role cannot call reject_uni_plan_submission', '42501');
    perform pg_temp.assert_raises(format('select public.archive_group_plan(%s, null)', v_grp_a),
      'denied role cannot call archive_group_plan', '42501');
    perform pg_temp.assert_raises(format('select public.activate_group_plan_archive(%s, null, false)', v_arch_a),
      'denied role cannot call activate_group_plan_archive', '42501');

    perform pg_temp.assert_raises(
      $$ insert into public.locations (name) values ('DeniedLoc') $$,
      'denied role cannot insert locations', '42501');
    perform pg_temp.assert_raises(
      $$ insert into public.holiday_periods (first_day, last_day) values ('2098-09-01', '2098-09-02') $$,
      'denied role cannot insert holiday_periods', '42501');
    perform pg_temp.assert_raises(
      format('insert into public.student_schedule_entries (student_id, weekday, start_time, end_time) values (%s, 1, ''09:00'', ''10:00'')', v_stu_a),
      'denied role cannot insert student_schedule_entries', '42501');
    perform pg_temp.assert_raises(
      format('insert into public.group_schedule_entries (group_id, weekday, start_time, end_time, location_id) values (%s, 1, ''09:00'', ''10:00'', %s)', v_grp_a, v_loc_a),
      'denied role cannot insert group_schedule_entries', '42501');
    perform pg_temp.assert_raises(
      format('insert into public.student_exceptions (student_id, starts_at, ends_at, location_id, title) values (%s, ''2098-06-16 09:00 Europe/Berlin'', ''2098-06-16 10:00 Europe/Berlin'', %s, ''No'')', v_stu_a, v_loc_a),
      'denied role cannot insert student_exceptions', '42501');
  end loop;
end $body$;
