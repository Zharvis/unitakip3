-- Core "User waiting for approval" Notification: the `facility_admins` audience, and settling the
-- waiting Notification when the pending User is approved, leaves their Facility or is removed.

do $$
declare
  v_fac_a     bigint := pg_temp.create_facility('Oak');
  v_fac_b     bigint := pg_temp.create_facility('Maple');
  v_admin_a1  uuid := pg_temp.create_user('facility_admin', v_fac_a);
  v_admin_a2  uuid := pg_temp.create_user('facility_admin', v_fac_a);
  v_staff_a   uuid := pg_temp.create_user('staff', v_fac_a);
  v_student_a uuid := pg_temp.create_user('student', v_fac_a);
  v_admin_b   uuid := pg_temp.create_user('facility_admin', v_fac_b);
  v_pending1  uuid := pg_temp.create_user('pending', v_fac_a);
  v_pending2  uuid := pg_temp.create_user('pending', v_fac_a);
  v_pending3  uuid := pg_temp.create_user('pending', v_fac_a);
  v_unsettled int;
begin
  perform pg_temp.act_as_service_role();

  -- ── 1. facility_admins reaches only the Facility's admins ─────────────────
  perform pg_temp.assert_rows(
    format(
      'select user_id from public.send_notifications(''core'', ''user_waiting'', ''facility_admins'', p_link => ''/administration/users'', p_settle_key => %L, p_facility_id => %s)',
      'user-waiting:' || v_pending1, v_fac_a
    ),
    format('values (%L::uuid), (%L::uuid)', v_admin_a1, v_admin_a2),
    'facility_admins delivers to the Facility''s admins only, not staff, students, pending or other Facilities'
  );
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''bad'', ''facility_admins'', p_audience_user_id => %L, p_link => ''/x'', p_facility_id => %s)', v_staff_a, v_fac_a),
    'facility_admins with user_id fails', '22023');
  -- Never a guessed Facility: without p_facility_id there is no Facility whose admins to reach.
  perform pg_temp.assert_raises(
    'select * from public.send_notifications(''core'', ''user_waiting'', ''facility_admins'', p_link => ''/x'')',
    'facility_admins without p_facility_id fails', '22023');
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''user_waiting'', ''facility_admins'', p_exclude_user_id => %L, p_link => ''/x'')', v_admin_a1),
    'facility_admins with only p_exclude_user_id fails', '22023');

  -- ── 2. Settled when the pending User is approved ──────────────────────────
  perform pg_temp.act_as_owner();
  update public.profiles set role = 'staff' where id = v_pending1;
  select count(*) into v_unsettled from public.notifications
  where module = 'core' and settle_key = 'user-waiting:' || v_pending1 and settled_at is null;
  perform pg_temp.assert_eq(v_unsettled, 0, 'approving a pending User settles their waiting Notification');

  -- ── 3. Settled when the pending User leaves the Facility ──────────────────
  perform pg_temp.act_as_service_role();
  perform public.send_notifications('core', 'user_waiting', 'facility_admins', p_link => '/administration/users',
    p_settle_key => 'user-waiting:' || v_pending2, p_facility_id => v_fac_a);
  perform pg_temp.act_as_owner();
  update public.profiles set facility_id = null where id = v_pending2;
  select count(*) into v_unsettled from public.notifications
  where module = 'core' and settle_key = 'user-waiting:' || v_pending2 and settled_at is null;
  perform pg_temp.assert_eq(v_unsettled, 0, 'leaving the Facility settles the waiting Notification');

  -- ── 4. Settled when the pending User is removed; others stay unsettled ────
  perform pg_temp.act_as_service_role();
  perform public.send_notifications('core', 'user_waiting', 'facility_admins', p_link => '/administration/users',
    p_settle_key => 'user-waiting:' || v_pending3, p_facility_id => v_fac_a);
  perform public.send_notifications('core', 'user_waiting', 'facility_admins', p_link => '/administration/users',
    p_settle_key => 'user-waiting:' || v_pending1, p_facility_id => v_fac_a);
  perform pg_temp.act_as_owner();
  update public.profiles set full_name = 'Renamed' where id = v_pending3;
  select count(*) into v_unsettled from public.notifications
  where module = 'core' and settle_key = 'user-waiting:' || v_pending3 and settled_at is null;
  perform pg_temp.assert_eq(v_unsettled, 2, 'other profile edits leave the waiting Notification unsettled');

  delete from public.profiles where id = v_pending3;
  select count(*) into v_unsettled from public.notifications
  where module = 'core' and settle_key = 'user-waiting:' || v_pending3 and settled_at is null;
  perform pg_temp.assert_eq(v_unsettled, 0, 'removing the pending User settles their waiting Notification');

  -- An approved User's later changes don't touch anyone else's waiting Notification.
  select count(*) into v_unsettled from public.notifications
  where module = 'core' and settle_key = 'user-waiting:' || v_pending1 and settled_at is null;
  perform pg_temp.assert_eq(v_unsettled, 2, 'a re-sent waiting Notification for another key stays unsettled');
end;
$$;
