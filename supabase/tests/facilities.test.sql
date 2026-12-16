-- Facilities foundation, join_code security, profiles constraints, backfill, and SQL auth helpers (#300).

-- 1. generate_facility_join_code() generates valid 8-char uppercase Crockford Base32 strings (excluding I, L, O, U).
select pg_temp.act_as_owner();
do $$
declare
  v_code text;
  v_seen text[] := '{}';
  i int;
begin
  for i in 1..200 loop
    v_code := public.generate_facility_join_code();
    perform pg_temp.assert(v_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$', 'generated join_code matches uppercase Crockford Base32');
    perform pg_temp.assert(v_code !~ '[ILOUa-z]', 'generated join_code excludes I, L, O, U and lowercase');
    v_seen := array_append(v_seen, v_code);
  end loop;
  perform pg_temp.assert((select count(distinct x) from unnest(v_seen) x) > 190, 'generated join_codes vary randomly');
end $$;

-- 2. Privilege boundaries: anon and authenticated cannot call internal join_code generators/triggers;
--    anon cannot call client-facing auth helpers or read public.facilities.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select public.generate_facility_join_code()', 'anon cannot call generate_facility_join_code', '42501');
select pg_temp.assert_raises('select public.assign_facility_join_code()', 'anon cannot call assign_facility_join_code', '42501');
select pg_temp.assert_raises('select public.current_facility_id()', 'anon cannot call current_facility_id', '42501');
select pg_temp.assert_raises('select public.is_facility_admin()', 'anon cannot call is_facility_admin', '42501');
select pg_temp.assert_raises('select public.is_system_admin()', 'anon cannot call is_system_admin', '42501');
select pg_temp.assert_raises('select public.is_admin()', 'anon cannot call is_admin', '42501');
select pg_temp.assert_raises('select public.is_staff()', 'anon cannot call is_staff', '42501');
select pg_temp.assert_raises('select public.current_student_id()', 'anon cannot call current_student_id', '42501');
select pg_temp.assert_raises('select public.is_roll_call_taker()', 'anon cannot call is_roll_call_taker', '42501');
select pg_temp.assert_raises('select id, name from public.facilities', 'anon cannot select public.facilities', '42501');

select pg_temp.act_as_staff();
select pg_temp.assert_raises('select public.generate_facility_join_code()', 'authenticated cannot call generate_facility_join_code', '42501');
select pg_temp.assert_raises('select public.assign_facility_join_code()', 'authenticated cannot call assign_facility_join_code', '42501');

-- 3. Backfill & seed invariants: initial active Facility exists and seeded profiles are attached.
select pg_temp.act_as_owner();
select pg_temp.assert(
  exists (
    select 1 from public.facilities
    where id = pg_temp.default_facility_id()
      and is_active
      and public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$'
      and join_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'
  ),
  'initial active Facility exists with valid public_id and join_code'
);
select pg_temp.assert(
  not exists (select 1 from public.profiles where role <> 'system_admin' and facility_id is null),
  'all seeded non-system_admin profiles are attached to a Facility'
);

-- 4. facilities table constraints, immutability, and touch_updated_at.
select pg_temp.create_facility('Alpha House') as fac_a \gset
select pg_temp.create_facility('Beta House', false) as fac_b \gset

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' and join_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$' and is_active
   from public.facilities where id = :fac_a),
  'facilities insert auto-populates public_id, join_code, and default is_active = true'
);

select pg_temp.assert_raises(
  $$ insert into public.facilities (name) values ('') $$,
  'facilities empty name fails check', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name) values ('   ') $$,
  'facilities whitespace name fails check', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name) values (' Untrimmed ') $$,
  'facilities untrimmed name fails check', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name, public_id) values ('Bad Pub', 'ABCDEF') $$,
  'facilities uppercase public_id fails check', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name, join_code) values ('Bad Code Lower', 'abcd1234') $$,
  'facilities lowercase join_code fails check', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name, join_code) values ('Bad Code Char', 'I1234567') $$,
  'facilities disallowed char in join_code fails check', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name, join_code) values ('Bad Code Short', 'ABCD123') $$,
  'facilities short join_code fails check', '23514'
);
select pg_temp.assert_raises(
  format($$ update public.facilities set public_id = 'm8n7p6' where id = %s $$, :fac_a),
  'updating facilities.public_id is rejected', '23514'
);

-- Updating name succeeds and bumps updated_at via touch_updated_at().
update public.facilities set updated_at = now() - interval '1 hour' where id = :fac_a;
update public.facilities set name = 'Alpha House Renamed' where id = :fac_a;
select pg_temp.assert_eq(
  (select updated_at = now() from public.facilities where id = :fac_a),
  true,
  'updating facilities bumps updated_at'
);

-- 5. join_code column protection & own-facility RLS.
select pg_temp.create_user('pending', :fac_a) as u_pending_a \gset
select pg_temp.create_user('pending', null) as u_pending_none \gset
select pg_temp.create_user('facility_admin', :fac_a) as u_fadmin_a \gset
select pg_temp.create_user('staff', :fac_b) as u_staff_b \gset
select pg_temp.create_user('system_admin') as u_sysadmin \gset

select pg_temp.act_as(:'u_pending_a');
select pg_temp.assert_rows(
  'select id, name, is_active from public.facilities',
  format('select %s::bigint, ''Alpha House Renamed''::text, true', :fac_a),
  'pending user sees only their own Facility metadata'
);
select pg_temp.assert_raises(
  'select join_code from public.facilities',
  'pending user cannot select facilities.join_code', '42501'
);

select pg_temp.act_as(:'u_fadmin_a');
select pg_temp.assert_raises(
  'select join_code from public.facilities',
  'facility_admin cannot select facilities.join_code directly from table', '42501'
);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name) values ('Forbidden') $$,
  'facility_admin cannot insert into public.facilities', '42501'
);
select pg_temp.assert_raises(
  format($$ update public.facilities set name = 'Hack' where id = %s $$, :fac_a),
  'facility_admin cannot update public.facilities directly', '42501'
);

select pg_temp.act_as(:'u_pending_none');
select pg_temp.assert_eq((select count(*) from public.facilities), 0::bigint, 'unassigned pending user sees 0 facilities');

select pg_temp.act_as(:'u_sysadmin');
select pg_temp.assert_eq((select count(*) from public.facilities), 0::bigint, 'system_admin sees 0 facilities via table SELECT');

select pg_temp.act_as_service_role();
select pg_temp.assert(
  (select join_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$' from public.facilities where id = :fac_a),
  'service_role can read facilities.join_code'
);

-- 6. handle_new_user() and profiles constraints.
select pg_temp.act_as_owner();
do $body$
declare
  v_new_id uuid := gen_random_uuid();
  v_stu_id bigint := pg_temp.create_student('Link', 'Constraint');
  v_fac_id bigint := pg_temp.default_facility_id();
  v_row    record;
  v_stu_u  uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (v_new_id, 'new-' || v_new_id || '@example.test', '{"full_name": "New Signin"}', 'authenticated', 'authenticated');

  select role, facility_id into v_row from public.profiles where id = v_new_id;
  perform pg_temp.assert_eq(v_row.role::text, 'pending', 'handle_new_user creates pending role');
  perform pg_temp.assert(v_row.facility_id is null, 'handle_new_user creates null facility_id');

  -- Non-pending Facility roles require non-null facility_id.
  perform pg_temp.assert_raises(
    format($$ update public.profiles set role = 'staff' where id = %L $$, v_new_id),
    'staff requires non-null facility_id', '23514'
  );
  perform pg_temp.assert_raises(
    format($$ update public.profiles set role = 'facility_admin' where id = %L $$, v_new_id),
    'facility_admin requires non-null facility_id', '23514'
  );
  perform pg_temp.assert_raises(
    format($$ update public.profiles set role = 'admin' where id = %L $$, v_new_id),
    'admin requires non-null facility_id', '23514'
  );
  perform pg_temp.assert_raises(
    format($$ update public.profiles set role = 'student', student_id = %s where id = %L $$, v_stu_id, v_new_id),
    'student requires non-null facility_id', '23514'
  );

  -- system_admin invariants: facility_id is null, student_id is null, roll_call_taker = false.
  perform pg_temp.assert_raises(
    format($$ update public.profiles set role = 'system_admin', facility_id = %s where id = %L $$, v_fac_id, v_new_id),
    'system_admin cannot have non-null facility_id', '23514'
  );
  update public.profiles set role = 'system_admin' where id = v_new_id;
  perform pg_temp.assert_raises(
    format($$ update public.profiles set roll_call_taker = true where id = %L $$, v_new_id),
    'system_admin cannot have roll_call_taker = true', '23514'
  );
  update public.profiles set student_id = v_stu_id where id = v_new_id;
  select student_id into v_row from public.profiles where id = v_new_id;
  perform pg_temp.assert(v_row.student_id is null, 'system_admin cannot retain student_id');

  -- Promoting an existing roll_call_taker student to system_admin (clearing facility_id) clears student_id and roll_call_taker cleanly.
  v_stu_u := pg_temp.create_student_account(v_stu_id);
  update public.profiles set roll_call_taker = true where id = v_stu_u;
  update public.profiles set role = 'system_admin', facility_id = null where id = v_stu_u;
  select role, facility_id, student_id, roll_call_taker into v_row from public.profiles where id = v_stu_u;
  perform pg_temp.assert_eq(v_row.role::text, 'system_admin', 'promoted to system_admin');
  perform pg_temp.assert(v_row.facility_id is null and v_row.student_id is null and not v_row.roll_call_taker,
    'system_admin promotion clears student_id and roll_call_taker');
end $body$;

-- 7. Core SQL auth helpers across active Facility, inactive Facility, unassigned pending, and system_admin.
select pg_temp.act_as_owner();
select pg_temp.create_student('Active', 'Taker', true, false, :fac_a) as stu_active \gset
select pg_temp.create_student('InactiveFac', 'Taker', true, false, :fac_b) as stu_inactive_fac \gset
select pg_temp.create_user('student', :fac_a) as u_student_a \gset
update public.profiles set student_id = :stu_active where id = :'u_student_a';
update public.profiles set roll_call_taker = true where id = :'u_student_a';
select pg_temp.create_user('staff', :fac_a) as u_staff_a \gset
select pg_temp.create_user('admin', :fac_a) as u_admin_a \gset
select pg_temp.create_user('facility_admin', :fac_b) as u_fadmin_b \gset
select pg_temp.create_user('student', :fac_b) as u_student_b \gset
update public.profiles set student_id = :stu_inactive_fac where id = :'u_student_b';
update public.profiles set roll_call_taker = true where id = :'u_student_b';

-- Active Facility pending
select pg_temp.act_as(:'u_pending_a');
select pg_temp.assert_eq(public.current_facility_id(), :fac_a::bigint, 'pending in active Facility has current_facility_id');
select pg_temp.assert_eq(public.is_staff(), false, 'pending is not staff');
select pg_temp.assert_eq(public.is_facility_admin(), false, 'pending is not facility_admin');
select pg_temp.assert_eq(public.is_admin(), false, 'pending is not admin');
select pg_temp.assert_eq(public.is_system_admin(), false, 'pending is not system_admin');

-- Active Facility student + roll_call_taker
select pg_temp.act_as(:'u_student_a');
select pg_temp.assert_eq(public.current_facility_id(), :fac_a::bigint, 'student in active Facility has current_facility_id');
select pg_temp.assert_eq(public.current_student_id(), :stu_active::bigint, 'student in active Facility has current_student_id');
select pg_temp.assert_eq(public.is_roll_call_taker(), true, 'taker in active Facility has is_roll_call_taker');
select pg_temp.assert_eq(public.is_staff(), false, 'student is not staff');

-- Active Facility staff
select pg_temp.act_as(:'u_staff_a');
select pg_temp.assert_eq(public.current_facility_id(), :fac_a::bigint, 'staff in active Facility has current_facility_id');
select pg_temp.assert_eq(public.is_staff(), true, 'staff in active Facility is_staff');
select pg_temp.assert_eq(public.is_facility_admin(), false, 'staff is not facility_admin');
select pg_temp.assert_eq(public.is_admin(), false, 'staff is not admin');

-- Active Facility facility_admin & legacy admin
select pg_temp.act_as(:'u_fadmin_a');
select pg_temp.assert_eq(public.current_facility_id(), :fac_a::bigint, 'facility_admin in active Facility has current_facility_id');
select pg_temp.assert_eq(public.is_staff(), true, 'facility_admin is_staff');
select pg_temp.assert_eq(public.is_facility_admin(), true, 'facility_admin is_facility_admin');
select pg_temp.assert_eq(public.is_admin(), true, 'facility_admin is_admin');
select pg_temp.assert_eq(public.is_system_admin(), false, 'facility_admin is not system_admin');

select pg_temp.act_as(:'u_admin_a');
select pg_temp.assert_eq(public.is_facility_admin(), true, 'legacy admin in active Facility is_facility_admin');
select pg_temp.assert_eq(public.is_admin(), true, 'legacy admin in active Facility is_admin');
select pg_temp.assert_eq(public.is_staff(), true, 'legacy admin in active Facility is_staff');

-- Inactive Facility: zero operational access for every Facility role
select pg_temp.act_as(:'u_staff_b');
select pg_temp.assert(public.current_facility_id() is null, 'staff in inactive Facility has null current_facility_id');
select pg_temp.assert_eq(public.is_staff(), false, 'staff in inactive Facility loses is_staff');

select pg_temp.act_as(:'u_fadmin_b');
select pg_temp.assert(public.current_facility_id() is null, 'facility_admin in inactive Facility has null current_facility_id');
select pg_temp.assert_eq(public.is_facility_admin(), false, 'facility_admin in inactive Facility loses is_facility_admin');
select pg_temp.assert_eq(public.is_admin(), false, 'facility_admin in inactive Facility loses is_admin');
select pg_temp.assert_eq(public.is_staff(), false, 'facility_admin in inactive Facility loses is_staff');

select pg_temp.act_as(:'u_student_b');
select pg_temp.assert(public.current_facility_id() is null, 'student in inactive Facility has null current_facility_id');
select pg_temp.assert(public.current_student_id() is null, 'student in inactive Facility loses current_student_id');
select pg_temp.assert_eq(public.is_roll_call_taker(), false, 'taker in inactive Facility loses is_roll_call_taker');

-- Unassigned pending
select pg_temp.act_as(:'u_pending_none');
select pg_temp.assert(public.current_facility_id() is null, 'unassigned pending has null current_facility_id');
select pg_temp.assert_eq(public.is_staff(), false, 'unassigned pending is not staff');
select pg_temp.assert_eq(public.is_system_admin(), false, 'unassigned pending is not system_admin');

-- system_admin
select pg_temp.act_as(:'u_sysadmin');
select pg_temp.assert_eq(public.is_system_admin(), true, 'system_admin is_system_admin');
select pg_temp.assert(public.current_facility_id() is null, 'system_admin has null current_facility_id');
select pg_temp.assert_eq(public.is_facility_admin(), false, 'system_admin is not facility_admin');
select pg_temp.assert_eq(public.is_admin(), false, 'system_admin is not admin');
select pg_temp.assert_eq(public.is_staff(), false, 'system_admin is not staff');
select pg_temp.assert(public.current_student_id() is null, 'system_admin has null current_student_id');
select pg_temp.assert_eq(public.is_roll_call_taker(), false, 'system_admin is not roll_call_taker');

-- 8. Collision retry and exhaustion for assign_facility_join_code().
select pg_temp.act_as_owner();
insert into public.facilities (name, join_code) values ('Probe 1', 'AAAAAAAA');

create or replace function public.generate_facility_join_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_step int := coalesce(nullif(current_setting('test.join_step', true), '')::int, 0) + 1;
begin
  perform set_config('test.join_step', v_step::text, true);
  if current_setting('test.join_mode', true) = 'exhaust' then
    return 'AAAAAAAA';
  end if;
  if v_step <= 2 then
    return 'AAAAAAAA';
  end if;
  return 'BBBBBBBB';
end;
$$;

select set_config('test.join_step', '0', true);
select set_config('test.join_mode', 'retry', true);
insert into public.facilities (name) values ('Probe 2') returning id as probe2_id \gset
select pg_temp.assert_eq((select join_code from public.facilities where id = :probe2_id), 'BBBBBBBB',
  'assign_facility_join_code retries on collision until unique');
select pg_temp.assert_eq(current_setting('test.join_step', true), '3',
  'assign_facility_join_code consumed 2 colliding attempts before succeeding on the 3rd');

select set_config('test.join_mode', 'exhaust', true);
select pg_temp.assert_raises(
  $$ insert into public.facilities (name) values ('Probe 3') $$,
  'assign_facility_join_code raises when 20 attempts all collide', '23505'
);
