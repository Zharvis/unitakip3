-- Who can reach the board and the profiles, per role. Also proves the act_as_* helpers work.

select pg_temp.create_student('Ada', 'Access') as student \gset

-- Anonymous: no access to the board function at all.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.board_at()', 'anon cannot call board_at', '42501');

-- Pending: signed in, waiting room only. Sees their own profile, no students.
select pg_temp.act_as_pending() as pending \gset
select pg_temp.assert_eq((select count(*) from public.board_at()), 0::bigint, 'pending sees no board rows');
select pg_temp.assert_eq((select count(*) from public.students), 0::bigint, 'pending sees no students');
select pg_temp.assert_rows(
  'select id, role::text from public.profiles',
  format('select %L::uuid, ''pending''', :'pending'),
  'pending sees only their own profile'
);

-- Student role, not linked to a Student: no staff data either.
select pg_temp.act_as_student_role() as student_user \gset
select pg_temp.assert_eq((select count(*) from public.board_at()), 0::bigint, 'student role sees no board rows');
select pg_temp.assert_rows(
  'select id, role::text from public.profiles',
  format('select %L::uuid, ''student''', :'student_user'),
  'student role sees only their own profile'
);

-- Staff: reads the board, can't change the facility settings row (app_settings, the Core's; it
-- holds no settings yet, so an update shows only in updated_at, which the touch trigger sets to
-- now()). Schedules' settings: schedules/schedules_settings.test.sql.
select pg_temp.act_as_staff();
select pg_temp.assert(
  exists (select 1 from public.board_at() where student_id = :student),
  'staff see the student on the board'
);
select pg_temp.assert_eq((select count(*) from public.app_settings), 1::bigint, 'staff read the settings row');
update public.app_settings set updated_at = now() where facility_id = pg_temp.default_facility_id();
select pg_temp.act_as_owner();
select pg_temp.assert((select updated_at < now() from public.app_settings where facility_id = pg_temp.default_facility_id()), 'staff cannot change the settings');

-- Facility admin: can change the facility settings row.
select pg_temp.act_as_facility_admin();
update public.app_settings set updated_at = now() where facility_id = pg_temp.default_facility_id();
select pg_temp.act_as_owner();
select pg_temp.assert((select updated_at = now() from public.app_settings where facility_id = pg_temp.default_facility_id()), 'facility_admin can change the settings');

-- System admin: platform-only, receives no operational access.
select pg_temp.act_as_system_admin() as sysadmin \gset
select pg_temp.assert_eq((select count(*) from public.board_at()), 0::bigint, 'system_admin sees no board rows');
select pg_temp.assert_eq((select count(*) from public.students), 0::bigint, 'system_admin sees no students');
select pg_temp.assert_rows(
  'select id, role::text from public.profiles',
  format('select %L::uuid, ''system_admin''', :'sysadmin'),
  'system_admin sees only their own profile via table RLS'
);

-- Non-trigger functions in public must never grant execute to public or anon.
select pg_temp.assert_eq(
  coalesce((
    select string_agg(p.proname, ', ' order by p.proname)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype <> 'trigger'::regtype
      and (
        has_function_privilege('public', p.oid, 'execute')
        or has_function_privilege('anon', p.oid, 'execute')
      )
  ), ''),
  '',
  'no public non-trigger function is executable by public or anon'
);

-- Trigger functions in public must revoke execute from public, anon, and authenticated.
select pg_temp.assert_eq(
  coalesce((
    select string_agg(p.proname, ', ' order by p.proname)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype = 'trigger'::regtype
      and (
        has_function_privilege('public', p.oid, 'execute')
        or has_function_privilege('anon', p.oid, 'execute')
        or has_function_privilege('authenticated', p.oid, 'execute')
      )
  ), ''),
  '',
  'all trigger functions in public revoke execute from public, anon, and authenticated'
);

-- Internal non-trigger SQL functions (seeders, copy helpers, generators, notification/cron engines)
-- must revoke execute from public, anon, and authenticated.
select pg_temp.assert_eq(
  coalesce((
    select string_agg(p.proname, ', ' order by p.proname)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'attendance_copy_facility_settings',
        'attendance_seed_facility',
        'board_at_for_facility',
        'can_read_roll_call',
        'cancel_scheduled_notification',
        'claim_due_scheduled_notifications',
        'dispatch_scheduled_notifications',
        'duties_copy_facility_settings',
        'duties_seed_facility',
        'duty_changes_for_active_students',
        'duty_plan_student_changes',
        'duty_plan_student_sets',
        'duty_type_backfill_code',
        'generate_facility_join_code',
        'generate_public_id',
        'lock_duty_plan_round_order',
        'purge_old_notifications',
        'resolve_notification_audience',
        'resolve_notification_facility_id',
        'rewrite_entity_notification_links',
        'roll_call_new_rows',
        'schedule_notification',
        'schedules_copy_facility_settings',
        'schedules_seed_facility',
        'send_notifications',
        'settle_expired_announcement_notifications',
        'settle_notifications',
        'store_roll_call_blocks',
        'student_group_id',
        'withdraw_pending_uni_plan_submission'
      )
      and (
        has_function_privilege('public', p.oid, 'execute')
        or has_function_privilege('anon', p.oid, 'execute')
        or has_function_privilege('authenticated', p.oid, 'execute')
      )
  ), ''),
  '',
  'internal non-trigger functions in public revoke execute from public, anon, and authenticated'
);

-- History / audit_log and audit schema are removed.
select pg_temp.assert(
  to_regclass('public.audit_log') is null,
  'public.audit_log is dropped'
);
select pg_temp.assert(
  not exists (select 1 from pg_namespace where nspname = 'audit'),
  'audit schema is dropped'
);
