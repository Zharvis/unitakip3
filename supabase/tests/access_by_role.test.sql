-- Who can reach the board and the profiles, per role. Also proves the act_as_* helpers work.

select pg_temp.create_student('Ada', 'Access') as student \gset
update public.students set notes = 'Staff only' where id = :student;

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
select pg_temp.assert_eq(public.student_notes(:student), 'Staff only', 'staff read a Student''s notes');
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

-- Functions: what a Guest gets from each is checked from the catalogue, in client_functions.test.sql.
select pg_temp.assert(not public.is_staff() and not public.is_facility_admin() and not public.can_take_roll_calls()
  and public.current_student_id() is null, 'a Guest counts as neither staff, Student nor Roll call taker');
select pg_temp.assert(public.student_notes(:student) is null, 'a Guest reads no Student''s notes');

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

-- Which non-trigger functions authenticated may execute: client_functions.test.sql.

-- History / audit_log and audit schema are removed.
select pg_temp.assert(
  to_regclass('public.audit_log') is null,
  'public.audit_log is dropped'
);
select pg_temp.assert(
  not exists (select 1 from pg_namespace where nspname = 'audit'),
  'audit schema is dropped'
);
