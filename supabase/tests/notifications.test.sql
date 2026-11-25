-- Core Notifications: audience resolution, RLS isolation, settling, read/unread guards,
-- audit_log exclusion, and 90-day retention purge.

do $$
declare
  v_staff1         uuid := pg_temp.create_user('staff');
  v_staff2         uuid := pg_temp.create_user('staff');
  v_admin          uuid := pg_temp.create_user('admin');
  v_pending        uuid := pg_temp.create_user('pending');
  v_unlinked       uuid := pg_temp.create_user('student');

  v_active_s1      bigint := pg_temp.create_student('Ada', 'Lovelace', true);
  v_active_s2      bigint := pg_temp.create_student('Grace', 'Hopper', true);
  v_inactive_s     bigint := pg_temp.create_student('Alan', 'Turing', true);
  v_unlinked_s     bigint := pg_temp.create_student('Linus', 'Torvalds', true);

  v_student1       uuid := pg_temp.create_student_account(v_active_s1);
  v_student2       uuid := pg_temp.create_student_account(v_active_s2);
  v_inactive_u     uuid := pg_temp.create_student_account(v_inactive_s);

  v_group          bigint := pg_temp.create_group('Alpha', array[v_active_s1, v_inactive_s, v_unlinked_s]);
  v_club           bigint := pg_temp.create_club('Robotics', array[v_active_s1, v_active_s2, v_inactive_s]);

  v_audit_before   bigint;
  v_audit_after    bigint;
  v_notif_id       bigint;
  v_settled_id     bigint;
  v_old_unread_id  bigint;
  v_old_read_id    bigint;
  v_fresh_id       bigint;
  v_count          int;
  v_read_at        timestamptz;
  v_settled_at     timestamptz;
  v_cron_exists    boolean;
begin
  -- Deactivate Alan after linking his Student account so we test inactive linked Student accounts.
  update public.students set is_active = false where id = v_inactive_s;

  -- Track audit_log count before any Notification activity.
  select count(*) into v_audit_before from public.audit_log;

  -- ── 1. Internal functions are revoked from anon & authenticated ─────────────
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''test'', ''user'', %L)', v_staff1),
    'anon cannot call send_notifications', '42501');
  perform pg_temp.assert_raises(
    'select public.settle_notifications(''core'', ''k1'')',
    'anon cannot call settle_notifications', '42501');
  perform pg_temp.assert_raises(
    'select public.purge_old_notifications()',
    'anon cannot call purge_old_notifications', '42501');

  perform pg_temp.act_as(v_admin);
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''test'', ''user'', %L)', v_staff1),
    'authenticated admin cannot call send_notifications', '42501');
  perform pg_temp.assert_raises(
    'select public.settle_notifications(''core'', ''k1'')',
    'authenticated admin cannot call settle_notifications', '42501');
  perform pg_temp.assert_raises(
    'select public.purge_old_notifications()',
    'authenticated admin cannot call purge_old_notifications', '42501');

  -- ── 2. Audience resolution via service_role ─────────────────────────────────
  perform pg_temp.act_as_service_role();

  -- 2a. audience = 'user'
  select count(*) into v_count
  from public.send_notifications('core', 'k_user', 'user', p_audience_user_id => v_staff1, p_link => '/home');
  perform pg_temp.assert_eq(v_count, 1, 'user audience delivers to active staff');

  select count(*) into v_count
  from public.send_notifications('core', 'k_user', 'user', p_audience_user_id => v_student1, p_link => '/me');
  perform pg_temp.assert_eq(v_count, 1, 'user audience delivers to active student account');

  select count(*) into v_count
  from public.send_notifications('core', 'k_user', 'user', p_audience_user_id => v_pending, p_link => '/home');
  perform pg_temp.assert_eq(v_count, 0, 'user audience skips pending user');

  select count(*) into v_count
  from public.send_notifications('core', 'k_user', 'user', p_audience_user_id => v_unlinked, p_link => '/me');
  perform pg_temp.assert_eq(v_count, 0, 'user audience skips unlinked student-role user');

  select count(*) into v_count
  from public.send_notifications('core', 'k_user', 'user', p_audience_user_id => v_inactive_u, p_link => '/me');
  perform pg_temp.assert_eq(v_count, 0, 'user audience skips inactive student account');

  select count(*) into v_count
  from public.send_notifications('core', 'k_user', 'user',
    p_audience_user_id => v_staff1, p_exclude_user_id => v_staff1, p_link => '/home');
  perform pg_temp.assert_eq(v_count, 0, 'user audience honours exclude_user_id');

  -- 2b. audience = 'all_staff' (with exclude_user_id)
  perform pg_temp.assert_rows(
    format(
      'select user_id from public.send_notifications(''core'', ''k_staff'', ''all_staff'', p_exclude_user_id => %L, p_link => ''/home'', p_settle_key => ''s1'') where user_id in (%L, %L, %L, %L, %L, %L)',
      v_staff1, v_staff1, v_staff2, v_admin, v_pending, v_unlinked, v_student1
    ),
    format('values (%L::uuid), (%L::uuid)', v_staff2, v_admin),
    'all_staff delivers to staff and admin, skips pending/students and excluded user'
  );

  -- 2c. audience = 'student'
  select count(*) into v_count
  from public.send_notifications('core', 'k_student', 'student', p_audience_entity_id => v_active_s1, p_link => '/me');
  perform pg_temp.assert_eq(v_count, 1, 'student audience delivers to active linked student');

  select count(*) into v_count
  from public.send_notifications('core', 'k_student', 'student', p_audience_entity_id => v_inactive_s, p_link => '/me');
  perform pg_temp.assert_eq(v_count, 0, 'student audience skips inactive student');

  select count(*) into v_count
  from public.send_notifications('core', 'k_student', 'student', p_audience_entity_id => v_unlinked_s, p_link => '/me');
  perform pg_temp.assert_eq(v_count, 0, 'student audience skips student without account');

  -- 2d. audience = 'group' (both Group and Club)
  perform pg_temp.assert_rows(
    format(
      'select user_id from public.send_notifications(''core'', ''k_group'', ''group'', p_audience_entity_id => %s, p_link => ''/me'')',
      v_group
    ),
    format('values (%L::uuid)', v_student1),
    'group audience delivers only to active linked members of a Group'
  );

  perform pg_temp.assert_rows(
    format(
      'select user_id from public.send_notifications(''core'', ''k_club'', ''group'', p_audience_entity_id => %s, p_exclude_user_id => %L, p_link => ''/me'')',
      v_club, v_student1
    ),
    format('values (%L::uuid)', v_student2),
    'group audience works for Clubs and honours exclude_user_id'
  );

  -- 2e. audience = 'all_students' (with exclude_user_id)
  perform pg_temp.assert_rows(
    format(
      'select user_id from public.send_notifications(''core'', ''k_all_students'', ''all_students'', p_exclude_user_id => %L, p_link => ''/me/inbox'') where user_id in (%L, %L, %L, %L, %L, %L, %L, %L)',
      v_student1, v_staff1, v_staff2, v_admin, v_pending, v_unlinked, v_student1, v_student2, v_inactive_u
    ),
    format('values (%L::uuid)', v_student2),
    'all_students delivers to active linked students only, skipping staff/pending/unlinked/inactive and excluded user'
  );

  -- 2f. audience = 'everyone' (with exclude_user_id)
  perform pg_temp.assert_rows(
    format(
      'select user_id from public.send_notifications(''core'', ''k_everyone'', ''everyone'', p_exclude_user_id => %L, p_link => ''/inbox'') where user_id in (%L, %L, %L, %L, %L, %L, %L, %L)',
      v_staff1, v_staff1, v_staff2, v_admin, v_pending, v_unlinked, v_student1, v_student2, v_inactive_u
    ),
    format('values (%L::uuid), (%L::uuid), (%L::uuid), (%L::uuid)', v_staff2, v_admin, v_student1, v_student2),
    'everyone delivers to staff, admin, and active linked students, skipping pending/unlinked/inactive and excluded user'
  );

  -- Invalid audience arguments raise 22023 (invalid_parameter_value).
  perform pg_temp.assert_raises(
    'select * from public.send_notifications(''core'', ''bad'', ''user'', p_link => ''/home'')',
    'user audience without user_id fails', '22023');
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''bad'', ''all_staff'', p_audience_user_id => %L, p_link => ''/home'')', v_staff1),
    'all_staff with user_id fails', '22023');
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''bad'', ''all_students'', p_audience_user_id => %L, p_link => ''/me/inbox'')', v_student1),
    'all_students with user_id fails', '22023');
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''bad'', ''all_students'', p_audience_entity_id => %s, p_link => ''/me/inbox'')', v_active_s1),
    'all_students with entity_id fails', '22023');
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''bad'', ''everyone'', p_audience_user_id => %L, p_link => ''/inbox'')', v_staff1),
    'everyone with user_id fails', '22023');
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''bad'', ''everyone'', p_audience_entity_id => %s, p_link => ''/inbox'')', v_group),
    'everyone with entity_id fails', '22023');
  perform pg_temp.assert_raises(
    'select * from public.send_notifications(''core'', ''bad'', ''student'', p_link => ''/me'')',
    'student audience without entity_id fails', '22023');
  perform pg_temp.assert_raises(
    format('select * from public.send_notifications(''core'', ''bad'', ''user'', p_audience_user_id => %L, p_link => ''https://evil.example'')', v_staff1),
    'non-relative link fails check', '23514');

  -- ── 3. Settling ─────────────────────────────────────────────────────────────
  -- Send a settleable notification to staff1 and staff2, and another with a different key.
  select id into v_settled_id
  from public.send_notifications('schedules', 'sub_waiting', 'user',
    p_audience_user_id => v_staff1, p_link => '/submissions/1', p_settle_key => 'sub:1');
  perform public.send_notifications('schedules', 'sub_waiting', 'user',
    p_audience_user_id => v_staff2, p_link => '/submissions/1', p_settle_key => 'sub:1');
  select id into v_notif_id
  from public.send_notifications('schedules', 'sub_waiting', 'user',
    p_audience_user_id => v_staff1, p_link => '/submissions/2', p_settle_key => 'sub:2');

  select public.settle_notifications('schedules', 'sub:1') into v_count;
  perform pg_temp.assert_eq(v_count, 2, 'settle_notifications settles all recipients matching (module, settle_key)');

  -- Calling settle again is idempotent (0 rows updated).
  select public.settle_notifications('schedules', 'sub:1') into v_count;
  perform pg_temp.assert_eq(v_count, 0, 'settle_notifications is idempotent');

  -- Settled row has settled_at set and read_at untouched (still null).
  perform pg_temp.act_as_owner();
  select read_at, settled_at into v_read_at, v_settled_at from public.notifications where id = v_settled_id;
  perform pg_temp.assert(v_settled_at is not null, 'settled notification has settled_at set');
  perform pg_temp.assert(v_read_at is null, 'settling does not modify read_at');

  -- Unmatched key stays unsettled.
  select settled_at into v_settled_at from public.notifications where id = v_notif_id;
  perform pg_temp.assert(v_settled_at is null, 'different settle_key stays unsettled');

  -- ── 4. RLS isolation & read/unread guards ──────────────────────────────────
  -- staff1 sees only their own notifications.
  perform pg_temp.act_as(v_staff1);
  select count(*) into v_count from public.notifications where user_id <> v_staff1;
  perform pg_temp.assert_eq(v_count, 0, 'staff1 cannot read other users notifications');

  -- staff1 can mark their own unsettled notification read and back to unread.
  update public.notifications set read_at = now() where id = v_notif_id;
  select read_at into v_read_at from public.notifications where id = v_notif_id;
  perform pg_temp.assert(v_read_at is not null, 'staff1 can mark own unsettled notification read');

  update public.notifications set read_at = null where id = v_notif_id;
  select read_at into v_read_at from public.notifications where id = v_notif_id;
  perform pg_temp.assert(v_read_at is null, 'staff1 can mark own unsettled notification unread');

  -- staff1 CANNOT update read_at on a settled notification.
  update public.notifications set read_at = now() where id = v_settled_id;
  select read_at into v_read_at from public.notifications where id = v_settled_id;
  perform pg_temp.assert(v_read_at is null, 'staff1 cannot update read_at on a settled notification');

  -- staff1 CANNOT update settled_at, link, or other columns (column-level privilege).
  perform pg_temp.assert_raises(
    format('update public.notifications set settled_at = null where id = %s', v_settled_id),
    'staff1 cannot clear settled_at', '42501');
  perform pg_temp.assert_raises(
    format('update public.notifications set link = ''/evil'' where id = %s', v_notif_id),
    'staff1 cannot alter link', '42501');

  -- staff1 CANNOT insert/forge or delete notifications.
  perform pg_temp.assert_raises(
    format('insert into public.notifications (user_id, module, kind, link) values (%L, ''core'', ''forge'', ''/home'')', v_staff1),
    'staff1 cannot forge notifications', '42501');
  perform pg_temp.assert_raises(
    format('delete from public.notifications where id = %s', v_notif_id),
    'staff1 cannot delete notifications', '42501');

  -- staff2 cannot update staff1's notification.
  perform pg_temp.act_as(v_staff2);
  update public.notifications set read_at = now() where id = v_notif_id;
  perform pg_temp.act_as_owner();
  select read_at into v_read_at from public.notifications where id = v_notif_id;
  perform pg_temp.assert(v_read_at is null, 'staff2 cannot update staff1 notification');

  -- Waiting-room users cannot read notifications even if a row exists for them (e.g. after access loss).
  insert into public.notifications (user_id, module, kind, link) values (v_pending, 'core', 'stale', '/home');
  insert into public.notifications (user_id, module, kind, link) values (v_unlinked, 'core', 'stale', '/me');
  insert into public.notifications (user_id, module, kind, link) values (v_inactive_u, 'core', 'stale', '/me');

  perform pg_temp.act_as(v_pending);
  select count(*) into v_count from public.notifications;
  perform pg_temp.assert_eq(v_count, 0, 'pending user cannot read notifications');

  perform pg_temp.act_as(v_unlinked);
  select count(*) into v_count from public.notifications;
  perform pg_temp.assert_eq(v_count, 0, 'unlinked student-role user cannot read notifications');

  perform pg_temp.act_as(v_inactive_u);
  select count(*) into v_count from public.notifications;
  perform pg_temp.assert_eq(v_count, 0, 'inactive student account cannot read notifications');

  -- anon cannot read notifications.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises('select count(*) from public.notifications', 'anon cannot read notifications', '42501');

  -- ── 5. 90-day retention purge & pg_cron schedule ───────────────────────────
  perform pg_temp.act_as_owner();
  insert into public.notifications (user_id, module, kind, link, created_at, read_at)
  values (v_staff1, 'core', 'old_unread', '/home', now() - interval '91 days', null)
  returning id into v_old_unread_id;

  insert into public.notifications (user_id, module, kind, link, created_at, read_at)
  values (v_staff1, 'core', 'old_read', '/home', now() - interval '95 days', now() - interval '94 days')
  returning id into v_old_read_id;

  insert into public.notifications (user_id, module, kind, link, created_at, read_at)
  values (v_staff1, 'core', 'fresh', '/home', now() - interval '89 days', null)
  returning id into v_fresh_id;

  perform pg_temp.act_as_service_role();
  select public.purge_old_notifications() into v_count;
  perform pg_temp.assert(v_count >= 2, 'purge_old_notifications deletes rows older than 90 days');

  perform pg_temp.act_as_owner();
  select count(*) into v_count from public.notifications where id in (v_old_unread_id, v_old_read_id);
  perform pg_temp.assert_eq(v_count, 0, 'old read and unread notifications are removed');

  select count(*) into v_count from public.notifications where id = v_fresh_id;
  perform pg_temp.assert_eq(v_count, 1, 'notifications newer than 90 days are kept');

  -- Verify the daily pg_cron retention job is registered.
  select exists (
    select 1 from cron.job where jobname = 'purge-old-notifications'
  ) into v_cron_exists;
  perform pg_temp.assert(v_cron_exists, 'daily pg_cron purge-old-notifications job is scheduled');

  -- ── 6. Notifications never write to audit_log / History ────────────────────
  select count(*) into v_audit_after from public.audit_log;
  perform pg_temp.assert_eq(v_audit_after, v_audit_before, 'notifications write no entries to audit_log');
end;
$$;
