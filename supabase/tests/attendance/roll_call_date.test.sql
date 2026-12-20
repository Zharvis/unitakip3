-- Manual Roll call date editing (`started_at`) by Staff while open and after saving:
-- - INSERT still forces `started_at := now()` (instant creation is unchanged).
-- - Staff can update `started_at` on open and saved Roll calls to today or an earlier Europe/Berlin
--   calendar day, keeping `started_by` unchanged.
-- - Future Europe/Berlin calendar dates and null `started_at` are rejected (`22023`).
-- - Roll call takers move today's Roll calls (to an earlier day too, after which they can't move
--   it again) through set_roll_call_date(), and never into the future either.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'DateTest'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Evening roll call'));

-- Start open Roll call trying to backdate on INSERT -> trigger forces now().
select pg_temp.act_as_staff() as starter \gset
insert into public.roll_calls (title_id, scope_kind, started_at)
values (pg_temp.fx('title'), 'selection', now() - interval '5 days')
returning id, started_at \gset init_rc_

select pg_temp.remember('open_rc', :'init_rc_id'::bigint);
select pg_temp.assert_eq(
  (:'init_rc_started_at'::timestamptz = now()),
  true,
  'INSERT forces started_at to now() regardless of client input'
);

insert into public.roll_call_students (roll_call_id, student_id)
values (pg_temp.fx('open_rc'), pg_temp.fx('ada'));

-- Staff backdates the open Roll call by 3 days -> succeeds, keeps started_by.
update public.roll_calls
set started_at = :'init_rc_started_at'::timestamptz - interval '3 days'
where id = pg_temp.fx('open_rc');

select pg_temp.assert_eq(
  (select started_at = :'init_rc_started_at'::timestamptz - interval '3 days'
     and started_by = :'starter'::uuid
   from public.roll_calls where id = pg_temp.fx('open_rc')),
  true,
  'Staff can backdate an open Roll call while started_by stays unchanged'
);

-- Save it, then another Staff member moves it back 2 more days -> succeeds.
select pg_temp.act_as(:'starter');
update public.roll_calls set status = 'saved' where id = pg_temp.fx('open_rc');

select pg_temp.act_as_staff() as editor \gset
update public.roll_calls
set started_at = :'init_rc_started_at'::timestamptz - interval '5 days'
where id = pg_temp.fx('open_rc');

select pg_temp.assert_eq(
  (select started_at = :'init_rc_started_at'::timestamptz - interval '5 days'
     and started_by = :'starter'::uuid
   from public.roll_calls where id = pg_temp.fx('open_rc')),
  true,
  'Staff can backdate a saved Roll call'
);

-- Rejections: future date in Europe/Berlin and null started_at.
select pg_temp.act_as(:'editor');
select pg_temp.assert_raises(
  format($$ update public.roll_calls set started_at = (((now() at time zone 'Europe/Berlin')::date + 1 + time '00:01') at time zone 'Europe/Berlin') where id = %s $$,
    pg_temp.fx('open_rc')),
  'future facility-local calendar day is rejected',
  '22023'
);

select pg_temp.assert_raises(
  format($$ update public.roll_calls set started_at = null where id = %s $$, pg_temp.fx('open_rc')),
  'null started_at is rejected',
  '22023'
);

-- A Roll call taker moves today's Roll call, never into the future; moved to yesterday, it is gone.
select pg_temp.act_as_staff();
select pg_temp.remember('taker_open_rc', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada')]));

select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker_user \gset
update public.profiles set roll_call_taker = true where id = :'taker_user';

select pg_temp.act_as(:'taker_user');
select pg_temp.assert_raises(
  format($$ select public.set_roll_call_date(%s, (((now() at time zone 'Europe/Berlin')::date + 1 + time '00:01') at time zone 'Europe/Berlin')) $$,
    pg_temp.fx('taker_open_rc')),
  'Roll call taker cannot move a Roll call into the future',
  '22023'
);
select pg_temp.assert_eq(public.set_roll_call_date(pg_temp.fx('taker_open_rc'), now() - interval '1 day'), true,
  'Roll call taker moves today''s Roll call to yesterday');
select pg_temp.assert_eq(public.set_roll_call_date(pg_temp.fx('taker_open_rc'), now()), false,
  'Roll call taker cannot move it back once it is yesterday''s');
select pg_temp.act_as_staff();
select pg_temp.assert_eq(
  ((select started_at from public.roll_calls where id = pg_temp.fx('taker_open_rc')) at time zone 'Europe/Berlin')::date,
  (now() at time zone 'Europe/Berlin')::date - 1,
  'staff: the Roll call is dated yesterday');
