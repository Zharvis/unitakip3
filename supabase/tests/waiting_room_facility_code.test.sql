-- Waiting room Facility code onboarding, rate limiting, and leave_facility (#305).

create function pg_temp.assert_join(
  p_code text,
  p_expected_joined boolean,
  p_expected_fac_id bigint,
  p_expected_fac_name text,
  p_name text
)
returns void
language plpgsql
as $$
declare
  v_row record;
begin
  select * into v_row from public.join_facility_by_code(p_code);
  perform pg_temp.assert_eq(v_row.joined, p_expected_joined, p_name || ' (joined)');
  perform pg_temp.assert_eq(v_row.facility_id, p_expected_fac_id, p_name || ' (facility_id)');
  perform pg_temp.assert_eq(v_row.facility_name, p_expected_fac_name, p_name || ' (facility_name)');
end;
$$;

-- 1. Privilege hygiene: anon cannot call RPCs; anon and authenticated cannot tamper with facility_join_attempts.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.join_facility_by_code(''K9X2M8P4'')', 'anon cannot call join_facility_by_code', '42501');
select pg_temp.assert_raises('select public.leave_facility()', 'anon cannot call leave_facility', '42501');
select pg_temp.assert_raises('select * from public.facility_join_attempts', 'anon cannot select facility_join_attempts', '42501');
select pg_temp.assert_raises(
  format('insert into public.facility_join_attempts (user_id) values (%L)', gen_random_uuid()),
  'anon cannot insert into facility_join_attempts', '42501'
);

select pg_temp.act_as_owner();
select pg_temp.create_facility('Active Alpha', true) as fac_active \gset
select pg_temp.create_facility('Active Beta', true) as fac_beta \gset
select pg_temp.create_facility('Inactive Gamma', false) as fac_inactive \gset

select join_code as code_active, name as name_active from public.facilities where id = :fac_active \gset
select join_code as code_beta, name as name_beta from public.facilities where id = :fac_beta \gset
select join_code as code_inactive from public.facilities where id = :fac_inactive \gset

select pg_temp.create_user('pending', null) as u_pending_none \gset
select pg_temp.create_user('pending', :fac_active) as u_pending_active \gset
select pg_temp.create_user('pending', :fac_inactive) as u_pending_inactive \gset
select pg_temp.create_user('student', :fac_active) as u_student \gset
select pg_temp.create_user('staff', :fac_active) as u_staff \gset
select pg_temp.create_user('facility_admin', :fac_active) as u_fadmin \gset
select pg_temp.create_user('admin', :fac_active) as u_admin \gset
select pg_temp.create_user('system_admin') as u_sysadmin \gset

-- facility_join_attempts is locked down from every authenticated role.
select pg_temp.act_as(:'u_pending_none');
select pg_temp.assert_raises('select * from public.facility_join_attempts', 'pending cannot select facility_join_attempts', '42501');
select pg_temp.assert_raises(
  format('insert into public.facility_join_attempts (user_id) values (%L)', :'u_pending_none'),
  'pending cannot insert into facility_join_attempts', '42501'
);
select pg_temp.assert_raises('delete from public.facility_join_attempts', 'pending cannot delete facility_join_attempts', '42501');

select pg_temp.act_as(:'u_fadmin');
select pg_temp.assert_raises('select * from public.facility_join_attempts', 'facility_admin cannot select facility_join_attempts', '42501');

select pg_temp.act_as(:'u_sysadmin');
select pg_temp.assert_raises('select * from public.facility_join_attempts', 'system_admin cannot select facility_join_attempts', '42501');

-- 2. Non-pending and already-attached users are refused by join_facility_by_code.
select pg_temp.act_as(:'u_student');
select pg_temp.assert_raises(format('select * from public.join_facility_by_code(%L)', :'code_active'), 'student cannot join by code', '42501');
select pg_temp.act_as(:'u_staff');
select pg_temp.assert_raises(format('select * from public.join_facility_by_code(%L)', :'code_active'), 'staff cannot join by code', '42501');
select pg_temp.act_as(:'u_fadmin');
select pg_temp.assert_raises(format('select * from public.join_facility_by_code(%L)', :'code_active'), 'facility_admin cannot join by code', '42501');
select pg_temp.act_as(:'u_admin');
select pg_temp.assert_raises(format('select * from public.join_facility_by_code(%L)', :'code_active'), 'admin cannot join by code', '42501');
select pg_temp.act_as(:'u_sysadmin');
select pg_temp.assert_raises(format('select * from public.join_facility_by_code(%L)', :'code_active'), 'system_admin cannot join by code', '42501');

select pg_temp.act_as(:'u_pending_active');
select pg_temp.assert_raises(format('select * from public.join_facility_by_code(%L)', :'code_beta'), 'already-attached pending (active) cannot join another facility', '55000');

select pg_temp.act_as(:'u_pending_inactive');
select pg_temp.assert_raises(format('select * from public.join_facility_by_code(%L)', :'code_beta'), 'already-attached pending (inactive) cannot join another facility', '55000');

-- 3. Normalization: lowercase, spaces, hyphens all match and attach profiles.facility_id.
select pg_temp.act_as_owner();
select pg_temp.create_user('pending', null) as u_norm \gset
select pg_temp.act_as(:'u_norm');

select pg_temp.assert_join(
  '  ' || lower(substr(:'code_active', 1, 4)) || ' - ' || lower(substr(:'code_active', 5, 4)) || '  ',
  true,
  :fac_active::bigint,
  :'name_active',
  'join_facility_by_code normalizes lowercase, spaces, and hyphens and returns facility metadata'
);

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select facility_id from public.profiles where id = :'u_norm'),
  :fac_active::bigint,
  'profiles.facility_id is updated on valid join'
);

-- 4. Code rotation does not disrupt already-joined pending users; old code stops working, new code works.
update public.facilities
set join_code = public.generate_facility_join_code()
where id = :fac_active
returning join_code as code_active_rotated \gset

select pg_temp.assert_eq(
  (select facility_id from public.profiles where id = :'u_norm'),
  :fac_active::bigint,
  'rotating join_code keeps already-joined pending user attached to the Facility'
);

select pg_temp.create_user('pending', null) as u_rot \gset
select pg_temp.act_as(:'u_rot');
select pg_temp.assert_join(
  :'code_active',
  false,
  null::bigint,
  null::text,
  'old rotated-out join_code fails cleanly'
);
select pg_temp.assert_join(
  :'code_active_rotated',
  true,
  :fac_active::bigint,
  :'name_active',
  'new rotated join_code succeeds'
);

-- 5. Generic error parity across malformed, nonexistent, and inactive codes + rate limiting.
select pg_temp.act_as_owner();
select pg_temp.create_user('pending', null) as u_rl \gset
select pg_temp.act_as(:'u_rl');

-- Attempt 1: malformed (too short)
select pg_temp.assert_join('ABC', false, null::bigint, null::text, 'malformed short code returns generic invalid outcome');
-- Attempt 2: malformed (disallowed Crockford char I)
select pg_temp.assert_join('I1234567', false, null::bigint, null::text, 'malformed Crockford char returns identical generic invalid outcome');
-- Attempt 3: empty string
select pg_temp.assert_join('', false, null::bigint, null::text, 'empty code returns identical generic invalid outcome');
-- Attempt 4: valid format but nonexistent
select pg_temp.assert_join('0000ZZZZ', false, null::bigint, null::text, 'nonexistent code returns identical generic invalid outcome');
-- Attempt 5: valid code belonging to an inactive Facility
select pg_temp.assert_join(:'code_inactive', false, null::bigint, null::text, 'inactive Facility code returns identical generic invalid outcome');

-- Attempt 6: rate limit blocks even a valid active Facility code with P0429.
select pg_temp.assert_raises(
  format('select * from public.join_facility_by_code(%L)', :'code_beta'),
  '6th attempt after 5 failed attempts is rejected with P0429 even for a valid code',
  'P0429'
);

select pg_temp.act_as_owner();
select pg_temp.assert(
  (select facility_id is null from public.profiles where id = :'u_rl'),
  'failed and rate-limited attempts leave profiles.facility_id null'
);
select pg_temp.assert_eq(
  (select count(*) from public.facility_join_attempts where user_id = :'u_rl'),
  5::bigint,
  'exactly 5 failed attempts were persisted'
);

-- Sliding window expiry: once older than 15 minutes, user can join again and expired rows are pruned.
update public.facility_join_attempts
set attempted_at = now() - interval '16 minutes'
where user_id = :'u_rl';

select pg_temp.act_as(:'u_rl');
select pg_temp.assert_join(
  :'code_beta',
  true,
  :fac_beta::bigint,
  :'name_beta',
  'user can join again once sliding window expires'
);

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.facility_join_attempts where user_id = :'u_rl'),
  0::bigint,
  'expired attempts are pruned'
);

-- 6. leave_facility(): allowed for pending (active or inactive Facility), refused for approved roles.
select pg_temp.act_as(:'u_pending_active');
select public.leave_facility();
select pg_temp.act_as_owner();
select pg_temp.assert(
  (select facility_id is null from public.profiles where id = :'u_pending_active'),
  'pending user in active Facility can leave_facility'
);

select pg_temp.act_as(:'u_pending_inactive');
select public.leave_facility();
select pg_temp.act_as_owner();
select pg_temp.assert(
  (select facility_id is null from public.profiles where id = :'u_pending_inactive'),
  'pending user in inactive Facility can leave_facility'
);

-- Idempotent for unassigned pending user.
select pg_temp.act_as(:'u_pending_none');
select public.leave_facility();

-- Refused for approved roles and system_admin.
select pg_temp.act_as(:'u_student');
select pg_temp.assert_raises('select public.leave_facility()', 'student cannot leave_facility', '42501');
select pg_temp.act_as(:'u_staff');
select pg_temp.assert_raises('select public.leave_facility()', 'staff cannot leave_facility', '42501');
select pg_temp.act_as(:'u_fadmin');
select pg_temp.assert_raises('select public.leave_facility()', 'facility_admin cannot leave_facility', '42501');
select pg_temp.act_as(:'u_admin');
select pg_temp.assert_raises('select public.leave_facility()', 'admin cannot leave_facility', '42501');
select pg_temp.act_as(:'u_sysadmin');
select pg_temp.assert_raises('select public.leave_facility()', 'system_admin cannot leave_facility', '42501');
