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
  'select student_id, status::text, submitted_by, withdrawn_at is null from public.uni_plan_submissions',
  format($$ select %s::bigint, 'pending'::text, %L::uuid, true $$, pg_temp.fx('ada'), :'ada_user'),
  'submit: the student reads their pending submission with null withdrawn_at'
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
  'select id, status::text, withdrawn_at is not null from public.uni_plan_submissions',
  $$ values (pg_temp.fx('ada_first'), 'withdrawn'::text, true), (pg_temp.fx('ada_second'), 'pending'::text, false) $$,
  'resubmit: the previous submission is withdrawn with withdrawn_at, the new one pending'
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
select pg_temp.act_as_owner();
select pg_temp.create_guest() as guest \gset
select pg_temp.act_as(:'guest');
select pg_temp.assert_raises(
  format('select public.withdraw_uni_plan_submission(%s)', pg_temp.fx('ada_second')),
  'isolation: a Guest cannot withdraw A''s submission', 'P0002');
select pg_temp.act_as(:'ben_user');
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
select pg_temp.assert_rows(
  'select status::text, withdrawn_at is not null from public.uni_plan_submissions where id = ' || pg_temp.fx('ada_second'),
  $$ values ('withdrawn'::text, true) $$,
  'withdraw: the pending submission is withdrawn with withdrawn_at'
);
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

select pg_temp.act_as_facility_admin();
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
-- withdrawn_at check constraint: only and always set when status is withdrawn.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status) values (%s, 'withdrawn') $$, pg_temp.fx('ada')),
  'check: withdrawn submission requires withdrawn_at', '23514');
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, withdrawn_at) values (%s, 'pending', now()) $$, pg_temp.fx('ada')),
  'check: pending submission forbids withdrawn_at', '23514');

-- ─────────────────────────────────────────────────────────────
-- public_id on uni_plan_submissions: RPC auto-generation, direct insert, constraints, immutability, and link rewriting.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.assert(
  (select count(*) = count(distinct public_id)
      and not exists (
        select 1 from public.uni_plan_submissions
        where public_id is null or public_id !~ '^[0-9a-hjkmnp-tv-z]{6}$'
      )
   from public.uni_plan_submissions),
  'any existing uni_plan_submissions have unique, valid public_ids'
);

select pg_temp.remember('sub_stu_1', pg_temp.create_student('Uni', 'SubOne'));
select pg_temp.remember('sub_stu_2', pg_temp.create_student('Uni', 'SubTwo'));
select pg_temp.create_student_account(pg_temp.fx('sub_stu_1')) as sub_account_1 \gset

select pg_temp.act_as(:'sub_account_1');
select pg_temp.remember('sub_rpc_1', public.submit_uni_plan(
  '[{"weekday": 1, "start_time": "09:00", "end_time": "10:00", "title": "Math"}]'::jsonb
));
select pg_temp.remember('sub_rpc_2', public.submit_uni_plan('[]'::jsonb));

select pg_temp.act_as_owner();
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_1')),
  'submit_uni_plan auto-populates a valid public_id'
);
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$'
      and public_id <> (select public_id from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_1'))
   from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_2')),
  'submit_uni_plan assigns distinct public_ids across submissions'
);

insert into public.uni_plan_submissions (student_id, status, reviewed_at, public_id)
values (pg_temp.fx('sub_stu_2'), 'confirmed', now(), 'v7x2m8')
  returning pg_temp.remember('sub_explicit', id);
insert into public.uni_plan_submissions (student_id, status)
values (pg_temp.fx('sub_stu_2'), 'pending')
  returning pg_temp.remember('sub_direct_auto', id);

select pg_temp.assert_eq(
  (select public_id from public.uni_plan_submissions where id = pg_temp.fx('sub_explicit')), 'v7x2m8',
  'uni_plan_submissions insert preserves valid explicit public_id'
);
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.uni_plan_submissions where id = pg_temp.fx('sub_direct_auto')),
  'uni_plan_submissions direct insert auto-populates a valid public_id'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, withdrawn_at, public_id) values (%s, 'withdrawn', now(), 'V7X2M8') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions uppercase public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, withdrawn_at, public_id) values (%s, 'withdrawn', now(), 'u12345') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions disallowed char in public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, withdrawn_at, public_id) values (%s, 'withdrawn', now(), 'abc12') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions short public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, withdrawn_at, public_id) values (%s, 'withdrawn', now(), 'v7x2m8') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions duplicate public_id fails UNIQUE constraint', '23505'
);

-- Confirming/updating other columns succeeds; updating uni_plan_submissions.public_id is rejected.
select pg_temp.act_as_staff();
select public.confirm_uni_plan_submission(pg_temp.fx('sub_rpc_2'));
select pg_temp.assert_eq(
  (select status::text from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_2')), 'confirmed',
  'confirming submission succeeds with immutability trigger'
);
select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  format($$ update public.uni_plan_submissions set public_id = 'm8n7p6' where id = %s $$, pg_temp.fx('sub_rpc_2')),
  'updating uni_plan_submissions.public_id is rejected', '23514'
);

-- Notification and scheduled_notification link rewriting for /submissions/<id>.
do $$
declare
  v_sub_id   bigint := pg_temp.fx('sub_rpc_1');
  v_sub_pub  text := (select public_id from public.uni_plan_submissions where id = v_sub_id);
  v_staff    uuid := pg_temp.create_user('staff');
  v_n1       bigint;
  v_n2       bigint;
  v_n3       bigint;
  v_n4       bigint;
  v_s1       bigint;
  v_s2       bigint;
begin
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions/' || v_sub_id) returning id into v_n1;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions/' || v_sub_id || '?from=inbox#top') returning id into v_n2;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions/999999999') returning id into v_n3;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions') returning id into v_n4;

  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('schedules', 'test', 'user', v_staff, '/submissions/' || v_sub_id, now()) returning id into v_s1;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('schedules', 'test', 'user', v_staff, '/submissions/999999999', now()) returning id into v_s2;

  perform public.rewrite_entity_notification_links('/submissions', 'public.uni_plan_submissions');

  perform pg_temp.assert_eq((select link from public.notifications where id = v_n1),
    '/submissions/' || v_sub_pub, 'rewrites exact /submissions/<id> notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n2),
    '/submissions/' || v_sub_pub || '?from=inbox#top', 'preserves query and hash on /submissions/<id>');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n3),
    '/submissions/999999999', 'leaves missing target /submissions/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n4),
    '/submissions', 'leaves /submissions untouched');

  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s1),
    '/submissions/' || v_sub_pub, 'rewrites scheduled_notifications /submissions/<id>');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s2),
    '/submissions/999999999', 'leaves scheduled_notifications missing target untouched');
end $$;
