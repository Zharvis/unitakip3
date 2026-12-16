-- uni_plan_last_changed(student): tracks when each Student's Uni plan last changed.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'PlanChanged'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'PlanChanged'));
select pg_temp.remember('never', pg_temp.create_student('Never', 'Changed'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset
select pg_temp.create_student_account(pg_temp.fx('ben')) as ben_user \gset

-- Null before any entries.
select pg_temp.act_as_staff();
select pg_temp.assert_eq(
  (select changed_at from public.uni_plan_last_changed(pg_temp.fx('never'))),
  null::timestamptz,
  'never: null before any Uni plan entries'
);

-- Updates on insert, update, delete of student_schedule_entries, and skips bookkeeping-only updates.
select pg_temp.act_as_owner();
select pg_temp.remember('ada_entry', pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '09:00', '10:00', 'Math'));

select pg_temp.act_as_staff();
select pg_temp.assert(
  (select changed_at is not null from public.uni_plan_last_changed(pg_temp.fx('ada'))),
  'insert: records Uni plan change'
);

-- Bookkeeping-only update leaves changed_at unchanged; real update advances it.
select pg_temp.act_as_owner();
update public.student_uni_plan_changes
  set changed_at = '2026-01-01 00:00+00'
  where student_id = pg_temp.fx('ada');

select pg_temp.act_as_staff();
update public.student_schedule_entries
  set updated_at = now() - interval '1 day'
  where id = pg_temp.fx('ada_entry');
select pg_temp.assert_eq(
  (select changed_at from public.uni_plan_last_changed(pg_temp.fx('ada'))),
  '2026-01-01 00:00+00'::timestamptz,
  'bookkeeping-only update leaves changed_at untouched'
);

update public.student_schedule_entries
  set title = 'Physics'
  where id = pg_temp.fx('ada_entry');
select pg_temp.assert(
  (select changed_at > '2026-01-01 00:00+00'::timestamptz from public.uni_plan_last_changed(pg_temp.fx('ada'))),
  'real update advances changed_at'
);

-- Delete updates changed_at.
select pg_temp.act_as_owner();
update public.student_uni_plan_changes
  set changed_at = '2026-01-01 00:00+00'
  where student_id = pg_temp.fx('ada');

select pg_temp.act_as_staff();
delete from public.student_schedule_entries where id = pg_temp.fx('ada_entry');
select pg_temp.assert(
  (select changed_at > '2026-01-01 00:00+00'::timestamptz from public.uni_plan_last_changed(pg_temp.fx('ada'))),
  'delete advances changed_at'
);

-- Confirming an empty submission over an empty plan records a change.
select pg_temp.act_as(:'ben_user');
select pg_temp.remember('ben_sub', public.submit_uni_plan('[]'::jsonb));
select pg_temp.act_as_staff();
select public.confirm_uni_plan_submission(pg_temp.fx('ben_sub'));
select pg_temp.assert(
  (select changed_at is not null from public.uni_plan_last_changed(pg_temp.fx('ben'))),
  'confirm: empty submission over empty plan records changed_at'
);

-- Deleting a Student who has student_schedule_entries cascades cleanly without error.
select pg_temp.act_as_owner();
select pg_temp.remember('doomed', pg_temp.create_student('Doomed', 'Student'));
select pg_temp.add_uni_entry(pg_temp.fx('doomed'), 2, '10:00', '11:00', 'Chemistry');
select pg_temp.act_as_facility_admin();
delete from public.students where id = pg_temp.fx('doomed');
select pg_temp.act_as_owner();
select pg_temp.assert(
  not exists (select 1 from public.student_uni_plan_changes where student_id = pg_temp.fx('doomed')),
  'deleting a Student cascades cleanly to student_uni_plan_changes'
);

-- Direct reads/writes on student_uni_plan_changes are denied for authenticated users.
select pg_temp.act_as_staff();
select pg_temp.assert_raises('select * from public.student_uni_plan_changes',
  'staff: direct select on student_uni_plan_changes is denied', '42501');
select pg_temp.assert_raises(
  format('insert into public.student_uni_plan_changes (student_id, changed_at) values (%s, now())', pg_temp.fx('never')),
  'staff: direct insert on student_uni_plan_changes is denied', '42501');
select pg_temp.assert_raises(
  format('update public.student_uni_plan_changes set changed_at = now() where student_id = %s', pg_temp.fx('ada')),
  'staff: direct update on student_uni_plan_changes is denied', '42501');
select pg_temp.assert_raises(
  format('delete from public.student_uni_plan_changes where student_id = %s', pg_temp.fx('ada')),
  'staff: direct delete on student_uni_plan_changes is denied', '42501');

-- Role scoping on uni_plan_last_changed().
select pg_temp.assert(
  (select count(*) >= 3 from public.uni_plan_last_changed()),
  'staff: reads all students'
);

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_rows(
  'select student_id from public.uni_plan_last_changed()',
  $$ select pg_temp.fx('ada') $$,
  'student: reads only own row when p_student is null'
);
select pg_temp.assert_raises(
  format('select * from public.uni_plan_last_changed(%s)', pg_temp.fx('ben')),
  'student: cannot read another student''s last_changed', '42501'
);

select pg_temp.act_as_pending();
select pg_temp.assert_raises(
  'select * from public.uni_plan_last_changed()',
  'pending: cannot read uni_plan_last_changed', '42501'
);
