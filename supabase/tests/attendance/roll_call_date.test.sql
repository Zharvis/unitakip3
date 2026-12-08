-- Manual Roll call date editing (`started_at`) by Staff while open and after saving:
-- - INSERT still forces `started_at := now()` (instant creation is unchanged).
-- - Staff can update `started_at` on open and saved Roll calls to today or an earlier Europe/Berlin
--   calendar day, keeping `started_by` unchanged; saved updates log in Core History, open ones don't.
-- - Future Europe/Berlin calendar dates and null `started_at` are rejected (`22023`).
-- - Roll call takers cannot change `started_at` on open Roll calls (`42501`).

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

-- Staff backdates the open Roll call by 3 days -> succeeds, keeps started_by, writes 0 audit updates.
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

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where table_name = 'roll_calls' and row_id = pg_temp.fx('open_rc') and action = 'update'),
  0::bigint,
  'backdating an open Roll call writes no update History entry'
);

-- Save it, then another Staff member moves it back 2 more days -> succeeds and writes History.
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

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where table_name = 'roll_calls'
     and row_id = pg_temp.fx('open_rc')
     and action = 'update'
     and actor_id = :'editor'::uuid
     and (old_data ->> 'started_at')::timestamptz = :'init_rc_started_at'::timestamptz - interval '3 days'
     and (new_data ->> 'started_at')::timestamptz = :'init_rc_started_at'::timestamptz - interval '5 days'),
  1::bigint,
  'backdating a saved Roll call logs old and new started_at in History'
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

-- Roll call taker cannot change started_at even on an open Roll call.
select pg_temp.act_as_staff();
select pg_temp.remember('taker_open_rc', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada')]));

select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker_user \gset
update public.profiles set roll_call_taker = true where id = :'taker_user';

select pg_temp.act_as(:'taker_user');
select pg_temp.assert_raises(
  format($$ update public.roll_calls set started_at = now() - interval '1 day' where id = %s $$, pg_temp.fx('taker_open_rc')),
  'Roll call taker cannot change started_at on an open Roll call',
  '42501'
);
