-- A Roll call taker reads and changes every Roll call dated today (facility-local), open or saved,
-- whoever took it, and none of an earlier day (docs/CONTEXT.md, "Roll call taker"; ADR 0008,
-- amended 2026-12-20). The rest of what they read and may change is tested through the data layer
-- (modules/attendance/roll-call-takers.int.test.ts); here the day, since started_at and saved_at
-- come from the roll_call_lifecycle trigger and only the table's owner can move them back.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Today'));
select pg_temp.remember('evening', pg_temp.create_roll_call_title('Evening today'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';

select pg_temp.act_as_staff();
select pg_temp.remember('rc', public.start_roll_call(pg_temp.fx('evening'), 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada')))));
select public.save_roll_call(pg_temp.fx('rc'));

-- Moves the Roll call's start and save back, as the owner and past the trigger that stamps them.
create function pg_temp.moved_back(p_interval interval)
returns void
language plpgsql
as $$
begin
  perform pg_temp.act_as_owner();
  alter table public.roll_calls disable trigger roll_call_lifecycle;
  update public.roll_calls set started_at = now() - p_interval, saved_at = now() - p_interval where id = pg_temp.fx('rc');
  alter table public.roll_calls enable trigger roll_call_lifecycle;
end;
$$;

select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('rc')), 1::bigint,
  'taker: reads a Roll call staff saved today');
select pg_temp.assert_eq((select count(*) from public.roll_call_summaries where id = pg_temp.fx('rc')), 1::bigint,
  'taker: lists it');
select pg_temp.assert_eq((select count(*) from public.roll_call_roster(pg_temp.fx('rc'))), 1::bigint,
  'taker: reads its students');
select pg_temp.assert_eq(public.roll_call_starter_name(pg_temp.fx('rc')), 'Test staff',
  'taker: sees who started it');
update public.roll_call_students set mark_id = pg_temp.mark('present') where roll_call_id = pg_temp.fx('rc');
select pg_temp.assert_eq((select mark_id from public.roll_call_students where roll_call_id = pg_temp.fx('rc')), pg_temp.mark('present'),
  'taker: changes its rows');

select pg_temp.moved_back(interval '1 day');
select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('rc')), 0::bigint,
  'taker: doesn''t read it once dated yesterday');
select pg_temp.assert_eq((select count(*) from public.roll_call_summaries where id = pg_temp.fx('rc')), 0::bigint,
  'taker: no longer lists it');
select pg_temp.assert_eq((select count(*) from public.roll_call_students where roll_call_id = pg_temp.fx('rc')), 0::bigint,
  'taker: no longer reads its rows');
select pg_temp.assert_eq((select count(*) from public.roll_call_roster(pg_temp.fx('rc'))), 0::bigint,
  'taker: no longer reads its students');
select pg_temp.assert_eq(public.roll_call_starter_name(pg_temp.fx('rc')), null::text,
  'taker: no name for a Roll call they don''t read');
select pg_temp.assert_eq(public.set_roll_call_date(pg_temp.fx('rc'), now()), false,
  'taker: can''t move it back to today');

select pg_temp.act_as_staff();
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('rc')), 1::bigint,
  'staff: still read it');

-- A plain Student account reads no Roll call of today, nor who started one.
select pg_temp.act_as_staff();
select pg_temp.remember('by_staff', public.start_roll_call(pg_temp.fx('evening'), 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada')))));
select public.save_roll_call(pg_temp.fx('by_staff'));

select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.create_student('Plain', 'Starter')) as plain \gset
select pg_temp.act_as(:'plain');
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('by_staff')), 0::bigint,
  'plain Student account: reads no Roll call');
select pg_temp.assert_eq(public.roll_call_starter_name(pg_temp.fx('by_staff')), null::text,
  'plain Student account: no name');
select pg_temp.assert_eq(public.set_roll_call_date(pg_temp.fx('by_staff'), now() - interval '1 day'), false,
  'plain Student account: can''t move one');

-- Nobody but a signed-in User may call the date move.
select pg_temp.assert_eq(has_function_privilege('anon', 'public.set_roll_call_date(bigint, timestamptz)', 'execute'), false,
  'anon: no EXECUTE on set_roll_call_date');
