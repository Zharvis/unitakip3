-- Facility admin code management, pending user removal, and per-Facility last-admin guards (#306).

-- Setup two active Facilities and one inactive Facility.
select pg_temp.create_facility('Code Fac A') as fac_a \gset
select pg_temp.create_facility('Code Fac B') as fac_b \gset
select pg_temp.create_facility('Code Fac Inactive', false) as fac_inactive \gset

select pg_temp.create_user('facility_admin', :fac_a) as fadmin_a \gset
select pg_temp.create_user('admin', :fac_a) as legacy_admin_a \gset
select pg_temp.create_user('staff', :fac_a) as staff_a \gset
select pg_temp.create_user('student', :fac_a) as student_a \gset
select pg_temp.create_user('pending', :fac_a) as pending_a \gset
select pg_temp.create_user('pending', :fac_a) as pending_a2 \gset
select pg_temp.create_user('facility_admin', :fac_b) as fadmin_b \gset
select pg_temp.create_user('pending', :fac_b) as pending_b \gset
select pg_temp.create_user('pending', null) as pending_none \gset
select pg_temp.create_user('facility_admin', :fac_inactive) as fadmin_inactive \gset
select pg_temp.create_user('system_admin') as sysadmin \gset

-- 1. remove_pending_user_from_facility: privileges, tenant isolation, role checks, and auth preservation.
select pg_temp.act_as_anon();
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_a'), 'anon cannot remove pending user', '42501');

select pg_temp.act_as(:'staff_a');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_a'), 'staff cannot remove pending user', '42501');

select pg_temp.act_as(:'student_a');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_a'), 'student cannot remove pending user', '42501');

select pg_temp.act_as(:'pending_a');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_a'), 'pending cannot remove self', '42501');

select pg_temp.act_as(:'sysadmin');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_a'), 'system_admin cannot remove pending user via facility RPC', '42501');

select pg_temp.act_as(:'fadmin_inactive');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_a'), 'inactive facility_admin cannot remove pending user', '42501');

-- Facility A admin cannot remove Facility B pending user, unassigned pending user, or missing UUID.
select pg_temp.act_as(:'fadmin_a');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_b'), 'cross-facility pending user returns P0002', 'P0002');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_none'), 'unassigned pending user returns P0002', 'P0002');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', gen_random_uuid()), 'missing UUID returns P0002', 'P0002');

-- Non-pending users in same Facility raise 55000.
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'staff_a'), 'cannot remove staff user', '55000');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'student_a'), 'cannot remove student user', '55000');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'fadmin_a'), 'cannot remove self', '55000');

-- Successful removal clears facility_id, keeps role = pending and auth.users intact, and lets user join another Facility.
select public.remove_pending_user_from_facility(:'pending_a');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_a'), 'removing an already removed pending user raises P0002', 'P0002');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select role::text, facility_id from public.profiles where id = %L', :'pending_a'),
  $$select 'pending'::text, null::bigint$$,
  'removed pending user keeps pending role with null facility_id'
);
select pg_temp.assert(exists (select 1 from auth.users where id = :'pending_a'), 'auth.users record is preserved');

-- Legacy admin can also remove pending_a2 during expand phase.
select pg_temp.act_as(:'legacy_admin_a');
select public.remove_pending_user_from_facility(:'pending_a2');

-- Removed user can join Facility B using its code.
create function pg_temp.assert_join(p_code text, p_expected_joined boolean, p_expected_fac_id bigint, p_name text)
returns void
language plpgsql
as $$
declare
  v_row record;
begin
  select * into v_row from public.join_facility_by_code(p_code);
  perform pg_temp.assert_eq(v_row.joined, p_expected_joined, p_name || ' (joined)');
  perform pg_temp.assert_eq(v_row.facility_id, p_expected_fac_id, p_name || ' (facility_id)');
end;
$$;

select pg_temp.act_as_owner();
select join_code as code_b from public.facilities where id = :fac_b \gset
select pg_temp.act_as(:'pending_a');
select pg_temp.assert_join(:'code_b', true, :fac_b, 'removed pending user can join another Facility with its code');

-- 2. get_facility_code() and regenerate_facility_code(): permissions, regeneration, and existing users.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select public.get_facility_code()', 'anon cannot call get_facility_code', '42501');
select pg_temp.assert_raises('select public.regenerate_facility_code()', 'anon cannot call regenerate_facility_code', '42501');

select pg_temp.act_as(:'staff_a');
select pg_temp.assert_raises('select public.get_facility_code()', 'staff cannot call get_facility_code', '42501');
select pg_temp.assert_raises('select public.regenerate_facility_code()', 'staff cannot call regenerate_facility_code', '42501');

select pg_temp.act_as(:'student_a');
select pg_temp.assert_raises('select public.get_facility_code()', 'student cannot call get_facility_code', '42501');
select pg_temp.assert_raises('select public.regenerate_facility_code()', 'student cannot call regenerate_facility_code', '42501');

select pg_temp.act_as(:'pending_b');
select pg_temp.assert_raises('select public.get_facility_code()', 'pending cannot call get_facility_code', '42501');
select pg_temp.assert_raises('select public.regenerate_facility_code()', 'pending cannot call regenerate_facility_code', '42501');

select pg_temp.act_as(:'sysadmin');
select pg_temp.assert_raises('select public.get_facility_code()', 'system_admin cannot call get_facility_code', '42501');
select pg_temp.assert_raises('select public.regenerate_facility_code()', 'system_admin cannot call regenerate_facility_code', '42501');

select pg_temp.act_as(:'fadmin_inactive');
select pg_temp.assert_raises('select public.get_facility_code()', 'inactive facility_admin cannot call get_facility_code', '42501');
select pg_temp.assert_raises('select public.regenerate_facility_code()', 'inactive facility_admin cannot call regenerate_facility_code', '42501');

select pg_temp.act_as_owner();
select join_code as initial_code_a from public.facilities where id = :fac_a \gset
update public.facilities set updated_at = now() - interval '1 hour' where id = :fac_a;

select pg_temp.act_as(:'fadmin_a');
select pg_temp.assert_eq(public.get_facility_code(), :'initial_code_a', 'facility_admin reads own Facility join_code');
select public.regenerate_facility_code() as regen_code_a \gset
select pg_temp.assert(:'regen_code_a' ~ '^[0-9A-HJKMNP-TV-Z]{8}$', 'regenerated code matches uppercase Crockford Base32');
select pg_temp.assert(:'regen_code_a' <> :'initial_code_a', 'regenerated code differs from previous code');
select pg_temp.assert_eq(public.get_facility_code(), :'regen_code_a', 'get_facility_code reflects regenerated code');

select pg_temp.act_as_owner();
select pg_temp.assert_eq((select updated_at = now() from public.facilities where id = :fac_a), true, 'regenerate_facility_code bumps updated_at');
select pg_temp.assert_eq((select facility_id from public.profiles where id = :'staff_a'), :fac_a::bigint, 'existing user keeps facility_id after regeneration');

-- Old code is rejected; new code works.
select pg_temp.act_as(:'pending_none');
select pg_temp.assert_join(:'initial_code_a', false, null::bigint, 'old facility code is invalidated immediately');
select pg_temp.assert_join(:'regen_code_a', true, :fac_a, 'new facility code attaches unassigned pending user');

-- 3. Per-Facility last-admin and no-self-demotion guards in keep_one_admin().
-- Fac B has only one facility_admin (fadmin_b), while Fac A has fadmin_a and legacy_admin_a.
select pg_temp.act_as(:'fadmin_b');
select pg_temp.assert_raises(
  format($$ update public.profiles set role = 'staff' where id = %L $$, :'fadmin_b'),
  'last facility_admin of Facility B cannot lose admin role even though Facility A has admins',
  'P0001'
);

-- In Fac A (two admins: fadmin_a + legacy_admin_a), self-demotion is still forbidden (42501).
select pg_temp.act_as(:'fadmin_a');
select pg_temp.assert_raises(
  format($$ update public.profiles set role = 'staff' where id = %L $$, :'fadmin_a'),
  'facility_admin cannot self-demote even when another admin exists in same Facility',
  '42501'
);

-- fadmin_a can demote legacy_admin_a to staff (leaving fadmin_a as sole facility_admin of Fac A).
update public.profiles set role = 'staff' where id = :'legacy_admin_a';
select pg_temp.assert_eq((select role::text from public.profiles where id = :'legacy_admin_a'), 'staff', 'facility_admin can demote second admin when another remains');

-- Now fadmin_a is the last admin of Fac A and cannot be demoted by authenticated caller.
select pg_temp.assert_raises(
  format($$ update public.profiles set role = 'staff' where id = %L $$, :'fadmin_a'),
  'last facility_admin of Facility A cannot be demoted',
  'P0001'
);

-- Service role / owner bypasses last-admin check (needed for fixture cleanup & recovery).
select pg_temp.act_as_service_role();
update public.profiles set role = 'staff' where id = :'fadmin_b';
select pg_temp.act_as_owner();
select pg_temp.assert_eq((select role::text from public.profiles where id = :'fadmin_b'), 'staff', 'service_role bypasses last-admin guard');
delete from auth.users where id = :'fadmin_a';
select pg_temp.assert(not exists (select 1 from public.profiles where id = :'fadmin_a'), 'owner/auth admin delete of last facility_admin succeeds');

-- 4. Collision retry and exhaustion in regenerate_facility_code().
select pg_temp.act_as_owner();
select pg_temp.create_facility('Code Fac C') as fac_c \gset
select pg_temp.create_user('facility_admin', :fac_c) as fadmin_c \gset
update public.facilities set join_code = 'CCCCCCCC' where id = :fac_c;

create or replace function public.generate_facility_join_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_step int := coalesce(nullif(current_setting('test.regen_step', true), '')::int, 0) + 1;
begin
  perform set_config('test.regen_step', v_step::text, true);
  if current_setting('test.regen_mode', true) = 'exhaust' then
    return 'DDDDDDDD';
  end if;
  if v_step <= 2 then
    return 'CCCCCCCC';
  end if;
  return 'DDDDDDDD';
end;
$$;

select pg_temp.act_as(:'fadmin_c');
select set_config('test.regen_step', '0', true);
select set_config('test.regen_mode', 'retry', true);
select pg_temp.assert_eq(public.regenerate_facility_code(), 'DDDDDDDD', 'regenerate_facility_code retries on collision with current/existing code');
select pg_temp.assert_eq(current_setting('test.regen_step', true), '3', 'regenerate_facility_code retried colliding attempts');

select set_config('test.regen_mode', 'exhaust', true);
select pg_temp.assert_raises(
  'select public.regenerate_facility_code()',
  'regenerate_facility_code raises 23505 after 20 collisions',
  '23505'
);
