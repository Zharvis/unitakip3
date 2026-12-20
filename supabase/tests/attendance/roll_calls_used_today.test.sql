-- Used today (#357): roll_calls_used_today() lists today's Roll calls under a title to anyone who
-- takes Roll calls in the Facility, and nothing to anyone else; one the caller can't read gives only
-- its title, starter and start. What staff and takers get is tested through the data layer
-- (modules/attendance/roll-calls.int.test.ts, roll-call-takers.int.test.ts).

select pg_temp.remember('fac_b', pg_temp.create_facility('Used today B'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Used'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Used today'));
select pg_temp.create_user('staff') as staff_a \gset
select pg_temp.create_user('staff', pg_temp.fx('fac_b')) as staff_b \gset
select pg_temp.create_student_account(pg_temp.create_student('Plain', 'Used')) as plain \gset
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';

select pg_temp.act_as(:'staff_a');
select pg_temp.remember('rc', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada')]));
select pg_temp.remember('located', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada')]));
select pg_temp.act_as_owner();
update public.roll_calls set scope_kind = 'location', scope_label = 'Hall' where id = pg_temp.fx('located');

select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.roll_calls_used_today()',
  'anon: may not call roll_calls_used_today', '42501');

select pg_temp.act_as(:'staff_a');
select pg_temp.assert_rows(
  format($$ select public_id is not null, status, can_open from public.roll_calls_used_today() where title_id = %s $$, pg_temp.fx('title')),
  $$ values (true, 'open'::text, true), (true, 'open', true) $$,
  'staff: every Roll call under the title, openable');

select pg_temp.act_as(:'taker');
select pg_temp.assert_rows(
  format($$ select public_id, status, can_open, started_by_name is not null, started_at is not null
            from public.roll_calls_used_today() where title_id = %s and not can_open $$, pg_temp.fx('title')),
  $$ values (null::text, null::text, false, true, true) $$,
  'taker: the one scoped to a Location gives only its starter and start');

select pg_temp.act_as(:'staff_b');
select pg_temp.assert_eq((select count(*) from public.roll_calls_used_today() where title_id = pg_temp.fx('title')), 0::bigint,
  'staff of another Facility get none of them');

select pg_temp.act_as(:'plain');
select pg_temp.assert_eq((select count(*) from public.roll_calls_used_today()), 0::bigint,
  'a plain Student account gets none');
