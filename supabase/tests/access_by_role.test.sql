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

-- Guest with Module access (ADR 0021): their own profile, Facility and Module access, nothing else.
select pg_temp.act_as_owner();
select pg_temp.create_guest() as guest \gset
select pg_temp.create_guest() as other_guest \gset
do $$
declare
  v_facility_id constant bigint := pg_temp.default_facility_id();
  v_student     constant bigint := pg_temp.create_student('Ben', 'Hidden');
  v_submission  bigint;
begin
  -- Rows of the tables the seed leaves empty, so that reading none of them means something.
  insert into public.announcements (facility_id, title, body, audience_type)
  values (v_facility_id, 'For everyone', 'Not for Guests', 'everyone');
  insert into public.cycles (facility_id, first_day, last_day) values (v_facility_id, '2097-05-01', '2097-05-15');
  insert into public.holiday_periods (facility_id, first_day, last_day) values (v_facility_id, '2097-05-01', '2097-05-15');
  insert into public.uni_plan_submissions (facility_id, student_id) values (v_facility_id, v_student)
  returning id into v_submission;
  insert into public.uni_plan_submission_entries (facility_id, submission_id, weekday, start_time, end_time)
  values (v_facility_id, v_submission, 1, '09:00', '10:00');
end $$;
-- Another Guest's, of a Module this one has too: only whose they are keeps them back.
insert into public.notifications (facility_id, user_id, module, kind, link)
values (pg_temp.default_facility_id(), :'other_guest', 'laundry', 'test', '/guest/laundry');
insert into public.notification_preferences (user_id, module, kind, push_enabled)
values (:'other_guest', 'laundry', 'test', false);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, locale)
values (:'other_guest', 'https://push.example/other-guest', 'k', 'a', 'en');

select pg_temp.act_as(:'guest');
select pg_temp.assert_rows('select id from public.profiles', format('select %L::uuid', :'guest'),
  'a Guest sees only their own profile');
select pg_temp.assert_rows('select id from public.facilities', 'select pg_temp.default_facility_id()',
  'a Guest sees only their own Facility');
select pg_temp.assert_rows('select user_id, module_id from public.module_access',
  format('select %L::uuid, ''laundry''::text', :'guest'), 'a Guest sees only their own Module access');

-- Every other table and view, so a new one is covered without being listed here. One that Guests may
-- read (a Module's that supports them) goes on this list and is tested with its Module.
do $$
declare
  v_table text;
  v_seen  boolean;
begin
  for v_table in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
      and c.relname not in ('profiles', 'facilities', 'module_access')
    order by 1
  loop
    begin
      execute format('select exists (select 1 from public.%I)', v_table) into v_seen;
    exception when insufficient_privilege then
      v_seen := false;
    end;
    perform pg_temp.assert(not v_seen, 'a Guest reads nothing from ' || v_table);
  end loop;
end $$;

-- Reads through functions return no rows.
do $$
declare
  v_call text;
  v_rows bigint;
begin
  foreach v_call in array array[
    'announcement_author_names((select array_agg(n) from generate_series(1, 1000) n))',
    'board_at()', 'board_next()', 'board_week()', 'holiday_at(''2097-05-02'')', 'travel_windows()',
    'duty_plan_overview()', 'my_duties()',
    'my_attendance()', 'my_rate_levels()', 'roll_call_blocks()', 'roll_call_candidates()', 'roll_call_groups()',
    'roll_call_lists_used()', 'roll_call_mark_weights()', 'roll_call_titles_used_today()', 'roll_calls_used_today()',
    'roll_calls_working_on((select array_agg(n) from generate_series(1, 1000) n))',
    'saved_mark_counts(''2000-01-01'', ''2100-01-01'')'
  ] loop
    execute format('select count(*) from public.%s', v_call) into v_rows;
    perform pg_temp.assert_eq(v_rows, 0::bigint, 'a Guest reads nothing from ' || v_call);
  end loop;
end $$;
select pg_temp.assert(not public.is_staff() and not public.is_facility_admin() and not public.can_take_roll_calls()
  and public.current_student_id() is null, 'a Guest counts as neither staff, Student nor Roll call taker');
select pg_temp.assert(public.student_notes(:student) is null and public.student_is_active(:student) is null,
  'a Guest learns nothing about one Student');

-- Staff, Student and System admin commands refuse them. Those that only answer as if there were no
-- such row are called with real ids in the Modules' tests: attendance/attendance_tenant_isolation,
-- schedules/uni_plan_submission and duties/undo_fair_assign.
do $$
declare
  v_call text;
begin
  foreach v_call in array array[
    -- Core
    'set_student_group(''{}'', null)', 'set_student_clubs(1, ''{}'')', 'get_facility_code()', 'regenerate_facility_code()',
    'remove_pending_user_from_facility(gen_random_uuid())', 'leave_facility()', 'join_facility_by_code(''X'')',
    'system_list_facilities()', 'system_list_facility_users(1)', 'system_list_admins_and_unassigned()',
    'system_get_facility(''x'')', 'system_rename_facility(1, ''X'')', 'system_set_facility_active(1, false)',
    'system_regenerate_facility_code(1)', 'system_set_facility_user_role(1, auth.uid(), ''promote_admin'')',
    'system_set_system_admin_role(auth.uid(), true)', 'system_delete_unassigned_pending_user(auth.uid())',
    'create_facility(''X'')',
    -- Schedules
    'activate_group_plan_archive(1)', 'archive_group_plan(1)', 'confirm_uni_plan_submission(1)',
    'reject_uni_plan_submission(1)', 'submit_uni_plan(''[]'')', 'uni_plan_last_changed(1)',
    -- Duties
    'create_duty_plan_draft()', 'publish_duty_plan_draft()', 'schedule_duty_plan_draft(now())',
    'set_draft_student_duties(1, 1, ''{}'')', 'add_duty_fair_assignment(1, 1, 1)',
    'edit_published_duty_plan(1, now(), ''X'', now(), ''[]'')', 'record_duty_plan_past_round(''X'', now(), ''[]'')',
    'delete_archived_duty_plan(1, now())', 'delete_planned_round(1, now())', 'publish_planned_round_now(1, now())',
    'unschedule_planned_round(1, now())', 'retire_duty_type(1, true)', 'move_duty_type(1, true)',
    'move_duty_area(1, true)', 'delete_duty_area(1)',
    -- Attendance
    'start_roll_call(1, ''selection'', null, ''[]'')', 'set_roll_call_students(1, ''selection'', null, ''[]'')',
    'batch_update_roll_call_marks(''[]'')', 'move_roll_call_title(1, true)', 'move_roll_call_mark(1, true)',
    'set_roll_call_mark_locations(1, ''{}'')'
  ] loop
    perform pg_temp.assert_raises('select public.' || v_call, 'a Guest cannot call ' || v_call, '42501');
  end loop;
end $$;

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
        'guest_reads_notification',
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
        'unread_notification_count',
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
