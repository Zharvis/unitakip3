-- Staff confirm or reject Uni plan submissions (see docs/CONTEXT.md, "Uni plan submission").
--
--   ada   Student account, outside paused, Uni plan Mon 08:00–12:00 "Lecture" and Fri 10:00–11:00
--   ben   Student account, Uni plan Tue 09:00–10:00

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Reviewed', p_outside_paused => true));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Reviewed'));
select pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '08:00', '12:00', 'Lecture');
select pg_temp.add_uni_entry(pg_temp.fx('ada'), 5, '10:00', '11:00');
select pg_temp.remember('ben_uni', pg_temp.add_uni_entry(pg_temp.fx('ben'), 2, '09:00', '10:00'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset
select pg_temp.create_student_account(pg_temp.fx('ben')) as ben_user \gset

select pg_temp.act_as(:'ada_user');
select pg_temp.remember('ada_sub', public.submit_uni_plan($$[
  {"weekday": 1, "start_time": "08:00", "end_time": "12:00", "title": "Lecture"},
  {"weekday": 3, "start_time": "14:00", "end_time": "16:30", "title": "Lab"},
  {"weekday": 3, "start_time": "14:00", "end_time": "16:30", "title": "Lab"}
]$$::jsonb));
select pg_temp.act_as(:'ben_user');
select pg_temp.remember('ben_sub', public.submit_uni_plan(
  '[{"weekday": 4, "start_time": "13:00", "end_time": "15:00"}]'::jsonb));

-- ─────────────────────────────────────────────────────────────
-- Confirming replaces the whole Uni plan with exactly the submitted entries.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as reviewer \gset
select public.confirm_uni_plan_submission(pg_temp.fx('ada_sub'));

select pg_temp.assert_rows(
  format('select weekday, start_time, end_time, title from public.student_schedule_entries where student_id = %s',
         pg_temp.fx('ada')),
  $$ values (1::smallint, '08:00'::time, '12:00'::time, 'Lecture'::text),
            (3::smallint, '14:00'::time, '16:30'::time, 'Lab'::text),
            (3::smallint, '14:00'::time, '16:30'::time, 'Lab'::text) $$,
  'confirm: the Uni plan equals the submitted entries');
select pg_temp.assert_rows(
  format('select status::text, reviewed_by, reviewed_at = now(), reason from public.uni_plan_submissions where id = %s',
         pg_temp.fx('ada_sub')),
  format($$ select 'confirmed'::text, %L::uuid, true, null::text $$, :'reviewer'),
  'confirm: the submission is confirmed, with reviewer and time');
select pg_temp.assert_eq(
  (select outside_paused from public.students where id = pg_temp.fx('ada')), true,
  'confirm: outside paused is unchanged');
select pg_temp.assert_rows(
  format('select id from public.student_schedule_entries where student_id = %s', pg_temp.fx('ben')),
  $$ select pg_temp.fx('ben_uni') $$,
  'confirm: other students'' plans are untouched');

-- The plan changes are audited with the reviewer as the actor: the old entries deleted, the new inserted.
select pg_temp.assert_rows(
  format($$ select action, actor_id from public.audit_log
            where table_name = 'student_schedule_entries'
              and coalesce(new_data, old_data) ->> 'student_id' = %L $$, pg_temp.fx('ada')),
  format($$ values ('insert'::text, null::uuid), ('insert', null),
                   ('delete', %1$L::uuid), ('delete', %1$L),
                   ('insert', %1$L), ('insert', %1$L), ('insert', %1$L) $$, :'reviewer'),
  'audit: the plan changes name the reviewer');
select pg_temp.assert_eq(
  (select created_by from public.student_schedule_entries where student_id = pg_temp.fx('ada') limit 1),
  :'reviewer'::uuid, 'confirm: the new entries are authored by the reviewer');

-- ─────────────────────────────────────────────────────────────
-- Only a pending submission can be confirmed: a second confirm (e.g. by another reviewer) raises
-- and changes nothing.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin();
select pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', pg_temp.fx('ada_sub')),
  'confirm: an already confirmed submission', 'P0002');
select pg_temp.assert_raises('select public.confirm_uni_plan_submission(-1)', 'confirm: an unknown id', 'P0002');
select pg_temp.assert_eq(
  (select reviewed_by from public.uni_plan_submissions where id = pg_temp.fx('ada_sub')), :'reviewer'::uuid,
  'confirm: the first reviewer stays on record');

-- A withdrawn submission can't be confirmed either.
select pg_temp.act_as(:'ada_user');
select pg_temp.remember('ada_withdrawn', public.submit_uni_plan('[]'::jsonb));
select public.withdraw_uni_plan_submission(pg_temp.fx('ada_withdrawn'));
select pg_temp.act_as_staff();
select pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', pg_temp.fx('ada_withdrawn')),
  'confirm: a withdrawn submission', 'P0002');
select pg_temp.assert_eq(
  (select count(*) from public.student_schedule_entries where student_id = pg_temp.fx('ada')), 3::bigint,
  'confirm: a refused confirm leaves the plan as it was');

-- ─────────────────────────────────────────────────────────────
-- Only staff decide: Student accounts (also their own submission), pending users and anon can't.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ben_user');
select pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', pg_temp.fx('ben_sub')),
  'callers: a student cannot confirm their own submission', '42501');
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', pg_temp.fx('ben_sub')),
  'callers: a student cannot confirm another''s submission', '42501');
select pg_temp.act_as_student_role();
select pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', pg_temp.fx('ben_sub')),
  'callers: an unlinked student cannot confirm', '42501');
select pg_temp.act_as_pending();
select pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', pg_temp.fx('ben_sub')),
  'callers: a pending user cannot confirm', '42501');
select pg_temp.act_as_anon();
select pg_temp.assert_raises(format('select public.confirm_uni_plan_submission(%s)', pg_temp.fx('ben_sub')),
  'callers: anon cannot confirm', '42501');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select status::text from public.uni_plan_submissions where id = pg_temp.fx('ben_sub')), 'pending',
  'callers: the submission is still pending');

-- ─────────────────────────────────────────────────────────────
-- Rejecting records the decision and the optional reason; the Uni plan is unchanged.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as rejecter \gset
select public.reject_uni_plan_submission(pg_temp.fx('ben_sub'), '  Lab times are wrong  ');
select pg_temp.assert_rows(
  format('select status::text, reviewed_by, reviewed_at = now(), reason from public.uni_plan_submissions where id = %s',
         pg_temp.fx('ben_sub')),
  format($$ select 'rejected'::text, %L::uuid, true, 'Lab times are wrong'::text $$, :'rejecter'),
  'reject: the submission is rejected, with reviewer, time and reason');
select pg_temp.assert_rows(
  format('select id from public.student_schedule_entries where student_id = %s', pg_temp.fx('ben')),
  $$ select pg_temp.fx('ben_uni') $$,
  'reject: the Uni plan is unchanged');

-- The student reads the outcome and the reason.
select pg_temp.act_as(:'ben_user');
select pg_temp.assert_rows(
  'select status::text, reason from public.uni_plan_submissions',
  $$ select 'rejected'::text, 'Lab times are wrong'::text $$,
  'reject: the student reads the reason');

-- The reason is optional; a blank one is stored as none.
select pg_temp.remember('ben_second', public.submit_uni_plan('[]'::jsonb));
select pg_temp.remember('ben_third', public.submit_uni_plan('[]'::jsonb));
-- ben_second was withdrawn by the resubmission; only ben_third is pending.
select pg_temp.act_as_admin();
select public.reject_uni_plan_submission(pg_temp.fx('ben_third'), '   ');
select pg_temp.assert_eq(
  (select reason from public.uni_plan_submissions where id = pg_temp.fx('ben_third')), null::text,
  'reject: a blank reason is stored as none');

-- Only a pending submission can be rejected.
select pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', pg_temp.fx('ben_third')),
  'reject: an already rejected submission', 'P0002');
select pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', pg_temp.fx('ada_sub')),
  'reject: a confirmed submission', 'P0002');
select pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', pg_temp.fx('ben_second')),
  'reject: a withdrawn submission', 'P0002');
select pg_temp.assert_eq(
  (select status::text from public.uni_plan_submissions where id = pg_temp.fx('ada_sub')), 'confirmed',
  'reject: a confirmed submission stays confirmed');

-- Only staff reject.
select pg_temp.act_as(:'ada_user');
select pg_temp.remember('ada_pending', public.submit_uni_plan('[]'::jsonb));
select pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', pg_temp.fx('ada_pending')),
  'callers: a student cannot reject their own submission', '42501');
select pg_temp.act_as_student_role();
select pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', pg_temp.fx('ada_pending')),
  'callers: an unlinked student cannot reject', '42501');
select pg_temp.act_as_pending();
select pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', pg_temp.fx('ada_pending')),
  'callers: a pending user cannot reject', '42501');
select pg_temp.act_as_anon();
select pg_temp.assert_raises(format('select public.reject_uni_plan_submission(%s, null)', pg_temp.fx('ada_pending')),
  'callers: anon cannot reject', '42501');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select status::text from public.uni_plan_submissions where id = pg_temp.fx('ada_pending')), 'pending',
  'callers: the submission is still pending');

-- Decisions are audited with the reviewer as the actor.
select pg_temp.assert_rows(
  format($$ select new_data ->> 'status', actor_id from public.audit_log
            where table_name = 'uni_plan_submissions' and action = 'update' and row_id = any(array[%s, %s]) $$,
         pg_temp.fx('ada_sub'), pg_temp.fx('ben_sub')),
  format($$ values ('confirmed'::text, %L::uuid), ('rejected', %L) $$, :'reviewer', :'rejecter'),
  'audit: confirm and reject name the reviewer');
