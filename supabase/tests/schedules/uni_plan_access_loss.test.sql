-- A pending Uni plan submission never outlives the student's access (see docs/CONTEXT.md,
-- "Student account"): it is withdrawn when the Student becomes inactive, the account link is
-- cleared, or the User's role changes away from `student`. Deleting the Student removes its
-- submissions.
--
-- Each case gets a fresh Student account with a pending submission, plus a bystander whose
-- pending submission must stay pending.

-- A Student account with one pending submission (one entry). Remembers '<name>' (the Student) and
-- '<name>_sub' (the submission); returns the user's id. Leaves you acting as the owner.
create function pg_temp.student_with_pending(p_name text)
returns uuid
language plpgsql
as $$
declare
  v_user uuid;
begin
  perform pg_temp.act_as_owner();
  perform pg_temp.remember(p_name, pg_temp.create_student(p_name, 'Access'));
  v_user := pg_temp.create_student_account(pg_temp.fx(p_name));
  perform pg_temp.act_as(v_user);
  perform pg_temp.remember(p_name || '_sub', public.submit_uni_plan(
    '[{"weekday": 1, "start_time": "09:00", "end_time": "11:00", "title": "Algebra"}]'));
  perform pg_temp.act_as_owner();
  return v_user;
end;
$$;

create function pg_temp.status_of(p_name text)
returns text
language sql
as $$ select status::text from public.uni_plan_submissions where id = pg_temp.fx(p_name || '_sub') $$;

create function pg_temp.withdrawn_at_of(p_name text)
returns timestamptz
language sql
as $$ select withdrawn_at from public.uni_plan_submissions where id = pg_temp.fx(p_name || '_sub') $$;

select pg_temp.student_with_pending('bystander') as bystander_user \gset

-- ─────────────────────────────────────────────────────────────
-- Making the Student inactive withdraws its pending submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_pending('inactive') as inactive_user \gset
select pg_temp.act_as_staff() as staff_user \gset
update public.students set is_active = false where id = pg_temp.fx('inactive');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.status_of('inactive'), 'withdrawn',
  'inactive: the pending submission is withdrawn');
select pg_temp.assert(pg_temp.withdrawn_at_of('inactive') is not null,
  'inactive: withdrawn_at is stamped');
select pg_temp.assert_eq(pg_temp.status_of('bystander'), 'pending',
  'inactive: other Students'' submissions stay pending');
select pg_temp.assert(pg_temp.withdrawn_at_of('bystander') is null,
  'bystander: withdrawn_at stays null while pending');

-- ─────────────────────────────────────────────────────────────
-- Clearing the account link withdraws the pending submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_pending('unlinked') as unlinked_user \gset
select pg_temp.act_as_facility_admin();
update public.profiles set student_id = null where id = :'unlinked_user';
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.status_of('unlinked'), 'withdrawn',
  'unlink: the pending submission is withdrawn');
select pg_temp.assert(pg_temp.withdrawn_at_of('unlinked') is not null,
  'unlink: withdrawn_at is stamped');

-- ─────────────────────────────────────────────────────────────
-- Moving the account to another Student withdraws the old Student's pending submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_pending('moved') as moved_user \gset
select pg_temp.remember('moved_to', pg_temp.create_student('Moved', 'Target'));
select pg_temp.act_as_facility_admin();
update public.profiles set student_id = pg_temp.fx('moved_to') where id = :'moved_user';
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.status_of('moved'), 'withdrawn',
  'relink: the old Student''s pending submission is withdrawn');
select pg_temp.assert(pg_temp.withdrawn_at_of('moved') is not null,
  'relink: withdrawn_at is stamped');

-- ─────────────────────────────────────────────────────────────
-- Changing the role away from `student` clears the link and withdraws the pending submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_pending('promoted') as promoted_user \gset
select pg_temp.act_as_facility_admin();
update public.profiles set role = 'staff' where id = :'promoted_user';
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.status_of('promoted'), 'withdrawn',
  'role change: the pending submission is withdrawn');
select pg_temp.assert(pg_temp.withdrawn_at_of('promoted') is not null,
  'role change: withdrawn_at is stamped');
select pg_temp.assert_eq((select student_id from public.profiles where id = :'promoted_user'), null::bigint,
  'role change: the link is cleared');

-- Changing something else on a linked profile leaves the submission pending.
update public.profiles set full_name = 'Renamed' where id = :'bystander_user';
select pg_temp.assert_eq(pg_temp.status_of('bystander'), 'pending',
  'other profile changes: the submission stays pending');

-- ─────────────────────────────────────────────────────────────
-- Deleting the User clears the link and withdraws the pending submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_pending('user_gone') as user_gone_user \gset
delete from auth.users where id = :'user_gone_user';
select pg_temp.assert_eq(pg_temp.status_of('user_gone'), 'withdrawn',
  'user deleted: the pending submission is withdrawn');
select pg_temp.assert(pg_temp.withdrawn_at_of('user_gone') is not null,
  'user deleted: withdrawn_at is stamped');

-- ─────────────────────────────────────────────────────────────
-- Deleting the Student removes its submissions and their entries.
-- ─────────────────────────────────────────────────────────────
select pg_temp.student_with_pending('student_gone') as student_gone_user \gset
select pg_temp.act_as(:'student_gone_user');
select public.withdraw_uni_plan_submission(pg_temp.fx('student_gone_sub'));
select pg_temp.remember('student_gone_sub2', public.submit_uni_plan(
  '[{"weekday": 2, "start_time": "10:00", "end_time": "12:00"}]'));
select pg_temp.act_as_facility_admin();
delete from public.students where id = pg_temp.fx('student_gone');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.uni_plan_submissions where id = any(pg_temp.fx_ids('student_gone_sub', 'student_gone_sub2'))),
  0::bigint, 'student deleted: its submissions are removed, also decided ones');
select pg_temp.assert_eq(
  (select count(*) from public.uni_plan_submission_entries where submission_id = any(pg_temp.fx_ids('student_gone_sub', 'student_gone_sub2'))),
  0::bigint, 'student deleted: the submitted entries are removed');
select pg_temp.assert_eq(pg_temp.status_of('bystander'), 'pending',
  'student deleted: other Students'' submissions stay pending');

-- ─────────────────────────────────────────────────────────────
-- The staff queue and badge list what staff read with status `pending`: of all the above, only
-- the bystander's submission is left.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_rows(
  format($$ select id from public.uni_plan_submissions where status = 'pending'
            and student_id = any(array[%s]) $$,
         array_to_string(pg_temp.fx_ids('bystander', 'inactive', 'unlinked', 'moved', 'promoted', 'user_gone'), ',')),
  $$ select pg_temp.fx('bystander_sub') $$,
  'queue: only the bystander''s submission is pending');

-- ─────────────────────────────────────────────────────────────
-- The withdrawal helper is internal: no user can call it to withdraw someone's submission.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_raises(
  format('select public.withdraw_pending_uni_plan_submission(%s)', pg_temp.fx('bystander')),
  'internal: staff cannot call the withdrawal helper', '42501');
select pg_temp.act_as(:'bystander_user');
select pg_temp.assert_raises(
  format('select public.withdraw_pending_uni_plan_submission(%s)', pg_temp.fx('bystander')),
  'internal: students cannot call the withdrawal helper', '42501');
