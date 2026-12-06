-- My attendance (docs/CONTEXT.md, "My attendance"; ADR 0012; #226): my_attendance([p_from]) and
-- my_attendance_rate() return only the caller's own linked, active Student's rows and rate,
-- nothing to anyone else, and never to anon. Student RLS on Roll call tables stays closed.
-- (Rate rules and staff parity: modules/attendance/my-attendance.int.test.ts.)

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Mine'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Classmate'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset
select pg_temp.remember('title', pg_temp.create_roll_call_title('Mine'));

select pg_temp.act_as_staff() as staff_user \gset
select pg_temp.remember('saved', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada'), pg_temp.fx('ben')]));
update public.roll_call_students set mark_id = pg_temp.mark('present')
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ada');
update public.roll_call_students set mark_id = pg_temp.mark('absent')
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ben');
update public.roll_calls set status = 'saved' where id = pg_temp.fx('saved');

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select roll_call_id, mark_key from public.my_attendance() $$,
  format('select %s::bigint, %L::text', pg_temp.fx('saved'), 'present'),
  'student: own mark only'
);
select pg_temp.assert_eq((select count(*) from public.my_attendance(now() - interval '1 day')), 1::bigint,
  'student: p_from keeps Roll calls started from then on');
select pg_temp.assert_eq((select count(*) from public.my_attendance(now() + interval '1 day')), 0::bigint,
  'student: p_from leaves out Roll calls started before it');
select pg_temp.assert_eq((select count(*) from public.my_attendance(null)), 1::bigint,
  'student: a null p_from is the whole history');
select pg_temp.assert_rows(
  $$ select weight_sum, counted from public.my_attendance_rate('-infinity', 'infinity') $$,
  'select 100::bigint, 1',
  'student: own rate'
);
select pg_temp.assert_eq((select count(*) from public.roll_call_students), 0::bigint,
  'student: still reads no Roll call rows directly');

select pg_temp.act_as(:'staff_user'::uuid);
select pg_temp.assert_eq((select count(*) from public.my_attendance()), 0::bigint, 'staff: no rows');
select pg_temp.assert_eq((select count(*) from public.my_attendance_rate('-infinity', 'infinity')), 0::bigint, 'staff: no rate');

select pg_temp.act_as_pending();
select pg_temp.assert_eq((select count(*) from public.my_attendance()), 0::bigint, 'pending: no rows');
select pg_temp.assert_eq((select count(*) from public.my_attendance_rate('-infinity', 'infinity')), 0::bigint, 'pending: no rate');

select pg_temp.act_as_student_role();
select pg_temp.assert_eq((select count(*) from public.my_attendance()), 0::bigint, 'unlinked student account: no rows');

select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('ada');
select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_eq((select count(*) from public.my_attendance()), 0::bigint, 'inactive Student: no rows');
select pg_temp.assert_eq((select count(*) from public.my_attendance_rate('-infinity', 'infinity')), 0::bigint, 'inactive Student: no rate');

select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.my_attendance()', 'anon: cannot call my_attendance()', '42501');
select pg_temp.assert_raises($$ select * from public.my_attendance_rate('-infinity', 'infinity') $$,
  'anon: cannot call my_attendance_rate()', '42501');
