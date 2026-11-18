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

-- Staff: reads the board, can't change the global settings.
select pg_temp.act_as_owner();
select holiday_mode as holiday_before from public.app_settings \gset
select pg_temp.act_as_staff();
select pg_temp.assert(
  exists (select 1 from public.board_at() where student_id = :student),
  'staff see the student on the board'
);
update public.app_settings set holiday_mode = not holiday_mode where id;
select pg_temp.assert_eq(
  (select holiday_mode from public.app_settings), :'holiday_before'::boolean,
  'staff cannot change the settings'
);

-- Admin: can change the global settings.
select pg_temp.act_as_admin();
update public.app_settings set holiday_mode = not holiday_mode where id;
select pg_temp.assert_eq(
  (select holiday_mode from public.app_settings), not :'holiday_before'::boolean,
  'admin can change the settings'
);
