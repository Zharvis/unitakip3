-- Uni plan submissions: a Student account proposes a replacement for its whole Uni plan
-- (see docs/CONTEXT.md, "Uni plan submission" and "Permissions").
--
--   ada   Student account, Uni plan Mon 08:00–12:00 "Lecture"
--   ben   Student account

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Submitter'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Other'));
select pg_temp.remember('ada_uni', pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '08:00', '12:00', 'Lecture'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset
select pg_temp.create_student_account(pg_temp.fx('ben')) as ben_user \gset

-- ─────────────────────────────────────────────────────────────
-- Submitting creates a pending submission with the given entries.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ada_user');
select pg_temp.remember('ada_first', public.submit_uni_plan($$[
  {"weekday": 1, "start_time": "09:00", "end_time": "11:00", "title": "Algebra"},
  {"weekday": 3, "start_time": "14:00", "end_time": "16:30", "title": "  "}
]$$::jsonb));

select pg_temp.assert_rows(
  'select student_id, status::text, submitted_by from public.uni_plan_submissions',
  format($$ select %s::bigint, 'pending'::text, %L::uuid $$, pg_temp.fx('ada'), :'ada_user'),
  'submit: the student reads their pending submission'
);
select pg_temp.assert_rows(
  'select weekday, start_time, end_time, title from public.uni_plan_submission_entries',
  $$ values (1::smallint, '09:00'::time, '11:00'::time, 'Algebra'::text),
            (3::smallint, '14:00'::time, '16:30'::time, null::text) $$,
  'submit: the entries are stored, blank titles as null'
);
select pg_temp.assert_rows('select id from public.student_schedule_entries', $$ select pg_temp.fx('ada_uni') $$,
  'submit: the Uni plan itself is unchanged');

-- ─────────────────────────────────────────────────────────────
-- Resubmitting replaces the pending submission: the old one is withdrawn, exactly one is pending.
-- An empty plan is allowed.
-- ─────────────────────────────────────────────────────────────
select pg_temp.remember('ada_second', public.submit_uni_plan('[]'::jsonb));
select pg_temp.assert_rows(
  'select id, status::text from public.uni_plan_submissions',
  $$ values (pg_temp.fx('ada_first'), 'withdrawn'::text), (pg_temp.fx('ada_second'), 'pending'::text) $$,
  'resubmit: the previous submission is withdrawn, the new one pending'
);
select pg_temp.assert_eq(
  (select count(*) from public.uni_plan_submission_entries where submission_id = pg_temp.fx('ada_second')),
  0::bigint, 'resubmit: an empty plan can be submitted');
select pg_temp.assert_eq(
  (select count(*) from public.uni_plan_submission_entries where submission_id = pg_temp.fx('ada_first')),
  2::bigint, 'resubmit: the withdrawn submission keeps its entries');

-- Even as the owner, a second pending submission for one Student is refused.
select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  format('insert into public.uni_plan_submissions (student_id) values (%s)', pg_temp.fx('ada')),
  'one pending submission per Student', '23505');

-- ─────────────────────────────────────────────────────────────
-- Invalid entries are rejected, and leave the pending submission as it was.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises(
  $$ select public.submit_uni_plan('[{"weekday": 1, "start_time": "12:00", "end_time": "10:00"}]') $$,
  'invalid: end before start', '23514');
select pg_temp.assert_raises(
  $$ select public.submit_uni_plan('[{"weekday": 1, "start_time": "10:00", "end_time": "10:00"}]') $$,
  'invalid: empty time range', '23514');
select pg_temp.assert_raises(
  $$ select public.submit_uni_plan('[{"weekday": 8, "start_time": "10:00", "end_time": "11:00"}]') $$,
  'invalid: weekday out of range', '23514');
select pg_temp.assert_raises(
  $$ select public.submit_uni_plan('[{"weekday": 1, "end_time": "11:00"}]') $$,
  'invalid: missing start time', '23502');
select pg_temp.assert_raises(
  $$ select public.submit_uni_plan('[{"weekday": 1, "start_time": "25:00", "end_time": "26:00"}]') $$,
  'invalid: not a time', '22008');
select pg_temp.assert_raises($$ select public.submit_uni_plan('{}') $$, 'invalid: not an array', '22023');
select pg_temp.assert_rows(
  'select id from public.uni_plan_submissions where status = ''pending''',
  $$ select pg_temp.fx('ada_second') $$,
  'invalid: the pending submission is unchanged');

-- ─────────────────────────────────────────────────────────────
-- Students are kept apart: Ben can't read, submit for, or withdraw Ada's submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ben_user');
select pg_temp.assert_eq((select count(*) from public.uni_plan_submissions), 0::bigint,
  'isolation: B reads none of A''s submissions');
select pg_temp.assert_eq((select count(*) from public.uni_plan_submission_entries), 0::bigint,
  'isolation: B reads none of A''s entries');
select pg_temp.assert_raises(
  format('select public.withdraw_uni_plan_submission(%s)', pg_temp.fx('ada_second')),
  'isolation: B cannot withdraw A''s submission', 'P0002');
-- There is no way to name another Student: B's submission is always B's.
select pg_temp.remember('ben_first', public.submit_uni_plan(
  '[{"weekday": 2, "start_time": "10:00", "end_time": "12:00", "student_id": 1}]'));
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  'select student_id, status::text from public.uni_plan_submissions where student_id = any(pg_temp.fx_ids(''ada'', ''ben''))',
  $$ values (pg_temp.fx('ada'), 'withdrawn'::text), (pg_temp.fx('ada'), 'pending'::text),
            (pg_temp.fx('ben'), 'pending'::text) $$,
  'isolation: B''s submission is B''s, A''s stays pending');

-- ─────────────────────────────────────────────────────────────
-- Withdrawing: only the student's own pending submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises(
  format('select public.withdraw_uni_plan_submission(%s)', pg_temp.fx('ada_first')),
  'withdraw: an already withdrawn submission', 'P0002');
select public.withdraw_uni_plan_submission(pg_temp.fx('ada_second'));
select pg_temp.assert_eq(
  (select status::text from public.uni_plan_submissions where id = pg_temp.fx('ada_second')),
  'withdrawn', 'withdraw: the pending submission is withdrawn');
select pg_temp.assert_eq((select count(*) from public.uni_plan_submissions where status = 'pending'), 0::bigint,
  'withdraw: nothing pending afterwards');
select pg_temp.assert_rows('select id from public.student_schedule_entries', $$ select pg_temp.fx('ada_uni') $$,
  'withdraw: the Uni plan is unchanged');

-- ─────────────────────────────────────────────────────────────
-- Direct writes are refused, also for the student's own rows.
-- ─────────────────────────────────────────────────────────────
select pg_temp.assert_raises(
  format('insert into public.uni_plan_submissions (student_id) values (%s)', pg_temp.fx('ada')),
  'direct: students cannot insert submissions', '42501');
select pg_temp.assert_raises(
  format('insert into public.uni_plan_submission_entries (submission_id, weekday, start_time, end_time)
          values (%s, 1, ''08:00'', ''09:00'')', pg_temp.fx('ben_first')),
  'direct: students cannot insert entries', '42501');
select pg_temp.assert_raises(
  format('update public.uni_plan_submissions set status = ''confirmed'' where id = %s', pg_temp.fx('ada_second')),
  'direct: students cannot update submissions', '42501');
select pg_temp.assert_raises('delete from public.uni_plan_submissions', 'direct: students cannot delete submissions', '42501');

select pg_temp.act_as_staff();
select pg_temp.assert_raises(
  format('update public.uni_plan_submissions set status = ''confirmed'' where id = %s', pg_temp.fx('ben_first')),
  'direct: staff cannot update submissions', '42501');
select pg_temp.assert_raises(
  format('insert into public.uni_plan_submissions (student_id) values (%s)', pg_temp.fx('ada')),
  'direct: staff cannot insert submissions', '42501');
select pg_temp.assert_raises('delete from public.uni_plan_submission_entries', 'direct: staff cannot delete entries', '42501');

-- ─────────────────────────────────────────────────────────────
-- Staff read every submission, but can't submit or withdraw. Nor can users without a Student account.
-- ─────────────────────────────────────────────────────────────
select pg_temp.assert_eq(
  (select count(*) from public.uni_plan_submissions where student_id = any(pg_temp.fx_ids('ada', 'ben'))),
  3::bigint, 'staff: read all submissions');
select pg_temp.assert_eq(
  (select count(*) from public.uni_plan_submission_entries where submission_id = any(pg_temp.fx_ids('ada_first', 'ben_first'))),
  3::bigint, 'staff: read all entries');
select pg_temp.assert_raises($$ select public.submit_uni_plan('[]') $$, 'staff cannot submit', '42501');
select pg_temp.assert_raises(
  format('select public.withdraw_uni_plan_submission(%s)', pg_temp.fx('ben_first')),
  'staff cannot withdraw', 'P0002');

select pg_temp.act_as_admin();
select pg_temp.assert_raises($$ select public.submit_uni_plan('[]') $$, 'admin cannot submit', '42501');
select pg_temp.act_as_student_role();
select pg_temp.assert_raises($$ select public.submit_uni_plan('[]') $$, 'unlinked student cannot submit', '42501');
select pg_temp.assert_eq((select count(*) from public.uni_plan_submissions), 0::bigint,
  'unlinked student reads no submissions');
select pg_temp.act_as_pending();
select pg_temp.assert_raises($$ select public.submit_uni_plan('[]') $$, 'pending user cannot submit', '42501');
select pg_temp.act_as_anon();
select pg_temp.assert_raises($$ select public.submit_uni_plan('[]') $$, 'anon cannot submit', '42501');

-- An inactive Student's account can't submit.
select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('ada');
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises($$ select public.submit_uni_plan('[]') $$, 'inactive Student cannot submit', '42501');
select pg_temp.act_as_owner();
update public.students set is_active = true where id = pg_temp.fx('ada');

-- ─────────────────────────────────────────────────────────────
-- Changes are audited, with the student as the actor.
-- ─────────────────────────────────────────────────────────────
select pg_temp.assert_rows(
  format($$ select action, new_data ->> 'status', actor_id from public.audit_log
            where table_name = 'uni_plan_submissions' and row_id = %s $$, pg_temp.fx('ada_first')),
  format($$ values ('insert'::text, 'pending'::text, %1$L::uuid), ('update', 'withdrawn', %1$L::uuid) $$, :'ada_user'),
  'audit: the submission''s insert and withdrawal are logged');
select pg_temp.assert_eq(
  (select count(*) from public.audit_log a
   join public.uni_plan_submission_entries e on e.id = a.row_id
   where a.table_name = 'uni_plan_submission_entries' and a.action = 'insert'
     and e.submission_id = pg_temp.fx('ada_first')),
  2::bigint, 'audit: the submitted entries are logged');
