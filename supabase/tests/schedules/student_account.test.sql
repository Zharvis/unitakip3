-- Student accounts: the link to a Student, and what a Student account can read and write
-- (see docs/CONTEXT.md, "Student account", "My week" and "Permissions").
--
-- Monday 2026-11-16, Europe/Berlin.
--   ada   Uni 08:00–12:00 "Lecture", Exception at the doctor 13:00–14:00, member of Football
--   ben   Uni 09:00–11:00, Exception, member of Football, has staff notes
--   Football: 14:00–16:00 at the sports hall. Chess (ben only): 16:00–17:00.

select pg_temp.set_settings(p_holiday_mode => false);
select pg_temp.remember('sports_hall', pg_temp.create_location('Sports hall'));
select pg_temp.remember('doctor', pg_temp.create_location('Doctor'));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Account'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Other'));
update public.students set notes = 'Staff only' where id = pg_temp.fx('ben');
update public.students set notes = 'Also staff only' where id = pg_temp.fx('ada');

select pg_temp.remember('ada_uni', pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '08:00', '12:00', 'Lecture'));
select pg_temp.remember('ben_uni', pg_temp.add_uni_entry(pg_temp.fx('ben'), 1, '09:00', '11:00'));
select pg_temp.remember('ada_exc', pg_temp.add_exception(pg_temp.fx('ada'),
  '2026-11-16 13:00 Europe/Berlin', '2026-11-16 14:00 Europe/Berlin', pg_temp.fx('doctor'), 'Doctor'));
select pg_temp.remember('ben_exc', pg_temp.add_exception(pg_temp.fx('ben'),
  '2026-11-16 12:00 Europe/Berlin', '2026-11-16 13:00 Europe/Berlin', pg_temp.fx('doctor'), 'Dentist'));

select pg_temp.remember('football', pg_temp.create_group('Football', array[pg_temp.fx('ada'), pg_temp.fx('ben')]));
select pg_temp.remember('chess', pg_temp.create_club('Chess', array[pg_temp.fx('ben')]));
select pg_temp.remember('football_entry', pg_temp.add_group_entry(pg_temp.fx('football'),
  1, '14:00', '16:00', pg_temp.fx('sports_hall')));
select pg_temp.remember('chess_entry', pg_temp.add_group_entry(pg_temp.fx('chess'),
  1, '16:00', '17:00', pg_temp.fx('sports_hall')));
select pg_temp.remember('football_archive', pg_temp.create_group_plan_archive(pg_temp.fx('football'), 'Archived'));
select pg_temp.add_group_plan_archive_entry(pg_temp.fx('football_archive'), 1, '17:00', '18:00', pg_temp.fx('sports_hall'));

-- What the board says as staff in the Facility, to compare student results against.
select pg_temp.act_as_staff();
create temp table expected_now as
  select * from public.board_at('2026-11-16 10:00 Europe/Berlin')
  where student_id = any(pg_temp.fx_ids('ada', 'ben'));
create temp table expected_next as
  select * from public.board_next('2026-11-16 10:00 Europe/Berlin')
  where student_id = any(pg_temp.fx_ids('ada', 'ben'));
grant select on expected_now, expected_next to authenticated;

select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset
select pg_temp.create_student_account(pg_temp.fx('ben')) as ben_user \gset

-- ─────────────────────────────────────────────────────────────
-- Staff: board results are unchanged by the student policies.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_eq((select count(*) from expected_now), 2::bigint, 'fixture: both students on the board');
select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 10:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'ben')) $$,
  'select * from expected_now',
  'staff: board_at is unchanged'
);
select pg_temp.assert_rows(
  $$ select * from public.board_next('2026-11-16 10:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'ben')) $$,
  'select * from expected_next',
  'staff: board_next is unchanged'
);
select pg_temp.assert_eq(public.student_notes(pg_temp.fx('ben')), 'Staff only', 'staff read notes through student_notes()');
select pg_temp.assert_eq(public.current_student_id(), null::bigint, 'staff have no current Student');

-- ─────────────────────────────────────────────────────────────
-- Student account (Ada): reads only her own week.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq(public.current_student_id(), pg_temp.fx('ada'), 'current_student_id is the linked Student');

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 10:00 Europe/Berlin') $$,
  $$ select * from expected_now where student_id = pg_temp.fx('ada') $$,
  'student: board_at returns only their own row'
);
select pg_temp.assert_rows(
  $$ select * from public.board_next('2026-11-16 10:00 Europe/Berlin') $$,
  $$ select * from expected_next where student_id = pg_temp.fx('ada') $$,
  'student: board_next returns only their own row'
);
-- Later in the day: the Exception, then Football (via the group plan).
select pg_temp.assert_rows(
  $$ select student_id, source, location_id from public.board_at('2026-11-16 13:30 Europe/Berlin') $$,
  $$ values (pg_temp.fx('ada'), 'exception'::text, pg_temp.fx('doctor')) $$,
  'student: sees their own Exception on the board'
);
select pg_temp.assert_rows(
  $$ select student_id, source, group_id from public.board_at('2026-11-16 15:00 Europe/Berlin') $$,
  $$ values (pg_temp.fx('ada'), 'group'::text, pg_temp.fx('football')) $$,
  'student: sees their own group activity on the board'
);

select pg_temp.assert_rows('select id from public.students', $$ select pg_temp.fx('ada') $$,
  'student: reads only their own Student');
select pg_temp.assert_raises('select notes from public.students', 'student: cannot read staff notes', '42501');
select pg_temp.assert_eq(public.student_notes(pg_temp.fx('ada')), null::text,
  'student: student_notes() returns nothing, even for themselves');
select pg_temp.assert_rows('select id from public.student_schedule_entries', $$ select pg_temp.fx('ada_uni') $$,
  'student: reads only their own Uni plan');
select pg_temp.assert_rows('select id from public.student_exceptions', $$ select pg_temp.fx('ada_exc') $$,
  'student: reads only their own Exceptions');
select pg_temp.assert_rows('select group_id, student_id from public.group_members',
  $$ select pg_temp.fx('football'), pg_temp.fx('ada') $$,
  'student: reads only their own group memberships');
select pg_temp.assert_rows('select id from public.groups', $$ select pg_temp.fx('football') $$,
  'student: reads only their own groups');
select pg_temp.assert_rows('select id from public.group_schedule_entries', $$ select pg_temp.fx('football_entry') $$,
  'student: reads only their own groups'' plans');
select pg_temp.assert((select count(*) from public.schedules_settings) = 1, 'student: reads the Schedules settings');
select pg_temp.assert(exists (select 1 from public.locations where id = pg_temp.fx('doctor')), 'student: reads locations');
select pg_temp.assert_eq((select count(*) from public.group_plan_archives), 0::bigint, 'student: reads no archived plans');
select pg_temp.assert_eq((select count(*) from public.group_plan_archive_entries), 0::bigint, 'student: reads no archived plan entries');
select pg_temp.assert_rows('select id from public.profiles', format('select %L::uuid', :'ada_user'),
  'student: reads only their own profile');

-- Writes: inserts are refused, updates and deletes don't match any row.
select pg_temp.assert_raises(
  $$ insert into public.student_schedule_entries (student_id, weekday, start_time, end_time)
     values (pg_temp.fx('ada'), 2, '08:00', '09:00') $$,
  'student: cannot add Uni plan entries', '42501');
select pg_temp.assert_raises(
  $$ insert into public.student_exceptions (student_id, starts_at, ends_at, location_id, title)
     values (pg_temp.fx('ada'), now(), now() + interval '1 hour', pg_temp.fx('doctor'), 'Skip') $$,
  'student: cannot add Exceptions', '42501');
select pg_temp.assert_raises(
  $$ insert into public.group_members (group_id, student_id) values (pg_temp.fx('chess'), pg_temp.fx('ada')) $$,
  'student: cannot join groups', '42501');
select pg_temp.assert_raises(
  $$ insert into public.group_schedule_entries (group_id, weekday, start_time, end_time, location_id)
     values (pg_temp.fx('football'), 2, '08:00', '09:00', pg_temp.fx('sports_hall')) $$,
  'student: cannot add group plan entries', '42501');
update public.student_schedule_entries set end_time = '09:00';
delete from public.student_exceptions;
delete from public.group_members;
update public.group_schedule_entries set end_time = '15:00';
delete from public.student_schedule_entries;
delete from public.group_schedule_entries;
update public.students set outside_paused = true;
update public.students set first_name = 'Hacked';
update public.schedules_settings set holiday_mode = true where facility_id = pg_temp.default_facility_id();
update public.profiles set student_id = pg_temp.fx('ben');

select pg_temp.act_as_owner();
select pg_temp.assert_eq((select end_time from public.student_schedule_entries where id = pg_temp.fx('ada_uni')),
  '12:00'::time, 'student: Uni plan unchanged');
select pg_temp.assert(exists (select 1 from public.student_exceptions where id = pg_temp.fx('ada_exc')),
  'student: Exception unchanged');
select pg_temp.assert_eq((select count(*) from public.group_members where student_id = pg_temp.fx('ada')), 1::bigint,
  'student: memberships unchanged');
select pg_temp.assert_eq((select end_time from public.group_schedule_entries where id = pg_temp.fx('football_entry')),
  '16:00'::time, 'student: group plan unchanged');
select pg_temp.assert_eq((select count(*) from public.student_schedule_entries where student_id = pg_temp.fx('ada')),
  1::bigint, 'student: cannot delete Uni plan entries');
select pg_temp.assert(exists (select 1 from public.group_schedule_entries where id = pg_temp.fx('football_entry')),
  'student: cannot delete group plan entries');
select pg_temp.assert_eq((select outside_paused from public.students where id = pg_temp.fx('ada')), false,
  'student: pause switch unchanged');
select pg_temp.assert_eq((select first_name from public.students where id = pg_temp.fx('ada')), 'Ada',
  'student: cannot edit their Student');
select pg_temp.assert_eq((select holiday_mode from public.schedules_settings where facility_id = pg_temp.default_facility_id()),
  false, 'student: settings unchanged');
select pg_temp.assert_eq((select student_id from public.profiles where id = :'ada_user'), pg_temp.fx('ada'),
  'student: cannot change their own link');

-- ─────────────────────────────────────────────────────────────
-- Inactive Student: the account loses access (waiting room).
-- ─────────────────────────────────────────────────────────────
update public.students set is_active = false where id = pg_temp.fx('ada');
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq(public.current_student_id(), null::bigint, 'inactive: no current Student');
select pg_temp.assert_eq((select count(*) from public.board_at()), 0::bigint, 'inactive: no board rows');
select pg_temp.assert_eq((select count(*) from public.students), 0::bigint, 'inactive: no Student');
select pg_temp.assert_eq((select count(*) from public.student_schedule_entries), 0::bigint, 'inactive: no Uni plan');
select pg_temp.assert_eq((select count(*) from public.schedules_settings), 0::bigint, 'inactive: no settings');
select pg_temp.act_as_owner();
update public.students set is_active = true where id = pg_temp.fx('ada');

-- ─────────────────────────────────────────────────────────────
-- The link's rules.
-- ─────────────────────────────────────────────────────────────
-- A Student has at most one linked User.
select pg_temp.create_user('student') as other_user \gset
select pg_temp.assert_raises(
  format('update public.profiles set student_id = %s where id = %L', pg_temp.fx('ada'), :'other_user'),
  'a Student has at most one linked User', '23505');

-- Only `student` users can be linked.
select pg_temp.create_user('pending') as pending_user \gset
update public.profiles set student_id = pg_temp.fx('ada') where id = :'pending_user';
select pg_temp.assert_eq((select student_id from public.profiles where id = :'pending_user'), null::bigint,
  'a non-student User cannot be linked');

-- Only active Students can be linked.
select pg_temp.remember('inactive', pg_temp.create_student('Ina', 'Inactive', p_is_active => false));
select pg_temp.assert_raises(
  format('update public.profiles set student_id = %s where id = %L', pg_temp.fx('inactive'), :'other_user'),
  'an inactive Student cannot be linked', '23514');

-- Only admins set or clear a link.
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Unlinked'));
select pg_temp.act_as_staff();
update public.profiles set student_id = pg_temp.fx('cem') where id = :'other_user';
update public.profiles set student_id = null where id = :'ada_user';
select pg_temp.act_as_owner();
select pg_temp.assert_eq((select student_id from public.profiles where id = :'other_user'), null::bigint,
  'staff cannot set a link');
select pg_temp.assert_eq((select student_id from public.profiles where id = :'ada_user'), pg_temp.fx('ada'),
  'staff cannot clear a link');

select pg_temp.act_as_facility_admin();
update public.profiles set student_id = pg_temp.fx('cem') where id = :'other_user';
select pg_temp.assert_eq((select student_id from public.profiles where id = :'other_user'), pg_temp.fx('cem'),
  'admin sets a link');
-- An admin can still deactivate a linked Student (the check only applies when linking).
update public.students set is_active = false where id = pg_temp.fx('cem');
select pg_temp.assert_eq((select student_id from public.profiles where id = :'other_user'), pg_temp.fx('cem'),
  'deactivating a linked Student keeps the link');

-- Changing the role away from `student` clears the link.
update public.profiles set role = 'staff' where id = :'other_user';
select pg_temp.assert_eq((select student_id from public.profiles where id = :'other_user'), null::bigint,
  'changing the role away from student clears the link');

-- Deleting the Student clears the link.
delete from public.students where id = pg_temp.fx('ben');
select pg_temp.act_as_owner();
select pg_temp.assert_eq((select student_id from public.profiles where id = :'ben_user'), null::bigint,
  'deleting the Student clears the link');
select pg_temp.act_as(:'ben_user');
select pg_temp.assert_eq(public.current_student_id(), null::bigint, 'an unlinked account has no current Student');
select pg_temp.assert_eq((select count(*) from public.board_at()), 0::bigint, 'an unlinked account sees no board rows');
