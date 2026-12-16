-- Correcting and deleting a saved Roll call (#107). Any staff member may change a saved Roll call's
-- marks, notes and students, with no time limit. Deleting a Roll call removes its rows; deleting
-- a Student removes their rows; deactivating one keeps everything.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Correction'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Correction'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Correction'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Evening roll call'));

-- A saved Roll call, and an open one, both with Ada and Ben.
select pg_temp.act_as_staff() as starter \gset
select pg_temp.remember('saved', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada'), pg_temp.fx('ben')]));
select pg_temp.remember('open', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada'), pg_temp.fx('ben')]));
update public.roll_call_students set mark_id = pg_temp.mark('present') where roll_call_id = pg_temp.fx('saved');
update public.roll_call_students set note = 'late bus' where roll_call_id = pg_temp.fx('open') and student_id = pg_temp.fx('ben');
update public.roll_calls set status = 'saved' where id = pg_temp.fx('saved');

-- ─────────────────────────────────────────────────────────────
-- Correcting: a colleague who didn't start it can change marks, notes and students.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as colleague \gset
update public.roll_call_students set mark_id = pg_temp.mark('absent')
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ada');
update public.roll_call_students set note = 'picked up early'
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ben');
update public.roll_call_students set note = 'picked up early'
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ben');
insert into public.roll_call_students (roll_call_id, student_id) values (pg_temp.fx('saved'), pg_temp.fx('cem'));
delete from public.roll_call_students where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ben');

select pg_temp.assert_rows(
  format($$ select student_id, mark_id, marked_by from public.roll_call_students where roll_call_id = %s $$, pg_temp.fx('saved')),
  format($$ values (%s::bigint, %s::bigint, %L::uuid), (%s, null, null) $$,
    pg_temp.fx('ada'), pg_temp.mark('absent'), :'colleague', pg_temp.fx('cem')),
  'a saved Roll call''s marks and students can be changed by any staff member'
);
select pg_temp.assert_eq((select status from public.roll_calls where id = pg_temp.fx('saved')), 'saved',
  'it stays saved');

-- ─────────────────────────────────────────────────────────────
-- Deactivating a Student keeps their rows.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
update public.students set is_active = false where id = pg_temp.fx('ada');
select pg_temp.assert_eq(
  (select count(*) from public.roll_call_students where student_id = pg_temp.fx('ada')), 2::bigint,
  'a deactivated Student keeps their rows in saved and open Roll calls'
);
select pg_temp.assert_eq(
  (select mark_id from public.roll_call_students where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ada')),
  pg_temp.mark('absent'), 'and their marks'
);

-- ─────────────────────────────────────────────────────────────
-- Deleting a Student removes their rows.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_facility_admin() as remover \gset
delete from public.students where id = pg_temp.fx('cem');
select pg_temp.assert(not exists (select 1 from public.roll_call_students where student_id = pg_temp.fx('cem')),
  'a deleted Student''s rows are gone');
delete from public.students where id = pg_temp.fx('ben');
select pg_temp.assert_eq(
  (select count(*) from public.roll_call_students where roll_call_id = pg_temp.fx('open')), 1::bigint,
  'a deleted Student leaves an open Roll call too'
);

-- ─────────────────────────────────────────────────────────────
-- Deleting a saved Roll call removes it and its rows.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'colleague');
delete from public.roll_calls where id = pg_temp.fx('saved');
select pg_temp.act_as_owner();
select pg_temp.assert(not exists (select 1 from public.roll_call_students where roll_call_id = pg_temp.fx('saved')),
  'its rows are gone');

-- A Student account can't delete one.
select pg_temp.create_student_account(pg_temp.create_student('Dan', 'Correction')) as account \gset
select pg_temp.act_as(:'account');
delete from public.roll_calls where id = pg_temp.fx('open');
select pg_temp.act_as_owner();
select pg_temp.assert(exists (select 1 from public.roll_calls where id = pg_temp.fx('open')),
  'a Student account''s delete changes nothing');
