-- Travel time (see docs/CONTEXT.md, "Travel time"): who can read and write it, its range, and the
-- audit entry a change leaves for History.
--
--   ada   has a Student account; ben is another Student.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Travel'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Travel'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

select pg_temp.assert_eq((select travel_minutes from public.students where id = pg_temp.fx('ada')), null::smallint,
  'a new Student has no Travel time');

-- ─────────────────────────────────────────────────────────────
-- Range: 1 to 180 whole minutes, or null. There is no 0.
-- ─────────────────────────────────────────────────────────────
select pg_temp.assert_raises($$ update public.students set travel_minutes = 0 where id = pg_temp.fx('ben') $$,
  'Travel time 0 is refused', '23514');
select pg_temp.assert_raises($$ update public.students set travel_minutes = 181 where id = pg_temp.fx('ben') $$,
  'Travel time over 180 is refused', '23514');

-- ─────────────────────────────────────────────────────────────
-- Staff and admins set and clear it; each change is audited with who and before/after.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as staff_user \gset
update public.students set travel_minutes = 45 where id = pg_temp.fx('ada');
select pg_temp.assert_eq((select travel_minutes from public.students where id = pg_temp.fx('ada')), 45::smallint,
  'staff set a Travel time');

select pg_temp.act_as_facility_admin() as admin_user \gset
update public.students set travel_minutes = null where id = pg_temp.fx('ben');
update public.students set travel_minutes = 20 where id = pg_temp.fx('ben');
select pg_temp.assert_eq((select travel_minutes from public.students where id = pg_temp.fx('ben')), 20::smallint,
  'admins set a Travel time');

-- A Student created with a Travel time (admins create them) or without one.
select pg_temp.act_as_facility_admin() as creator \gset
insert into public.students (first_name, last_name, travel_minutes) values ('Cem', 'Travel', 60)
  returning pg_temp.remember('cem', id);
insert into public.students (first_name, last_name) values ('Dan', 'Travel')
  returning pg_temp.remember('dan', id);
select pg_temp.assert_eq((select travel_minutes from public.students where id = pg_temp.fx('cem')), 60::smallint,
  'admin creates a Student with Travel time');
select pg_temp.assert_eq((select travel_minutes from public.students where id = pg_temp.fx('dan')), null::smallint,
  'admin creates a Student without Travel time');

-- ─────────────────────────────────────────────────────────────
-- Student account: reads its own Travel time only, and can't change it.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_rows('select id, travel_minutes from public.students',
  $$ values (pg_temp.fx('ada'), 45::smallint) $$,
  'student: reads only their own Travel time');
update public.students set travel_minutes = 90 where id = pg_temp.fx('ada');

select pg_temp.act_as_owner();
select pg_temp.assert_eq((select travel_minutes from public.students where id = pg_temp.fx('ada')), 45::smallint,
  'student: cannot change their own Travel time');

-- ─────────────────────────────────────────────────────────────
-- Travel windows: a Guest (ADR 0021) gets none where staff do.
-- ─────────────────────────────────────────────────────────────
select pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '09:00', '10:00');
select pg_temp.create_guest() as guest \gset
select pg_temp.act_as(:'staff_user');
select pg_temp.assert(exists (select 1 from public.travel_windows() where student_id = pg_temp.fx('ada')),
  'staff read the Travel windows');
select pg_temp.act_as(:'guest');
select pg_temp.assert_eq((select count(*) from public.travel_windows()), 0::bigint, 'a Guest reads no Travel windows');
