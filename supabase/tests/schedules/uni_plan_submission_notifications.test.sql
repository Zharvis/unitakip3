-- Schedules Uni plan submission waiting Notifications settle automatically in the database
-- whenever a pending submission leaves `pending` (confirm, reject, manual withdraw, replacement,
-- Student deactivation, account unlink/relink, role change, User deletion, or Student deletion).
--
-- Each case creates a fresh Student account with a pending submission and a corresponding
-- `uni_plan_submission_waiting` Notification for two Staff members, plus a bystander whose
-- waiting Notification must stay unsettled.

select pg_temp.create_user('staff') as staff_a \gset
select pg_temp.create_user('staff') as staff_b \gset

-- Creates a Student account with one pending submission and sends a waiting Notification to all
-- Staff with settle_key `uni-plan-submission:<id>`. Remembers '<name>' (Student) and
-- '<name>_sub' (submission id); returns the Student account user id. Leaves you acting as owner.
create function pg_temp.student_with_waiting_notif(p_name text)
returns uuid
language plpgsql
as $$
declare
  v_user uuid;
  v_sub  bigint;
begin
  perform pg_temp.act_as_owner();
  perform pg_temp.remember(p_name, pg_temp.create_student(p_name, 'Notif'));
  v_user := pg_temp.create_student_account(pg_temp.fx(p_name));
  perform pg_temp.act_as(v_user);
  v_sub := public.submit_uni_plan(
    '[{"weekday": 1, "start_time": "09:00", "end_time": "11:00", "title": "Algebra"}]');
  perform pg_temp.remember(p_name || '_sub', v_sub);
  perform pg_temp.act_as_owner();
  perform public.send_notifications(
    p_module     => 'schedules',
    p_kind       => 'uni_plan_submission_waiting',
    p_audience   => 'all_staff',
    p_params     => jsonb_build_object('firstName', p_name, 'lastName', 'Notif'),
    p_link       => '/submissions/' || v_sub,
    p_settle_key => 'uni-plan-submission:' || v_sub
  );
  return v_user;
end;
$$;

-- Number of unsettled waiting Notifications for `<name>_sub` across staff_a and staff_b.
create function pg_temp.unsettled_count(p_name text, p_staff_a uuid, p_staff_b uuid)
returns bigint
language sql
as $$
  select count(*)
  from public.notifications
  where module = 'schedules'
    and settle_key = 'uni-plan-submission:' || pg_temp.fx(p_name || '_sub')
    and user_id in (p_staff_a, p_staff_b)
    and settled_at is null
$$;

-- Number of settled (and still unread: read_at is null) waiting Notifications for `<name>_sub`.
create function pg_temp.settled_unread_count(p_name text, p_staff_a uuid, p_staff_b uuid)
returns bigint
language sql
as $$
  select count(*)
  from public.notifications
  where module = 'schedules'
    and settle_key = 'uni-plan-submission:' || pg_temp.fx(p_name || '_sub')
    and user_id in (p_staff_a, p_staff_b)
    and settled_at is not null
    and read_at is null
$$;

select pg_temp.student_with_waiting_notif('bystander') as bystander_user \gset
select pg_temp.assert_eq(pg_temp.unsettled_count('bystander', :'staff_a', :'staff_b'), 2::bigint,
  'setup: both Staff members have an unsettled waiting Notification');

-- ─────────────────────────────────────────────────────────────
-- Confirming a pending submission settles it for all Staff without touching read_at.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('confirmed') as confirmed_user \gset
select pg_temp.act_as(:'staff_a');
select public.confirm_uni_plan_submission(pg_temp.fx('confirmed_sub'));
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('confirmed', :'staff_a', :'staff_b'), 0::bigint,
  'confirm: settles waiting Notification for all Staff');
select pg_temp.assert_eq(pg_temp.settled_unread_count('confirmed', :'staff_a', :'staff_b'), 2::bigint,
  'confirm: settling does not mutate read_at');
select pg_temp.assert_eq(pg_temp.unsettled_count('bystander', :'staff_a', :'staff_b'), 2::bigint,
  'confirm: bystander waiting Notification stays unsettled');

-- ─────────────────────────────────────────────────────────────
-- Rejecting a pending submission settles it for all Staff.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('rejected') as rejected_user \gset
select pg_temp.act_as(:'staff_b');
select public.reject_uni_plan_submission(pg_temp.fx('rejected_sub'), 'Missing Thursday');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('rejected', :'staff_a', :'staff_b'), 0::bigint,
  'reject: settles waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Manually withdrawing a pending submission settles it for all Staff.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('withdrawn') as withdrawn_user \gset
select pg_temp.act_as(:'withdrawn_user');
select public.withdraw_uni_plan_submission(pg_temp.fx('withdrawn_sub'));
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('withdrawn', :'staff_a', :'staff_b'), 0::bigint,
  'manual withdraw: settles waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Replacing a pending submission by submitting a new one settles the old waiting Notification.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('replaced') as replaced_user \gset
select pg_temp.act_as(:'replaced_user');
select pg_temp.remember('replaced_sub2', public.submit_uni_plan(
  '[{"weekday": 2, "start_time": "10:00", "end_time": "12:00"}]'));
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('replaced', :'staff_a', :'staff_b'), 0::bigint,
  'replacement: settles old waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Deactivating the Student settles its pending submission's waiting Notification.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('inactive') as inactive_user \gset
select pg_temp.act_as(:'staff_a');
update public.students set is_active = false where id = pg_temp.fx('inactive');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('inactive', :'staff_a', :'staff_b'), 0::bigint,
  'deactivate: settles waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Unlinking the Student account settles its pending submission's waiting Notification.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('unlinked') as unlinked_user \gset
select pg_temp.act_as_facility_admin();
update public.profiles set student_id = null where id = :'unlinked_user';
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('unlinked', :'staff_a', :'staff_b'), 0::bigint,
  'unlink: settles waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Moving the Student account to another Student settles the old Student's waiting Notification.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('relinked') as relinked_user \gset
select pg_temp.remember('relinked_target', pg_temp.create_student('Relink', 'Target'));
select pg_temp.act_as_facility_admin();
update public.profiles set student_id = pg_temp.fx('relinked_target') where id = :'relinked_user';
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('relinked', :'staff_a', :'staff_b'), 0::bigint,
  'relink: settles old waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Changing the User's role away from `student` settles its waiting Notification.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('role_changed') as role_changed_user \gset
select pg_temp.act_as_facility_admin();
update public.profiles set role = 'staff' where id = :'role_changed_user';
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('role_changed', :'staff_a', :'staff_b'), 0::bigint,
  'role change: settles waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Deleting the User settles its pending submission's waiting Notification.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('user_deleted') as user_deleted_user \gset
delete from auth.users where id = :'user_deleted_user';
select pg_temp.assert_eq(pg_temp.unsettled_count('user_deleted', :'staff_a', :'staff_b'), 0::bigint,
  'user delete: settles waiting Notification for all Staff');

-- ─────────────────────────────────────────────────────────────
-- Deleting the Student settles its pending submission's waiting Notification.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_waiting_notif('student_deleted') as student_deleted_user \gset
select pg_temp.act_as_facility_admin();
delete from public.students where id = pg_temp.fx('student_deleted');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.unsettled_count('student_deleted', :'staff_a', :'staff_b'), 0::bigint,
  'student delete: settles waiting Notification for all Staff');

-- Bystander stayed unsettled through every case above.
select pg_temp.assert_eq(pg_temp.unsettled_count('bystander', :'staff_a', :'staff_b'), 2::bigint,
  'bystander: still unsettled after all other terminal transitions');
