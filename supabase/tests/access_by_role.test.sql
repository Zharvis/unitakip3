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
update public.app_settings set updated_at = now() where id;
select pg_temp.act_as_owner();
select pg_temp.assert((select updated_at < now() from public.app_settings), 'staff cannot change the settings');

-- Admin: can change the facility settings row.
select pg_temp.act_as_admin();
update public.app_settings set updated_at = now() where id;
select pg_temp.act_as_owner();
select pg_temp.assert((select updated_at = now() from public.app_settings), 'admin can change the settings');
