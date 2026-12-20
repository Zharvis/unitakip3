-- Working on (#354): roll_call_working_on is reached only through record_roll_call_working_on()
-- and roll_calls_working_on(), Facility-scoped, and only by someone who may read the Roll call.
-- What a poll answers is tested through the data layer (modules/attendance/poll-server.int.test.ts).

select pg_temp.remember('fac_b', pg_temp.create_facility('Working on B'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Working'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Working on'));
select pg_temp.create_user('staff') as staff_a \gset
select pg_temp.create_user('staff') as staff_a2 \gset
select pg_temp.create_user('staff', pg_temp.fx('fac_b')) as staff_b \gset
select pg_temp.create_student_account(pg_temp.create_student('Plain', 'Working')) as plain \gset
select pg_temp.create_user('system_admin') as sysadmin \gset

select pg_temp.act_as(:'staff_a');
select pg_temp.remember('rc', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada')]));

-- The table itself is closed to clients.
select pg_temp.assert_raises(
  'select * from public.roll_call_working_on',
  'staff: no direct read of roll_call_working_on', '42501');
select pg_temp.assert_raises(
  format('insert into public.roll_call_working_on (facility_id, roll_call_id, user_id) values (%s, %s, %L)',
    pg_temp.default_facility_id(), pg_temp.fx('rc'), :'staff_a'),
  'staff: no direct write to roll_call_working_on', '42501');

select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  format('select public.record_roll_call_working_on(%s)', pg_temp.fx('rc')),
  'anon: may not record Working on', '42501');
select pg_temp.assert_raises(
  format('select * from public.roll_calls_working_on(array[%s]::bigint[])', pg_temp.fx('rc')),
  'anon: may not read Working on', '42501');

-- Staff in the Roll call's Facility are recorded, and named to the others, never to themselves.
select pg_temp.act_as(:'staff_a');
select public.record_roll_call_working_on(pg_temp.fx('rc'));
select public.record_roll_call_working_on(pg_temp.fx('rc'));
select pg_temp.assert_eq((select count(*) from public.roll_calls_working_on(array[pg_temp.fx('rc')])), 0::bigint,
  'staff: never named to themselves');
select pg_temp.act_as(:'staff_a2');
select pg_temp.assert_rows(
  format('select user_id::text, full_name from public.roll_calls_working_on(array[%s]::bigint[])', pg_temp.fx('rc')),
  format('select %L, %L', :'staff_a', 'Test staff'),
  'other staff: name who is Working on it');

-- Nobody who can't read the Roll call is recorded or learns who is Working on it.
select pg_temp.act_as(:'staff_b');
select public.record_roll_call_working_on(pg_temp.fx('rc'));
select pg_temp.assert_eq((select count(*) from public.roll_calls_working_on(array[pg_temp.fx('rc')])), 0::bigint,
  'other Facility''s staff: learn nothing');
select pg_temp.act_as(:'plain');
select public.record_roll_call_working_on(pg_temp.fx('rc'));
select pg_temp.assert_eq((select count(*) from public.roll_calls_working_on(array[pg_temp.fx('rc')])), 0::bigint,
  'plain Student account: learns nothing');
select pg_temp.act_as(:'sysadmin');
select public.record_roll_call_working_on(pg_temp.fx('rc'));
select pg_temp.assert_eq((select count(*) from public.roll_calls_working_on(array[pg_temp.fx('rc')])), 0::bigint,
  'system_admin: learns nothing');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select user_id::text from public.roll_call_working_on where roll_call_id = %s', pg_temp.fx('rc')),
  format('select %L', :'staff_a'),
  'only staff in the Roll call''s Facility were recorded, once');

-- Rows stay in the Roll call's Facility.
select pg_temp.assert_raises(
  format('update public.roll_call_working_on set facility_id = %s where roll_call_id = %s',
    pg_temp.fx('fac_b'), pg_temp.fx('rc')),
  'roll_call_working_on.facility_id is immutable', '23514');
select pg_temp.assert_raises(
  format('insert into public.roll_call_working_on (facility_id, roll_call_id, user_id) values (%s, %s, %L)',
    pg_temp.fx('fac_b'), pg_temp.fx('rc'), :'staff_b'),
  'roll_call_working_on: Roll call from another Facility fails', '23503');

-- Seen more than 30 seconds ago no longer counts; ten minutes ago is cleared by the next record.
update public.roll_call_working_on set last_seen_at = now() - interval '31 seconds'
  where roll_call_id = pg_temp.fx('rc') and user_id = :'staff_a';
select pg_temp.act_as(:'staff_a2');
select pg_temp.assert_eq((select count(*) from public.roll_calls_working_on(array[pg_temp.fx('rc')])), 0::bigint,
  'other staff: someone seen 31 seconds ago is no longer Working on it');

select pg_temp.act_as_owner();
update public.roll_call_working_on set last_seen_at = now() - interval '11 minutes'
  where roll_call_id = pg_temp.fx('rc') and user_id = :'staff_a';
select pg_temp.act_as(:'staff_a2');
select public.record_roll_call_working_on(pg_temp.fx('rc'));
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select user_id::text from public.roll_call_working_on where roll_call_id = %s', pg_temp.fx('rc')),
  format('select %L', :'staff_a2'),
  'a record clears rows older than ten minutes');

-- Deleting the Roll call deletes its rows.
select pg_temp.act_as(:'staff_a');
delete from public.roll_calls where id = pg_temp.fx('rc');
select pg_temp.act_as_owner();
select pg_temp.assert_eq((select count(*) from public.roll_call_working_on where roll_call_id = pg_temp.fx('rc')), 0::bigint,
  'deleting the Roll call deletes who was Working on it');
