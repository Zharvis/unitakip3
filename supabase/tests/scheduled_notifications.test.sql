-- Scheduled Notifications: table constraints, RLS blocking anon/authenticated,
-- scheduling, cancellation, delivery-time audience resolution, atomic claiming,
-- 90-day retention purge, pg_cron + pg_net Vault no-op, and audit_log exclusion.

do $$
declare
  v_staff1         uuid := pg_temp.create_user('staff');
  v_staff2         uuid := pg_temp.create_user('staff');
  v_admin          uuid := pg_temp.create_user('admin');
  v_pending        uuid := pg_temp.create_user('pending');

  v_s1             bigint := pg_temp.create_student('Ada', 'Lovelace', true);
  v_s2             bigint := pg_temp.create_student('Grace', 'Hopper', true);
  v_s3             bigint := pg_temp.create_student('Alan', 'Turing', true);

  v_u1             uuid := pg_temp.create_student_account(v_s1);
  v_u2             uuid := pg_temp.create_student_account(v_s2);
  v_u3             uuid := pg_temp.create_student_account(v_s3);

  v_club           bigint := pg_temp.create_club('Robotics', array[v_s1, v_s2]);

  v_audit_before   bigint;
  v_audit_after    bigint;

  v_sched_future   public.scheduled_notifications;
  v_sched_cancel1  public.scheduled_notifications;
  v_sched_cancel2  public.scheduled_notifications;
  v_sched_cancel3  public.scheduled_notifications;
  v_sched_due      public.scheduled_notifications;
  v_sched_empty    public.scheduled_notifications;
  v_sched_staff    public.scheduled_notifications;

  v_old_delivered  bigint;
  v_old_cancelled  bigint;
  v_old_pending    bigint;
  v_fresh_deliv    bigint;

  v_count          int;
  v_status         public.scheduled_notification_status;
  v_delivered_at   timestamptz;
  v_req_id         bigint;
  v_cron_exists    boolean;
begin
  select count(*) into v_audit_before from public.audit_log;

  -- ── 1. Internal functions are revoked from anon & authenticated ─────────────
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''k'', ''user'', now(), p_audience_user_id => %L, p_link => ''/home'')', v_staff1),
    'anon cannot call schedule_notification', '42501');
  perform pg_temp.assert_raises(
    'select public.cancel_scheduled_notification(p_id => 1)',
    'anon cannot call cancel_scheduled_notification', '42501');
  perform pg_temp.assert_raises(
    'select * from public.claim_due_scheduled_notifications()',
    'anon cannot call claim_due_scheduled_notifications', '42501');
  perform pg_temp.assert_raises(
    'select public.dispatch_scheduled_notifications()',
    'anon cannot call dispatch_scheduled_notifications', '42501');

  perform pg_temp.act_as(v_admin);
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''k'', ''user'', now(), p_audience_user_id => %L, p_link => ''/home'')', v_staff1),
    'authenticated admin cannot call schedule_notification', '42501');
  perform pg_temp.assert_raises(
    'select public.cancel_scheduled_notification(p_id => 1)',
    'authenticated admin cannot call cancel_scheduled_notification', '42501');
  perform pg_temp.assert_raises(
    'select * from public.claim_due_scheduled_notifications()',
    'authenticated admin cannot call claim_due_scheduled_notifications', '42501');
  perform pg_temp.assert_raises(
    'select public.dispatch_scheduled_notifications()',
    'authenticated admin cannot call dispatch_scheduled_notifications', '42501');

  -- ── 2. RLS & privileges block anon & authenticated on scheduled_notifications ──
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    'select count(*) from public.scheduled_notifications',
    'anon cannot select scheduled_notifications', '42501');

  perform pg_temp.act_as(v_admin);
  perform pg_temp.assert_raises(
    'select count(*) from public.scheduled_notifications',
    'authenticated admin cannot select scheduled_notifications', '42501');
  perform pg_temp.assert_raises(
    format('insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at) values (''core'', ''k'', ''user'', %L, ''/home'', now())', v_staff1),
    'authenticated admin cannot insert scheduled_notifications', '42501');

  perform pg_temp.act_as(v_u1);
  perform pg_temp.assert_raises(
    'select count(*) from public.scheduled_notifications',
    'authenticated student cannot select scheduled_notifications', '42501');

  -- ── 3. Scheduling & check constraints ───────────────────────────────────────
  perform pg_temp.act_as_service_role();

  -- Invalid audience column combinations fail check constraints (23514).
  perform pg_temp.assert_raises(
    'select * from public.schedule_notification(''core'', ''bad'', ''user'', now(), p_link => ''/home'')',
    'user schedule without audience_user_id fails check', '23514');
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''bad'', ''all_staff'', now(), p_audience_user_id => %L, p_link => ''/home'')', v_staff1),
    'all_staff schedule with audience_user_id fails check', '23514');
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''bad'', ''all_students'', now(), p_audience_user_id => %L, p_link => ''/me/inbox'')', v_u1),
    'all_students schedule with audience_user_id fails check', '23514');
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''bad'', ''all_students'', now(), p_audience_entity_id => %s, p_link => ''/me/inbox'')', v_s1),
    'all_students schedule with audience_entity_id fails check', '23514');
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''bad'', ''everyone'', now(), p_audience_user_id => %L, p_link => ''/inbox'')', v_staff1),
    'everyone schedule with audience_user_id fails check', '23514');
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''bad'', ''everyone'', now(), p_audience_entity_id => %s, p_link => ''/inbox'')', v_club),
    'everyone schedule with audience_entity_id fails check', '23514');
  perform pg_temp.assert_raises(
    'select * from public.schedule_notification(''core'', ''bad'', ''student'', now(), p_link => ''/me'')',
    'student schedule without audience_entity_id fails check', '23514');

  -- Valid all_students and everyone schedules are accepted (cancelled immediately so claim test stays focused).
  perform public.cancel_scheduled_notification(
    p_id => (select id from public.schedule_notification('core', 'k_all_students', 'all_students', now() + interval '1 hour', p_link => '/me/inbox'))
  );
  perform public.cancel_scheduled_notification(
    p_id => (select id from public.schedule_notification('core', 'k_everyone', 'everyone', now() + interval '1 hour', p_link => '/inbox'))
  );
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''bad'', ''group'', now(), p_audience_user_id => %L, p_audience_entity_id => %s, p_link => ''/me'')', v_u1, v_club),
    'group schedule with both user_id and entity_id fails check', '23514');
  perform pg_temp.assert_raises(
    format('select * from public.schedule_notification(''core'', ''bad'', ''user'', now(), p_audience_user_id => %L, p_link => ''https://evil.example'')', v_staff1),
    'schedule with non-relative link fails check', '23514');

  -- Future schedule stays pending and does not create any notifications early.
  select * into v_sched_future
  from public.schedule_notification(
    'core', 'future_reminder', 'user', now() + interval '1 hour',
    p_audience_user_id => v_staff1,
    p_params => '{"note":"later"}'::jsonb,
    p_link => '/home'
  );
  perform pg_temp.assert_eq(v_sched_future.status::text, 'pending', 'new schedule starts as pending');

  perform pg_temp.act_as_owner();
  select count(*) into v_count
  from public.notifications
  where user_id = v_staff1 and kind = 'future_reminder';
  perform pg_temp.assert_eq(v_count, 0, 'future scheduled notification does not appear in inbox early');

  -- ── 4. Cancellation by id and by (module, cancel_key) ───────────────────────
  perform pg_temp.act_as_service_role();

  -- Invalid cancel arguments raise 22023.
  perform pg_temp.assert_raises(
    'select public.cancel_scheduled_notification()',
    'cancel with no arguments fails', '22023');
  perform pg_temp.assert_raises(
    'select public.cancel_scheduled_notification(p_id => 1, p_module => ''core'', p_cancel_key => ''k'')',
    'cancel with both id and key fails', '22023');

  select * into v_sched_cancel1
  from public.schedule_notification(
    'core', 'cancel_by_id', 'user', now() - interval '1 minute',
    p_audience_user_id => v_staff1, p_link => '/home'
  );
  select public.cancel_scheduled_notification(p_id => v_sched_cancel1.id) into v_count;
  perform pg_temp.assert_eq(v_count, 1, 'cancel by id marks pending schedule cancelled');

  -- Cancelling again is a no-op.
  select public.cancel_scheduled_notification(p_id => v_sched_cancel1.id) into v_count;
  perform pg_temp.assert_eq(v_count, 0, 'cancelling already cancelled schedule is a no-op');

  -- Schedule two rows with same (module, cancel_key) and one with different module.
  select * into v_sched_cancel2
  from public.schedule_notification(
    'duties', 'duty_due', 'user', now() - interval '1 minute',
    p_audience_user_id => v_staff1, p_link => '/home', p_cancel_key => 'duty:42'
  );
  select * into v_sched_cancel3
  from public.schedule_notification(
    'duties', 'duty_due', 'user', now() - interval '1 minute',
    p_audience_user_id => v_staff2, p_link => '/home', p_cancel_key => 'duty:42'
  );
  select public.cancel_scheduled_notification(p_module => 'duties', p_cancel_key => 'duty:42') into v_count;
  perform pg_temp.assert_eq(v_count, 2, 'cancel by (module, cancel_key) cancels all matching pending rows');

  -- ── 5. Delivery-time audience resolution & atomic claiming ──────────────────
  -- Schedule for Club (initially members: s1, s2), due now.
  select * into v_sched_due
  from public.schedule_notification(
    'core', 'club_event', 'group', now() - interval '2 minutes',
    p_audience_entity_id => v_club,
    p_params => '{"event":"demo"}'::jsonb,
    p_link => '/me',
    p_settle_key => 'club:demo'
  );

  -- Schedule for all_staff (excluding staff1), due now.
  select * into v_sched_staff
  from public.schedule_notification(
    'core', 'staff_digest', 'all_staff', now() - interval '1 minute',
    p_exclude_user_id => v_staff1,
    p_link => '/home'
  );

  -- Schedule for a Student who will be deactivated before delivery (0 recipients at delivery time).
  select * into v_sched_empty
  from public.schedule_notification(
    'core', 'inactive_target', 'student', now() - interval '1 minute',
    p_audience_entity_id => v_s2,
    p_link => '/me'
  );

  -- Mutate memberships and access AFTER scheduling, BEFORE delivery:
  -- 1) Remove s1 from club, add s3 to club, deactivate s2.
  -- 2) Promote v_pending to staff so they receive all_staff at delivery time.
  perform pg_temp.act_as_owner();
  delete from public.group_members where group_id = v_club and student_id = v_s1;
  insert into public.group_members (group_id, group_kind, student_id) values (v_club, 'club', v_s3);
  update public.students set is_active = false where id = v_s2;
  update public.profiles set role = 'staff' where id = v_pending;

  -- Claim and deliver due schedules!
  perform pg_temp.act_as_service_role();
  perform pg_temp.assert_rows(
    format(
      'select kind, user_id from public.claim_due_scheduled_notifications() where user_id in (%L, %L, %L, %L, %L, %L, %L)',
      v_u1, v_u2, v_u3, v_staff1, v_staff2, v_admin, v_pending
    ),
    format(
      'values (''club_event'', %L::uuid), (''staff_digest'', %L::uuid), (''staff_digest'', %L::uuid), (''staff_digest'', %L::uuid)',
      v_u3, v_staff2, v_admin, v_pending
    ),
    'claim resolves audience at delivery time: skips removed/inactive members, includes new member and newly promoted staff, excludes excluded user'
  );

  -- Verify schedule statuses after claiming.
  perform pg_temp.act_as_owner();
  select status, delivered_at into v_status, v_delivered_at
  from public.scheduled_notifications where id = v_sched_due.id;
  perform pg_temp.assert_eq(v_status::text, 'delivered', 'claimed schedule transitions to delivered');
  perform pg_temp.assert(v_delivered_at is not null, 'claimed schedule records delivered_at');

  select status, delivered_at into v_status, v_delivered_at
  from public.scheduled_notifications where id = v_sched_empty.id;
  perform pg_temp.assert_eq(v_status::text, 'delivered', 'zero-recipient due schedule still marks delivered');
  perform pg_temp.assert(v_delivered_at is not null, 'zero-recipient due schedule records delivered_at');

  select status into v_status from public.scheduled_notifications where id = v_sched_future.id;
  perform pg_temp.assert_eq(v_status::text, 'pending', 'future schedule remains pending');

  -- Repeated claim returns 0 rows (idempotent / at-most-once).
  perform pg_temp.act_as_service_role();
  select count(*) into v_count from public.claim_due_scheduled_notifications();
  perform pg_temp.assert_eq(v_count, 0, 'repeated claim_due_scheduled_notifications delivers nothing again');

  -- Cancelling an already delivered schedule is a no-op.
  select public.cancel_scheduled_notification(p_id => v_sched_due.id) into v_count;
  perform pg_temp.assert_eq(v_count, 0, 'cancelling delivered schedule is a no-op');

  -- ── 6. 90-day retention purge covers delivered & cancelled schedules ────────
  perform pg_temp.act_as_owner();
  insert into public.scheduled_notifications
    (module, kind, audience_type, audience_user_id, link, send_at, status, created_at, delivered_at)
  values
    ('core', 'old_deliv', 'user', v_staff1, '/home', now() - interval '95 days', 'delivered', now() - interval '96 days', now() - interval '95 days')
  returning id into v_old_delivered;

  insert into public.scheduled_notifications
    (module, kind, audience_type, audience_user_id, link, send_at, status, created_at, delivered_at)
  values
    ('core', 'old_canc', 'user', v_staff1, '/home', now() - interval '92 days', 'cancelled', now() - interval '95 days', null)
  returning id into v_old_cancelled;

  insert into public.scheduled_notifications
    (module, kind, audience_type, audience_user_id, link, send_at, status, created_at, delivered_at)
  values
    ('core', 'old_pend', 'user', v_staff1, '/home', now() + interval '10 days', 'pending', now() - interval '100 days', null)
  returning id into v_old_pending;

  insert into public.scheduled_notifications
    (module, kind, audience_type, audience_user_id, link, send_at, status, created_at, delivered_at)
  values
    ('core', 'fresh_deliv', 'user', v_staff1, '/home', now() - interval '10 days', 'delivered', now() - interval '95 days', now() - interval '10 days')
  returning id into v_fresh_deliv;

  perform pg_temp.act_as_service_role();
  select public.purge_old_notifications() into v_count;
  perform pg_temp.assert(v_count >= 2, 'purge_old_notifications removes old delivered and cancelled schedules');

  perform pg_temp.act_as_owner();
  select count(*) into v_count
  from public.scheduled_notifications
  where id in (v_old_delivered, v_old_cancelled);
  perform pg_temp.assert_eq(v_count, 0, 'delivered and cancelled schedules older than 90 days are purged');

  select count(*) into v_count
  from public.scheduled_notifications
  where id in (v_old_pending, v_fresh_deliv);
  perform pg_temp.assert_eq(v_count, 2, 'pending schedules and recently delivered schedules are kept');

  -- ── 7. pg_cron job registered & Vault no-op when secrets are absent ─────────
  select exists (
    select 1 from cron.job
    where jobname = 'dispatch-scheduled-notifications'
      and schedule = '*/5 * * * *'
  ) into v_cron_exists;
  perform pg_temp.assert(v_cron_exists, '5-minute pg_cron dispatch-scheduled-notifications job is scheduled');

  perform pg_temp.act_as_service_role();
  select public.dispatch_scheduled_notifications() into v_req_id;
  perform pg_temp.assert(v_req_id is null, 'dispatch_scheduled_notifications cleanly no-ops when Vault secrets are absent');

  -- ── 8. Scheduled notifications never write to audit_log / History ───────────
  perform pg_temp.act_as_owner();
  -- Note: earlier we mutated group_members, students, and profiles for delivery-time resolution;
  -- check specifically that no trigger exists on scheduled_notifications writing to audit_log.
  select count(*) into v_count
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'scheduled_notifications'
    and not t.tgisinternal;
  perform pg_temp.assert_eq(v_count, 0, 'scheduled_notifications has no audit or user triggers');
end;
$$;
