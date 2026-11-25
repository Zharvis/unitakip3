-- Core Notifications: RLS on push_subscriptions & notification_preferences,
-- shared-device endpoint transfer, access-loss cleanup triggers, and audit_log exclusion.

do $$
declare
  v_staff1       uuid := pg_temp.create_user('staff');
  v_staff2       uuid := pg_temp.create_user('staff');
  v_admin        uuid := pg_temp.create_user('admin');
  v_pending      uuid := pg_temp.create_user('pending');
  v_unlinked     uuid := pg_temp.create_user('student');

  v_s1           bigint := pg_temp.create_student('Ada', 'Lovelace', true);
  v_s2           bigint := pg_temp.create_student('Grace', 'Hopper', true);
  v_s_inactive   bigint := pg_temp.create_student('Alan', 'Turing', true);

  v_student1     uuid := pg_temp.create_student_account(v_s1);
  v_student2     uuid := pg_temp.create_student_account(v_s2);
  v_inactive_u   uuid := pg_temp.create_student_account(v_s_inactive);

  v_audit_before bigint;
  v_audit_after  bigint;
  v_sub          public.push_subscriptions;
  v_count        int;
  v_owner        uuid;
  v_locale       text;
  v_enabled      boolean;
begin
  -- Deactivate Alan after linking to test inactive linked Student account.
  update public.students set is_active = false where id = v_s_inactive;

  -- Record audit_log count before subscription/preference activity.
  select count(*) into v_audit_before from public.audit_log;

  -- ── 1. anon is completely blocked ──────────────────────────────────────────
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    'select * from public.push_subscriptions',
    'anon cannot read push_subscriptions', '42501');
  perform pg_temp.assert_raises(
    'select * from public.notification_preferences',
    'anon cannot read notification_preferences', '42501');
  perform pg_temp.assert_raises(
    'select * from public.upsert_push_subscription(''https://push.example/a'', ''p'', ''a'', ''en'')',
    'anon cannot call upsert_push_subscription', '42501');

  -- ── 2. Waiting-room users (pending, unlinked student, inactive student) are blocked ──
  for v_owner in select unnest(array[v_pending, v_unlinked, v_inactive_u]) loop
    perform pg_temp.act_as(v_owner);

    perform pg_temp.assert_raises(
      'select * from public.upsert_push_subscription(''https://push.example/blocked'', ''p'', ''a'', ''en'')',
      'waiting-room user cannot call upsert_push_subscription', '42501');

    perform pg_temp.assert_raises(
      format('insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, locale) values (%L, ''https://push.example/direct'', ''p'', ''a'', ''en'')', v_owner),
      'waiting-room user cannot insert push_subscriptions', '42501');

    perform pg_temp.assert_raises(
      format('insert into public.notification_preferences (user_id, module, kind, push_enabled) values (%L, ''schedules'', ''waiting'', false)', v_owner),
      'waiting-room user cannot insert notification_preferences', '42501');
  end loop;

  -- ── 3. Active staff and student accounts can manage their own subscriptions ──
  perform pg_temp.act_as(v_staff1);
  select * into v_sub
  from public.upsert_push_subscription('https://push.example/shared-1', 'key-1', 'auth-1', 'en');
  perform pg_temp.assert_eq(v_sub.user_id, v_staff1, 'upsert_push_subscription sets user_id to caller');
  perform pg_temp.assert_eq(v_sub.locale, 'en', 'upsert_push_subscription stores locale');

  -- Updating own subscription locale via RLS works.
  update public.push_subscriptions set locale = 'tr', updated_at = now()
  where endpoint = 'https://push.example/shared-1';
  select locale into v_locale from public.push_subscriptions where endpoint = 'https://push.example/shared-1';
  perform pg_temp.assert_eq(v_locale, 'tr', 'owner can update own subscription locale');

  -- Another active user cannot see, update, or delete staff1's subscription directly.
  perform pg_temp.act_as(v_student1);
  select count(*) into v_count from public.push_subscriptions;
  perform pg_temp.assert_eq(v_count, 0, 'other user cannot read staff1 push_subscription');

  delete from public.push_subscriptions where endpoint = 'https://push.example/shared-1';
  perform pg_temp.act_as_owner();
  select count(*) into v_count from public.push_subscriptions where endpoint = 'https://push.example/shared-1';
  perform pg_temp.assert_eq(v_count, 1, 'other user cannot delete staff1 push_subscription');

  -- ── 4. Shared-device endpoint transfer via upsert_push_subscription ──────────
  perform pg_temp.act_as(v_student1);
  select * into v_sub
  from public.upsert_push_subscription('https://push.example/shared-1', 'key-2', 'auth-2', 'de');
  perform pg_temp.assert_eq(v_sub.user_id, v_student1, 're-registering endpoint transfers ownership to new user');
  perform pg_temp.assert_eq(v_sub.p256dh, 'key-2', 'transfer updates p256dh');
  perform pg_temp.assert_eq(v_sub.locale, 'de', 'transfer updates locale');

  perform pg_temp.act_as(v_staff1);
  select count(*) into v_count from public.push_subscriptions where endpoint = 'https://push.example/shared-1';
  perform pg_temp.assert_eq(v_count, 0, 'previous owner no longer sees transferred subscription');

  perform pg_temp.act_as_owner();
  select count(*) into v_count from public.push_subscriptions where endpoint = 'https://push.example/shared-1';
  perform pg_temp.assert_eq(v_count, 1, 'endpoint remains unique after transfer');

  -- ── 5. notification_preferences RLS isolation ──────────────────────────────
  perform pg_temp.act_as(v_staff1);
  insert into public.notification_preferences (user_id, module, kind, push_enabled)
  values (v_staff1, 'schedules', 'uni_plan_submission_waiting', false);

  select push_enabled into v_enabled
  from public.notification_preferences
  where user_id = v_staff1 and module = 'schedules' and kind = 'uni_plan_submission_waiting';
  perform pg_temp.assert_eq(v_enabled, false, 'staff can save own notification preference');

  -- Cannot insert preference for another user.
  perform pg_temp.assert_raises(
    format('insert into public.notification_preferences (user_id, module, kind, push_enabled) values (%L, ''schedules'', ''uni_plan_submission_waiting'', false)', v_staff2),
    'user cannot insert preference for another user', '42501');

  -- Other user cannot see or modify staff1's preference.
  perform pg_temp.act_as(v_staff2);
  select count(*) into v_count from public.notification_preferences;
  perform pg_temp.assert_eq(v_count, 0, 'other user cannot read staff1 notification_preferences');

  -- Admin can also save own preference.
  perform pg_temp.act_as(v_admin);
  insert into public.notification_preferences (user_id, module, kind, push_enabled)
  values (v_admin, 'schedules', 'uni_plan_submission_waiting', true);

  -- ── 6. No audit triggers on push_subscriptions or notification_preferences ─
  perform pg_temp.act_as_owner();
  select count(*) into v_audit_after from public.audit_log;
  perform pg_temp.assert_eq(v_audit_after, v_audit_before, 'push_subscriptions and notification_preferences stay out of audit_log');

  -- ── 7. Access-loss cleanup triggers ────────────────────────────────────────
  -- Give staff2 and student2 subscriptions as well (student1 already has shared-1).
  perform pg_temp.act_as(v_staff2);
  perform public.upsert_push_subscription('https://push.example/staff2-dev', 'k-s2', 'a-s2', 'en');

  perform pg_temp.act_as(v_student2);
  perform public.upsert_push_subscription('https://push.example/student2-dev', 'k-st2', 'a-st2', 'en');

  -- 7a. Role changed to pending deletes push_subscriptions.
  perform pg_temp.act_as_owner();
  update public.profiles set role = 'pending' where id = v_staff2;
  select count(*) into v_count from public.push_subscriptions where user_id = v_staff2;
  perform pg_temp.assert_eq(v_count, 0, 'role change to pending deletes push_subscriptions');

  -- 7b. Linked Student deactivated deletes push_subscriptions.
  update public.students set is_active = false where id = v_s1;
  select count(*) into v_count from public.push_subscriptions where user_id = v_student1;
  perform pg_temp.assert_eq(v_count, 0, 'deactivating linked student deletes push_subscriptions');

  -- 7c. Linked Student unlinked deletes push_subscriptions.
  update public.profiles set student_id = null where id = v_student2;
  select count(*) into v_count from public.push_subscriptions where user_id = v_student2;
  perform pg_temp.assert_eq(v_count, 0, 'unlinking student deletes push_subscriptions');

  -- 7d. Cascade delete on profile deletion removes both subscriptions and preferences.
  perform pg_temp.act_as(v_staff1);
  perform public.upsert_push_subscription('https://push.example/staff1-dev', 'k-s1', 'a-s1', 'en');
  perform pg_temp.act_as_owner();
  delete from auth.users where id = v_staff1;
  select count(*) into v_count from public.push_subscriptions where user_id = v_staff1;
  perform pg_temp.assert_eq(v_count, 0, 'profile cascade deletes push_subscriptions');
  select count(*) into v_count from public.notification_preferences where user_id = v_staff1;
  perform pg_temp.assert_eq(v_count, 0, 'profile cascade deletes notification_preferences');
end;
$$;
