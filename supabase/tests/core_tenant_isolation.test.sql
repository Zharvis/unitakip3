-- Core multi-tenancy isolation, same-Facility DB invariants, system_admin denial,
-- inactive-Facility blocking & cron skipping, and cross-Facility transfer privacy (#301).

do $body$
declare
  v_fac_a          bigint := pg_temp.create_facility('Isol Alpha', true);
  v_fac_b          bigint := pg_temp.create_facility('Isol Beta', true);
  v_fac_inactive   bigint := pg_temp.create_facility('Isol Inactive', false);

  v_fadmin_a       uuid := pg_temp.create_user('facility_admin', v_fac_a);
  v_staff_a        uuid := pg_temp.create_user('staff', v_fac_a);
  v_pending_a      uuid := pg_temp.create_user('pending', v_fac_a);

  v_fadmin_b       uuid := pg_temp.create_user('facility_admin', v_fac_b);
  v_staff_b        uuid := pg_temp.create_user('staff', v_fac_b);
  v_pending_b      uuid := pg_temp.create_user('pending', v_fac_b);

  v_fadmin_inact   uuid := pg_temp.create_user('facility_admin', v_fac_inactive);
  v_staff_inact    uuid := pg_temp.create_user('staff', v_fac_inactive);

  v_pending_none   uuid := pg_temp.create_user('pending', null);
  v_sysadmin       uuid := pg_temp.create_user('system_admin', null);

  v_stu_a          bigint := pg_temp.create_student('Ada', 'Alpha', true, false, v_fac_a);
  v_stu_b          bigint := pg_temp.create_student('Ada', 'Beta', true, false, v_fac_b);
  v_stu_inact_fac  bigint := pg_temp.create_student('Ada', 'InactiveFac', true, false, v_fac_inactive);

  v_u_stu_a        uuid := pg_temp.create_student_account(v_stu_a);
  v_u_stu_b        uuid := pg_temp.create_student_account(v_stu_b);
  v_u_stu_inact    uuid := pg_temp.create_student_account(v_stu_inact_fac);

  v_grp_a          bigint := pg_temp.create_group('Shared House Group', array[v_stu_a]::bigint[], v_fac_a);
  v_club_a         bigint := pg_temp.create_club('Shared Club', array[v_stu_a]::bigint[], v_fac_a);
  v_grp_b          bigint;
  v_club_b         bigint;

  v_cyc_a          bigint;
  v_cyc_b          bigint;

  v_ann_a          bigint;
  v_ann_b          bigint;
  v_ann_exp_a      bigint;
  v_ann_exp_inact  bigint;

  v_sched_a        public.scheduled_notifications;
  v_sched_inact    public.scheduled_notifications;

  v_notif_a        bigint;
  v_pub_stu_a      text;
  v_pub_grp_a      text;
  v_count          int;
  v_today          date := (now() at time zone 'Europe/Berlin')::date;

  -- Transfer privacy user
  v_transfer_stu_a bigint := pg_temp.create_student('Transfer', 'Alpha', true, false, v_fac_a);
  v_transfer_stu_b bigint := pg_temp.create_student('Transfer', 'Beta', true, false, v_fac_b);
  v_transfer_u     uuid := pg_temp.create_student_account(v_transfer_stu_a);
begin
  -- ── 1. app_settings: auto-created per Facility, isolated, immutable facility_id ──
  select count(*) into v_count from public.app_settings where facility_id in (v_fac_a, v_fac_b, v_fac_inactive);
  perform pg_temp.assert_eq(v_count, 3, 'every Facility gets an app_settings row automatically');

  perform pg_temp.assert_raises(
    format('update public.app_settings set facility_id = %s where facility_id = %s', v_fac_b, v_fac_a),
    'app_settings.facility_id is immutable', '23514');

  perform pg_temp.act_as(v_fadmin_a);
  perform pg_temp.assert_eq((select count(*)::int from public.app_settings), 1, 'facility_admin A reads only own app_settings');
  update public.app_settings set updated_at = now() where facility_id = v_fac_b;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'facility_admin A cannot update Facility B app_settings');

  perform pg_temp.act_as(v_sysadmin);
  perform pg_temp.assert_eq((select count(*)::int from public.app_settings), 0, 'system_admin sees 0 app_settings');

  perform pg_temp.act_as(v_fadmin_inact);
  perform pg_temp.assert_eq((select count(*)::int from public.app_settings), 0, 'inactive Facility sees 0 app_settings');

  -- ── 2. Per-Facility uniqueness & Cycle non-overlap vs global public_id uniqueness ──
  perform pg_temp.act_as_owner();

  -- Same Group and Club names are allowed in Facility B even though they exist in Facility A.
  insert into public.groups (facility_id, name, kind) values (v_fac_b, (select name from public.groups where id = v_grp_a), 'group')
    returning id into v_grp_b;
  insert into public.groups (facility_id, name, kind) values (v_fac_b, (select name from public.groups where id = v_club_a), 'club')
    returning id into v_club_b;

  -- Duplicate Group name in the SAME Facility fails (23505).
  perform pg_temp.assert_raises(
    format('insert into public.groups (facility_id, name, kind) values (%s, %L, ''group'')',
      v_fac_a, (select name from public.groups where id = v_grp_a)),
    'duplicate Group name in same Facility fails', '23505');

  -- Overlapping Cycles are allowed in different Facilities, blocked in the same Facility.
  insert into public.cycles (facility_id, first_day, last_day) values (v_fac_a, '2098-05-01', '2098-05-15')
    returning id into v_cyc_a;
  insert into public.cycles (facility_id, first_day, last_day) values (v_fac_b, '2098-05-01', '2098-05-15')
    returning id into v_cyc_b;
  perform pg_temp.assert_raises(
    format('insert into public.cycles (facility_id, first_day, last_day) values (%s, ''2098-05-10'', ''2098-05-20'')', v_fac_a),
    'overlapping Cycle in same Facility fails', '23P01');

  -- public_id stays globally unique across Facilities.
  select public_id into v_pub_stu_a from public.students where id = v_stu_a;
  select public_id into v_pub_grp_a from public.groups where id = v_grp_a;
  perform pg_temp.assert_raises(
    format('insert into public.students (facility_id, first_name, last_name, public_id) values (%s, ''Dup'', ''Pub'', %L)', v_fac_b, v_pub_stu_a),
    'students.public_id stays globally unique across Facilities', '23505');
  perform pg_temp.assert_raises(
    format('insert into public.groups (facility_id, name, kind, public_id) values (%s, ''DupPub'', ''group'', %L)', v_fac_b, v_pub_grp_a),
    'groups.public_id stays globally unique across Facilities', '23505');

  -- facility_id immutability on Core tenant tables.
  perform pg_temp.assert_raises(
    format('update public.students set facility_id = %s where id = %s', v_fac_b, v_stu_a),
    'students.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.groups set facility_id = %s where id = %s', v_fac_b, v_grp_a),
    'groups.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.cycles set facility_id = %s where id = %s', v_fac_b, v_cyc_a),
    'cycles.facility_id is immutable', '23514');

  -- ── 3. Same-Facility DB invariants ──
  -- Profile-to-Student link must stay in the same Facility.
  perform pg_temp.assert_raises(
    format('update public.profiles set role = ''student'', student_id = %s where id = %L', v_stu_b, v_pending_a),
    'cannot link Facility A profile to Facility B student', '23514');
  perform pg_temp.assert_raises(
    format('update public.profiles set facility_id = %s where id = %L', v_fac_b, v_u_stu_a),
    'cannot move linked student profile to another Facility while linked', '23514');
  perform pg_temp.assert_raises(
    format('update public.profiles set facility_id = null where id = %L', v_u_stu_a),
    'cannot clear facility_id on student profile while linked', '23514');

  -- group_members cannot pair a Group in Facility A with a Student in Facility B.
  perform pg_temp.assert_raises(
    format('insert into public.group_members (group_id, group_kind, facility_id, student_id) values (%s, ''group'', %s, %s)',
      v_grp_a, v_fac_a, v_stu_b),
    'group_members rejects cross-Facility student', '23503');

  -- announcements cannot target a Group in another Facility.
  perform pg_temp.assert_raises(
    format('insert into public.announcements (facility_id, title, body, audience_type, group_id) values (%s, ''Cross'', ''Bad'', ''group'', %s)',
      v_fac_b, v_grp_a),
    'announcements rejects Group from another Facility', '23503');

  -- ── 4. Two-Facility RLS & RPC isolation ──
  perform pg_temp.act_as(v_staff_a);
  insert into public.announcements (title, body, audience_type)
  values ('Alpha notice', 'Only Alpha', 'everyone')
  returning id into v_ann_a;

  perform pg_temp.act_as(v_staff_b);
  insert into public.announcements (title, body, audience_type)
  values ('Beta notice', 'Only Beta', 'everyone')
  returning id into v_ann_b;

  perform pg_temp.act_as_owner();
  update public.profiles set full_name = 'Author Alpha' where id = v_staff_a;
  update public.profiles set full_name = 'Author Beta' where id = v_staff_b;

  -- Facility A staff sees only Facility A rows across profiles, students, groups, group_members, cycles, announcements, author names.
  perform pg_temp.act_as(v_staff_a);
  perform pg_temp.assert_eq((select count(*)::int from public.profiles where id in (v_staff_a, v_staff_b, v_pending_none, v_sysadmin)), 1,
    'staff A reads only Facility A profiles');
  perform pg_temp.assert_eq((select count(*)::int from public.students where id in (v_stu_a, v_stu_b, v_stu_inact_fac)), 1,
    'staff A reads only Facility A students');
  perform pg_temp.assert_eq((select facility_id from public.students where id = v_stu_a), v_fac_a,
    'staff A can SELECT students.facility_id');
  perform pg_temp.assert_eq(public.student_notes(v_stu_b), null,
    'student_notes hides Facility B notes from Facility A staff');
  perform pg_temp.assert_eq((select count(*)::int from public.groups where id in (v_grp_a, v_grp_b)), 1,
    'staff A reads only Facility A groups');
  perform pg_temp.assert_eq((select count(*)::int from public.cycles where id in (v_cyc_a, v_cyc_b)), 1,
    'staff A reads only Facility A cycles');
  perform pg_temp.assert_eq((select count(*)::int from public.announcements where id in (v_ann_a, v_ann_b)), 1,
    'staff A reads only Facility A announcements');
  perform pg_temp.assert_rows(
    format('select user_id from public.announcement_author_names(array[%s, %s]::bigint[])', v_ann_a, v_ann_b),
    format('values (%L::uuid)', v_staff_a),
    'announcement_author_names resolves only Facility A authors');

  -- Cross-Facility membership RPCs reject Facility B targets.
  perform pg_temp.assert_raises(
    format('select public.set_student_group(array[%s]::bigint[], %s)', v_stu_b, v_grp_a),
    'set_student_group rejects Facility B student', '23503');
  perform pg_temp.assert_raises(
    format('select public.set_student_group(array[%s]::bigint[], %s)', v_stu_a, v_grp_b),
    'set_student_group rejects Facility B group', '22023');
  perform pg_temp.assert_raises(
    format('select public.set_student_clubs(%s, array[%s]::bigint[])', v_stu_a, v_club_b),
    'set_student_clubs rejects Facility B club', '22023');
  perform pg_temp.assert_raises(
    format('select public.set_student_clubs(%s, array[%s]::bigint[])', v_stu_b, v_club_a),
    'set_student_clubs rejects Facility B student', '23503');

  -- Facility A admin cannot update/delete Facility B or unassigned pending users, or promote to system_admin.
  perform pg_temp.act_as(v_fadmin_a);
  update public.profiles set role = 'staff' where id = v_pending_b;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'facility_admin A cannot update Facility B profile');
  perform pg_temp.assert_raises(
    format('update public.profiles set role = ''system_admin'', facility_id = null where id = %L', v_pending_a),
    'facility_admin A cannot promote to system_admin', '42501');
  perform pg_temp.assert_raises(
    format('select public.delete_pending_user(%L)', v_pending_b),
    'facility_admin A cannot delete Facility B pending user', 'P0002');
  perform pg_temp.assert_raises(
    format('select public.delete_pending_user(%L)', v_pending_none),
    'facility_admin A cannot delete unassigned pending user', 'P0002');

  -- Cross-Facility announcement dismissal is denied (42501).
  perform pg_temp.act_as(v_u_stu_a);
  perform pg_temp.assert_raises(
    format('insert into public.announcement_dismissals (announcement_id) values (%s)', v_ann_b),
    'student A cannot dismiss Facility B announcement', '42501');

  -- ── 5. system_admin denial & inactive Facility blocking across all Core tables/RPCs ──
  for v_count in 1..2 loop
    if v_count = 1 then
      perform pg_temp.act_as(v_sysadmin);
    else
      perform pg_temp.act_as(v_fadmin_inact);
    end if;

    perform pg_temp.assert_eq((select count(*)::int from public.students), 0, 'denied role sees 0 students');
    perform pg_temp.assert_eq(public.student_notes(v_stu_a), null, 'denied role gets null student_notes');
    perform pg_temp.assert_eq((select count(*)::int from public.groups), 0, 'denied role sees 0 groups');
    perform pg_temp.assert_eq((select count(*)::int from public.group_members), 0, 'denied role sees 0 group_members');
    perform pg_temp.assert_eq((select count(*)::int from public.cycles), 0, 'denied role sees 0 cycles');
    perform pg_temp.assert_eq((select count(*)::int from public.announcements), 0, 'denied role sees 0 announcements');
    perform pg_temp.assert_eq((select count(*)::int from public.announcement_author_names(array[v_ann_a]::bigint[])), 0,
      'denied role resolves 0 announcement_author_names');
    perform pg_temp.assert_eq((select count(*)::int from public.announcement_dismissals), 0,
      'denied role sees 0 announcement_dismissals');
    perform pg_temp.assert_eq((select count(*)::int from public.notifications), 0, 'denied role sees 0 notifications');
    perform pg_temp.assert_eq((select count(*)::int from public.push_subscriptions), 0, 'denied role sees 0 push_subscriptions');
    perform pg_temp.assert_eq((select count(*)::int from public.notification_preferences), 0,
      'denied role sees 0 notification_preferences');

    perform pg_temp.assert_raises(
      $$ insert into public.students (first_name, last_name) values ('No', 'Access') $$,
      'denied role cannot insert students', '42501');
    perform pg_temp.assert_raises(
      $$ insert into public.groups (name, kind) values ('NoAccessGrp', 'group') $$,
      'denied role cannot insert groups', '42501');
    perform pg_temp.assert_raises(
      $$ insert into public.cycles (first_day, last_day) values ('2098-06-01', '2098-06-10') $$,
      'denied role cannot insert cycles', '42501');
    perform pg_temp.assert_raises(
      $$ insert into public.announcements (title, body, audience_type) values ('No', 'No', 'everyone') $$,
      'denied role cannot insert announcements', '42501');
    perform pg_temp.assert_raises(
      format('select public.set_student_group(array[%s]::bigint[], %s)', v_stu_a, v_grp_a),
      'denied role cannot call set_student_group', '42501');
    perform pg_temp.assert_raises(
      format('select public.set_student_clubs(%s, array[%s]::bigint[])', v_stu_a, v_club_a),
      'denied role cannot call set_student_clubs', '42501');
    perform pg_temp.assert_raises(
      format('select public.delete_pending_user(%L)', v_pending_a),
      'denied role cannot call delete_pending_user', '42501');
    perform pg_temp.assert_raises(
      'select * from public.upsert_push_subscription(''https://push.example/denied'', ''k'', ''a'', ''en'')',
      'denied role cannot call upsert_push_subscription', '42501');
  end loop;

  perform pg_temp.act_as(v_sysadmin);
  perform pg_temp.assert_rows(
    'select id, role::text from public.profiles',
    format('select %L::uuid, ''system_admin''', v_sysadmin),
    'system_admin sees only own profile');

  -- ── 6. Audience isolation, facility_admin inclusion, and cron skipping for inactive Facilities ──
  perform pg_temp.act_as_service_role();

  -- all_staff in Facility A delivers to staff_a AND fadmin_a, never staff_b / fadmin_b / sysadmin / inactive.
  perform pg_temp.assert_rows(
    format('select user_id from public.send_notifications(''core'', ''k'', ''all_staff'', p_link => ''/home'', p_facility_id => %s)', v_fac_a),
    format('values (%L::uuid), (%L::uuid)', v_staff_a, v_fadmin_a),
    'send_notifications all_staff scopes to active Facility A and includes facility_admin');

  -- Inactive Facility C audience resolves to 0 rows.
  select count(*) into v_count
  from public.resolve_notification_audience('everyone', p_facility_id => v_fac_inactive);
  perform pg_temp.assert_eq(v_count, 0, 'resolve_notification_audience skips inactive Facility');

  -- Cross-Facility target mismatch delivers 0 rows.
  select count(*) into v_count
  from public.resolve_notification_audience('user', p_user_id => v_staff_b, p_facility_id => v_fac_a);
  perform pg_temp.assert_eq(v_count, 0, 'resolve_notification_audience skips user from another Facility');

  -- Schedule due notifications in both active Facility A and inactive Facility C.
  select * into v_sched_a
  from public.schedule_notification(
    'core', 'due_a', 'all_staff', now() - interval '1 minute',
    p_link => '/home', p_facility_id => v_fac_a
  );
  select * into v_sched_inact
  from public.schedule_notification(
    'core', 'due_inact', 'all_staff', now() - interval '1 minute',
    p_link => '/home', p_facility_id => v_fac_inactive
  );

  -- Create expired announcements in active Facility A and inactive Facility C and send unread notifications.
  perform pg_temp.act_as_owner();
  alter table public.announcements disable trigger check_announcement_show_until;
  insert into public.announcements (facility_id, title, body, audience_type, show_until)
  values (v_fac_a, 'Expired A', 'Old', 'everyone', v_today - 1)
  returning id into v_ann_exp_a;
  insert into public.announcements (facility_id, title, body, audience_type, show_until)
  values (v_fac_inactive, 'Expired Inactive', 'Old', 'everyone', v_today - 1)
  returning id into v_ann_exp_inact;
  alter table public.announcements enable trigger check_announcement_show_until;

  insert into public.notifications (facility_id, user_id, module, kind, link, settle_key)
  values
    (v_fac_a, v_staff_a, 'core', 'announcement_posted', '/inbox', 'announcement:' || v_ann_exp_a),
    (v_fac_inactive, v_staff_inact, 'core', 'announcement_posted', '/inbox', 'announcement:' || v_ann_exp_inact);

  perform pg_temp.act_as_service_role();
  perform pg_temp.assert_rows(
    format('select user_id from public.claim_due_scheduled_notifications() where facility_id in (%s, %s)', v_fac_a, v_fac_inactive),
    format('values (%L::uuid), (%L::uuid)', v_staff_a, v_fadmin_a),
    'claim_due_scheduled_notifications delivers active Facility A and skips inactive Facility C');

  perform pg_temp.act_as_owner();
  perform pg_temp.assert_eq(
    (select status::text from public.scheduled_notifications where id = v_sched_inact.id),
    'pending',
    'inactive Facility scheduled notification stays pending');

  perform pg_temp.act_as_service_role();
  perform public.settle_expired_announcement_notifications();

  perform pg_temp.act_as_owner();
  perform pg_temp.assert(
    (select settled_at is not null from public.notifications where facility_id = v_fac_a and settle_key = 'announcement:' || v_ann_exp_a),
    'active Facility expired announcement notification is settled');
  perform pg_temp.assert(
    (select settled_at is null from public.notifications where facility_id = v_fac_inactive and settle_key = 'announcement:' || v_ann_exp_inact),
    'inactive Facility expired announcement notification is skipped');

  -- ── 7. Cross-Facility transfer privacy ──
  perform pg_temp.act_as_owner();
  update public.profiles set onboarded_at = now() where id = v_transfer_u;

  perform pg_temp.act_as(v_transfer_u);
  perform public.upsert_push_subscription('https://push.example/transfer-device', 'pk', 'ak', 'en');
  insert into public.notification_preferences (user_id, module, kind, push_enabled)
  values (v_transfer_u, 'core', 'announcement_posted', false);
  insert into public.announcement_dismissals (announcement_id) values (v_ann_a);

  perform pg_temp.act_as_service_role();
  select id into v_notif_a
  from public.send_notifications('core', 'transfer_test', 'user',
    p_audience_user_id => v_transfer_u, p_link => '/me/inbox', p_facility_id => v_fac_a);

  perform pg_temp.act_as(v_transfer_u);
  perform pg_temp.assert_eq((select count(*)::int from public.notifications), 1, 'user sees Facility A notification before transfer');
  perform pg_temp.assert_eq((select count(*)::int from public.announcement_dismissals), 1, 'user sees Facility A dismissal before transfer');

  -- Transfer: revoke to pending -> clear facility -> join Facility B -> link to Student in Facility B.
  perform pg_temp.act_as_owner();
  update public.profiles set role = 'pending', student_id = null, facility_id = null where id = v_transfer_u;
  update public.profiles set role = 'student', facility_id = v_fac_b, student_id = v_transfer_stu_b where id = v_transfer_u;

  perform pg_temp.act_as(v_transfer_u);
  perform pg_temp.assert_eq((select count(*)::int from public.notifications), 0,
    'transferred user sees 0 Facility A notifications in Facility B');
  update public.notifications set read_at = now() where id = v_notif_a;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0,
    'transferred user cannot update read_at on Facility A notification');
  perform pg_temp.assert_eq((select count(*)::int from public.announcement_dismissals), 0,
    'transferred user sees 0 Facility A dismissals in Facility B');
  perform pg_temp.assert_eq((select count(*)::int from public.notification_preferences), 1,
    'transferred user keeps notification_preferences');
  perform pg_temp.assert(
    (select onboarded_at is not null from public.profiles where id = v_transfer_u),
    'transferred user keeps onboarded_at');
end $body$;
