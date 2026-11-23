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

select pg_temp.act_as_admin() as admin_user \gset
update public.students set travel_minutes = null where id = pg_temp.fx('ben');
update public.students set travel_minutes = 20 where id = pg_temp.fx('ben');
select pg_temp.assert_eq((select travel_minutes from public.students where id = pg_temp.fx('ben')), 20::smallint,
  'admins set a Travel time');

-- Other changes to a Student leave no Travel time entry.
select pg_temp.act_as_staff();
update public.students set first_name = 'Adele' where id = pg_temp.fx('ada');

-- A Student created with a Travel time (admins create them) gets an insert entry; one created
-- without gets none.
select pg_temp.act_as_admin() as creator \gset
insert into public.students (first_name, last_name, travel_minutes) values ('Cem', 'Travel', 60)
  returning pg_temp.remember('cem', id);
insert into public.students (first_name, last_name) values ('Dan', 'Travel')
  returning pg_temp.remember('dan', id);

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select row_id, action, actor_id, old_data, new_data from public.audit_log
            where table_name = 'student_travel_time' and row_id = any(%L::bigint[]) $$,
         pg_temp.fx_ids('ada', 'ben', 'cem', 'dan')),
  format($$ values
    (%1$s::bigint, 'update'::text, %2$L::uuid,
      jsonb_build_object('student_id', %1$s, 'travel_minutes', null),
      jsonb_build_object('student_id', %1$s, 'travel_minutes', 45)),
    (%3$s::bigint, 'update'::text, %4$L::uuid,
      jsonb_build_object('student_id', %3$s, 'travel_minutes', null),
      jsonb_build_object('student_id', %3$s, 'travel_minutes', 20)),
    (%5$s::bigint, 'insert'::text, %6$L::uuid,
      null::jsonb,
      jsonb_build_object('student_id', %5$s, 'travel_minutes', 60)) $$,
    pg_temp.fx('ada'), :'staff_user', pg_temp.fx('ben'), :'admin_user', pg_temp.fx('cem'), :'creator'),
  'audit: each Travel time change is logged once under student_travel_time, with its actor and before/after'
);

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
