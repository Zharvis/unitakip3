-- A Roll call taker reads the Roll calls they took for an hour after saving, then no longer
-- (docs/CONTEXT.md, "Roll call taker"; ADR 0008). The rest of what they read and may change is
-- tested through the data layer (modules/attendance/roll-call-takers.int.test.ts); only the hour
-- is tested here, since saved_at comes from the roll_call_lifecycle trigger and only the table's
-- owner can move it back.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Recent'));
select pg_temp.remember('evening', pg_temp.create_roll_call_title('Evening recent'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';

select pg_temp.act_as(:'taker');
select pg_temp.remember('rc', public.start_roll_call(pg_temp.fx('evening'), 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada')))));
select public.save_roll_call(pg_temp.fx('rc'));

-- Saved `p_minutes` ago, as the owner and past the trigger that stamps saved_at.
create function pg_temp.saved_minutes_ago(p_minutes int)
returns void
language plpgsql
as $$
begin
  perform pg_temp.act_as_owner();
  alter table public.roll_calls disable trigger roll_call_lifecycle;
  update public.roll_calls set saved_at = now() - make_interval(mins => p_minutes) where id = pg_temp.fx('rc');
  alter table public.roll_calls enable trigger roll_call_lifecycle;
end;
$$;

select pg_temp.saved_minutes_ago(59);
select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('rc')), 1::bigint,
  'taker: reads a Roll call they saved 59 minutes ago');
select pg_temp.assert_eq((select count(*) from public.roll_call_summaries where id = pg_temp.fx('rc')), 1::bigint,
  'taker: lists it');
select pg_temp.assert_eq((select count(*) from public.roll_call_roster(pg_temp.fx('rc'))), 1::bigint,
  'taker: reads its students');

select pg_temp.saved_minutes_ago(61);
select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('rc')), 0::bigint,
  'taker: no longer reads it 61 minutes after saving');
select pg_temp.assert_eq((select count(*) from public.roll_call_summaries where id = pg_temp.fx('rc')), 0::bigint,
  'taker: no longer lists it');
select pg_temp.assert_eq((select count(*) from public.roll_call_students where roll_call_id = pg_temp.fx('rc')), 0::bigint,
  'taker: no longer reads its rows');
select pg_temp.assert_eq((select count(*) from public.roll_call_roster(pg_temp.fx('rc'))), 0::bigint,
  'taker: no longer reads its students');

select pg_temp.act_as_staff();
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('rc')), 1::bigint,
  'staff: still read it');

-- Who started a Roll call (#322): a taker sees the starter's name on the Roll calls they read,
-- staff's included, and gets no name for one they don't read, nor does a plain Student account.
select pg_temp.act_as_staff();
select pg_temp.remember('by_staff', public.start_roll_call(pg_temp.fx('evening'), 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada')))));
select pg_temp.remember('saved_by_staff', public.start_roll_call(pg_temp.fx('evening'), 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada')))));
select public.save_roll_call(pg_temp.fx('saved_by_staff'));

select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select started_by_name from public.roll_call_summaries where id = pg_temp.fx('by_staff')), 'Test staff',
  'taker: sees who started an open Roll call staff started');
select pg_temp.assert_eq(public.roll_call_starter_name(pg_temp.fx('saved_by_staff')), null::text,
  'taker: no name for a Roll call they don''t read');

select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.create_student('Plain', 'Starter')) as plain \gset
select pg_temp.act_as(:'plain');
select pg_temp.assert_eq(public.roll_call_starter_name(pg_temp.fx('by_staff')), null::text,
  'plain Student account: no name');
