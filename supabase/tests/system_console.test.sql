-- System console (/system) RPCs, guards, triggers, privilege hygiene, and operational denial (#307).
-- Note: Module table seed verification for create_facility() lives in lib/system.int.test.ts
-- (Core SQL tests in supabase/tests/*.test.sql cannot reference Module tables).

select pg_temp.create_facility('Existing Fac A') as fac_a \gset
select pg_temp.create_facility('Existing Fac B') as fac_b \gset

select pg_temp.create_user('system_admin') as sys1 \gset
select pg_temp.create_user('facility_admin', :fac_a) as fadmin_a \gset
select pg_temp.create_user('facility_admin', :fac_a) as fadmin_a2 \gset
select pg_temp.create_user('staff', :fac_a) as staff_a \gset
select pg_temp.create_user('pending', :fac_a) as pending_a \gset
select pg_temp.create_student('Stu', 'One', true, false, :fac_a) as stu_a_rec \gset
select pg_temp.create_student_account(:stu_a_rec) as student_a \gset
select pg_temp.create_user('pending', null) as pending_none \gset
select pg_temp.create_user('pending', null) as pending_none_2 \gset
select pg_temp.create_user('pending', null) as pending_doomed \gset
select pg_temp.create_user('pending', :fac_b) as pending_b \gset

-- 1. Privilege hygiene & non-system_admin rejection (42501).
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select public.keep_one_system_admin()', 'anon cannot call keep_one_system_admin', '42501');
select pg_temp.assert_raises('select * from public.create_facility(''Anon House'')', 'anon cannot call create_facility', '42501');
select pg_temp.assert_raises(format('select * from public.create_facility(''Anon House'', %s)', :fac_a), 'anon cannot call create_facility with source', '42501');
select pg_temp.assert_raises('select * from public.system_list_facilities()', 'anon cannot call system_list_facilities', '42501');
select pg_temp.assert_raises('select * from public.system_get_facility(''aaaaaa'')', 'anon cannot call system_get_facility', '42501');
select pg_temp.assert_raises(format('select public.system_rename_facility(%s, ''X'')', :fac_a), 'anon cannot call system_rename_facility', '42501');
select pg_temp.assert_raises(format('select public.system_set_facility_active(%s, false)', :fac_a), 'anon cannot call system_set_facility_active', '42501');
select pg_temp.assert_raises(format('select public.system_regenerate_facility_code(%s)', :fac_a), 'anon cannot call system_regenerate_facility_code', '42501');
select pg_temp.assert_raises(format('select * from public.system_list_facility_users(%s)', :fac_a), 'anon cannot call system_list_facility_users', '42501');
select pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''promote_admin'')', :fac_a, :'pending_a'), 'anon cannot call system_set_facility_user_role', '42501');
select pg_temp.assert_raises('select * from public.system_list_admins_and_unassigned()', 'anon cannot call system_list_admins_and_unassigned', '42501');
select pg_temp.assert_raises(format('select public.system_set_system_admin_role(%L, true)', :'pending_none'), 'anon cannot call system_set_system_admin_role', '42501');
select pg_temp.assert_raises(format('select public.system_delete_unassigned_pending_user(%L)', :'pending_doomed'), 'anon cannot call system_delete_unassigned_pending_user', '42501');

create function pg_temp.assert_non_sysadmin_rejected(
  p_caller uuid,
  p_fac bigint,
  p_pending uuid,
  p_doomed uuid
)
returns void
language plpgsql
as $$
begin
  perform pg_temp.act_as(p_caller);
  perform pg_temp.assert_raises('select public.keep_one_system_admin()', 'non-system_admin cannot call keep_one_system_admin', '42501');
  perform pg_temp.assert_raises('select * from public.create_facility(''No Access'')', 'non-system_admin cannot call create_facility', '42501');
  perform pg_temp.assert_raises(format('select * from public.create_facility(''No Access'', %s)', p_fac), 'non-system_admin cannot call create_facility with source', '42501');
  perform pg_temp.assert_raises('select * from public.system_list_facilities()', 'non-system_admin cannot call system_list_facilities', '42501');
  perform pg_temp.assert_raises('select * from public.system_get_facility(''aaaaaa'')', 'non-system_admin cannot call system_get_facility', '42501');
  perform pg_temp.assert_raises(format('select public.system_rename_facility(%s, ''X'')', p_fac), 'non-system_admin cannot call system_rename_facility', '42501');
  perform pg_temp.assert_raises(format('select public.system_set_facility_active(%s, false)', p_fac), 'non-system_admin cannot call system_set_facility_active', '42501');
  perform pg_temp.assert_raises(format('select public.system_regenerate_facility_code(%s)', p_fac), 'non-system_admin cannot call system_regenerate_facility_code', '42501');
  perform pg_temp.assert_raises(format('select * from public.system_list_facility_users(%s)', p_fac), 'non-system_admin cannot call system_list_facility_users', '42501');
  perform pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''promote_admin'')', p_fac, p_pending), 'non-system_admin cannot call system_set_facility_user_role', '42501');
  perform pg_temp.assert_raises('select * from public.system_list_admins_and_unassigned()', 'non-system_admin cannot call system_list_admins_and_unassigned', '42501');
  perform pg_temp.assert_raises(format('select public.system_set_system_admin_role(%L, true)', p_pending), 'non-system_admin cannot call system_set_system_admin_role', '42501');
  perform pg_temp.assert_raises(format('select public.system_delete_unassigned_pending_user(%L)', p_doomed), 'non-system_admin cannot call system_delete_unassigned_pending_user', '42501');
end;
$$;

select pg_temp.assert_non_sysadmin_rejected(:'fadmin_a', :fac_a, :'pending_a', :'pending_doomed');
select pg_temp.assert_non_sysadmin_rejected(:'fadmin_a2', :fac_a, :'pending_a', :'pending_doomed');
select pg_temp.assert_non_sysadmin_rejected(:'staff_a', :fac_a, :'pending_a', :'pending_doomed');
select pg_temp.assert_non_sysadmin_rejected(:'student_a', :fac_a, :'pending_a', :'pending_doomed');
select pg_temp.assert_non_sysadmin_rejected(:'pending_a', :fac_a, :'pending_a', :'pending_doomed');
select pg_temp.assert_non_sysadmin_rejected(:'pending_none', :fac_a, :'pending_a', :'pending_doomed');

-- 2. create_facility, system_list_facilities, system_get_facility, rename, active toggle, and code regeneration.
select pg_temp.act_as(:'sys1');
select pg_temp.assert_raises('select * from public.create_facility('''')', 'create_facility rejects empty name', '23514');
select pg_temp.assert_raises('select * from public.create_facility(''   '')', 'create_facility rejects whitespace name', '23514');

select id as created_id, public_id as created_pub, name as created_name, join_code as created_code, is_active as created_active
from public.create_facility('  Maple House  ') \gset

select pg_temp.assert_eq(:'created_name'::text, 'Maple House'::text, 'create_facility trims Facility name');
select pg_temp.assert(:'created_pub' ~ '^[0-9a-hjkmnp-tv-z]{6}$', 'create_facility populates valid public_id');
select pg_temp.assert(:'created_code' ~ '^[0-9A-HJKMNP-TV-Z]{8}$', 'create_facility populates valid join_code');
select pg_temp.assert_eq(:'created_active'::boolean, true, 'create_facility creates active Facility');

select pg_temp.assert(
  exists (
    select 1 from public.system_list_facilities()
    where id = :created_id and public_id = :'created_pub' and name = 'Maple House' and join_code = :'created_code' and is_active
  ),
  'system_list_facilities returns created Facility'
);
select pg_temp.assert_eq(
  (select id from public.system_get_facility(:'created_pub')),
  :created_id::bigint,
  'system_get_facility resolves Facility by public_id'
);
select pg_temp.assert_eq(
  (select count(*) from public.system_get_facility('zzzzzz')),
  0::bigint,
  'system_get_facility returns 0 rows for missing public_id'
);

-- Core app_settings row is created atomically for the new Facility.
select pg_temp.act_as_owner();
select pg_temp.assert(
  exists (select 1 from public.app_settings where facility_id = :created_id),
  'create_facility creates Core app_settings row'
);

-- Copy-settings creation: missing source returns P0002 atomically; active & inactive source succeed without copying Core operational data.
insert into public.groups (facility_id, name, kind) values (:fac_a, 'Source Group', 'group');
insert into public.cycles (facility_id, first_day, last_day) values (:fac_a, date '2026-09-01', date '2026-10-01');
insert into public.announcements (facility_id, audience_type, title, body) values (:fac_a, 'everyone', 'Source News', 'Hello');
insert into public.notifications (facility_id, user_id, module, kind, link)
values (:fac_a, :'staff_a', 'core', 'announcement', '/');

select pg_temp.act_as(:'sys1');
select pg_temp.assert_raises(
  'select * from public.create_facility(''Missing Source House'', 99999999)',
  'create_facility rejects missing source Facility with P0002',
  'P0002'
);
select pg_temp.assert_eq(
  (select count(*) from public.system_list_facilities() where name = 'Missing Source House'),
  0::bigint,
  'missing source Facility creation rolls back atomically'
);

select id as copied_id, public_id as copied_pub, name as copied_name, join_code as copied_code, is_active as copied_active
from public.create_facility('  Pine House  ', :fac_a) \gset

select pg_temp.assert_eq(:'copied_name'::text, 'Pine House'::text, 'create_facility with source creates named Facility');
select pg_temp.assert(:'copied_id' <> :fac_a, 'copied Facility has new id');
select pg_temp.assert(:'copied_code' <> (select join_code from public.system_list_facilities() where id = :fac_a), 'copied Facility gets fresh join_code');
select pg_temp.assert_eq(:'copied_active'::boolean, true, 'copied Facility starts active');

-- Inactive source Facility can also be copied from, and copied target stays active.
select public.system_set_facility_active(:fac_b, false);
select id as from_inactive_id, is_active as from_inactive_active
from public.create_facility('From Inactive House', :fac_b) \gset
select pg_temp.assert_eq(:'from_inactive_active'::boolean, true, 'Facility copied from inactive source starts active');
select public.system_set_facility_active(:fac_b, true);

select pg_temp.act_as_owner();
select pg_temp.assert(exists (select 1 from public.app_settings where facility_id = :copied_id), 'copied Facility gets Core app_settings row');
select pg_temp.assert_eq((select count(*) from public.students where facility_id = :copied_id), 0::bigint, 'students are never copied');
select pg_temp.assert_eq((select count(*) from public.groups where facility_id = :copied_id), 0::bigint, 'groups are never copied');
select pg_temp.assert_eq((select count(*) from public.cycles where facility_id = :copied_id), 0::bigint, 'cycles are never copied');
select pg_temp.assert_eq((select count(*) from public.announcements where facility_id = :copied_id), 0::bigint, 'announcements are never copied');
select pg_temp.assert_eq((select count(*) from public.notifications where facility_id = :copied_id), 0::bigint, 'notifications are never copied');
select pg_temp.assert_eq((select count(*) from public.profiles where facility_id = :copied_id), 0::bigint, 'profiles are never copied');

-- Rename
select pg_temp.act_as(:'sys1');
select pg_temp.assert_raises(format('select public.system_rename_facility(%s, ''   '')', :created_id), 'system_rename_facility rejects blank name', '23514');
select pg_temp.assert_raises('select public.system_rename_facility(99999999, ''Ghost'')', 'system_rename_facility rejects missing facility', 'P0002');
select public.system_rename_facility(:created_id, '  Birch House  ');
select pg_temp.assert_eq((select name from public.system_get_facility(:'created_pub')), 'Birch House'::text, 'system_rename_facility trims and updates name');

-- Deactivate / reactivate (preserving existing data)
select pg_temp.assert_raises('select public.system_set_facility_active(99999999, false)', 'system_set_facility_active rejects missing facility', 'P0002');
select pg_temp.assert_raises(format('select public.system_set_facility_active(%s, null)', :created_id), 'system_set_facility_active rejects null', '23514');
select public.system_set_facility_active(:fac_a, false);
select pg_temp.assert_eq(
  (select is_active from public.system_list_facilities() where id = :fac_a),
  false,
  'system_set_facility_active deactivates Facility'
);
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.profiles where facility_id = :fac_a),
  5::bigint,
  'deactivating Facility preserves attached profiles'
);
select pg_temp.act_as(:'sys1');
select public.system_set_facility_active(:fac_a, true);
select pg_temp.assert_eq(
  (select is_active from public.system_list_facilities() where id = :fac_a),
  true,
  'system_set_facility_active reactivates Facility'
);

-- Code regeneration
select pg_temp.assert_raises('select public.system_regenerate_facility_code(99999999)', 'system_regenerate_facility_code rejects missing facility', 'P0002');
select public.system_regenerate_facility_code(:created_id) as rotated_code \gset
select pg_temp.assert(:'rotated_code' ~ '^[0-9A-HJKMNP-TV-Z]{8}$', 'regenerated join_code is valid Crockford Base32');
select pg_temp.assert(:'rotated_code' <> :'created_code', 'regenerated join_code differs from initial code');
select pg_temp.assert_eq(
  (select join_code from public.system_get_facility(:'created_pub')),
  :'rotated_code'::text,
  'system_get_facility reflects regenerated join_code'
);

-- 3. Facility user management & sole-facility_admin recovery.
select pg_temp.assert_rows(
  format('select id from public.system_list_facility_users(%s)', :fac_a),
  format($$
    select %L::uuid union all
    select %L::uuid union all
    select %L::uuid union all
    select %L::uuid union all
    select %L::uuid
  $$, :'fadmin_a', :'fadmin_a2', :'staff_a', :'student_a', :'pending_a'),
  'system_list_facility_users returns only users in that Facility (no other Facility, unassigned, or system_admin)'
);

-- Cannot target another Facility's user, a system_admin, invalid actions, or disallowed role transitions.
select pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''promote_admin'')', :fac_a, :'pending_b'), 'cross-facility user rejected with P0002', 'P0002');
select pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''promote_admin'')', :fac_a, :'sys1'), 'system_admin cannot be modified via facility user RPC', 'P0002');
select pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''bogus'')', :fac_a, :'pending_a'), 'invalid action rejected with 22023', '22023');
select pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''promote_admin'')', :fac_a, :'student_a'), 'student cannot be promoted directly to facility_admin', '55000');
select pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''remove_pending'')', :fac_a, :'staff_a'), 'staff cannot be removed via remove_pending', '55000');
select pg_temp.assert_raises(format('select public.system_set_facility_user_role(%s, %L, ''demote_to_staff'')', :fac_a, :'staff_a'), 'non-admin cannot be demoted', '55000');

-- Demote both admins of Fac A (including the SOLE remaining facility_admin) for recovery!
select public.system_set_facility_user_role(:fac_a, :'fadmin_a2', 'demote_to_staff');
select public.system_set_facility_user_role(:fac_a, :'fadmin_a', 'demote_to_pending');
select pg_temp.assert_rows(
  format('select id, role::text from public.system_list_facility_users(%s) where id in (%L, %L)', :fac_a, :'fadmin_a2', :'fadmin_a'),
  format($$ select %L::uuid, 'staff'::text union all select %L::uuid, 'pending'::text $$, :'fadmin_a2', :'fadmin_a'),
  'system_admin can demote even the sole facility_admin of a Facility'
);

-- Promote pending and staff to facility_admin, and remove a pending user from Facility.
select public.system_set_facility_user_role(:fac_a, :'pending_a', 'promote_admin');
select public.system_set_facility_user_role(:fac_a, :'staff_a', 'promote_admin');
select public.system_set_facility_user_role(:fac_a, :'fadmin_a', 'remove_pending');

select pg_temp.act_as_owner();
select pg_temp.assert_eq((select role::text from public.profiles where id = :'pending_a'), 'facility_admin'::text, 'pending promoted to facility_admin');
select pg_temp.assert_eq((select role::text from public.profiles where id = :'staff_a'), 'facility_admin'::text, 'staff promoted to facility_admin');
select pg_temp.assert_rows(
  format('select role::text, facility_id from public.profiles where id = %L', :'fadmin_a'),
  $$ select 'pending'::text, null::bigint $$,
  'removed pending user keeps pending role with null facility_id'
);
select pg_temp.assert(exists (select 1 from auth.users where id = :'fadmin_a'), 'removed pending user auth.users record is preserved');

-- 4. System admins and unassigned pending users: list, promote, demote, self/last guards, and delete.
-- Temporarily move any seeded system_admin out of system_admin/unassigned-pending inside this rolled-back
-- transaction so global last-admin and list-contents assertions stay deterministic against seed.sql.
update public.profiles
set role = 'staff', facility_id = pg_temp.default_facility_id()
where role = 'system_admin' and id <> :'sys1';

select pg_temp.act_as(:'sys1');
select pg_temp.assert_rows(
  'select id, role::text from public.system_list_admins_and_unassigned()',
  format($$
    select %L::uuid, 'system_admin'::text union all
    select %L::uuid, 'pending'::text union all
    select %L::uuid, 'pending'::text union all
    select %L::uuid, 'pending'::text union all
    select %L::uuid, 'pending'::text
  $$, :'sys1', :'fadmin_a', :'pending_none', :'pending_none_2', :'pending_doomed'),
  'system_list_admins_and_unassigned lists system_admins and unassigned pending users only'
);

-- Only 1 global system_admin exists: demoting sys1 raises P0001 (last system_admin).
select pg_temp.assert_raises(
  format('select public.system_set_system_admin_role(%L, false)', :'sys1'),
  'last global system_admin cannot be demoted (P0001)',
  'P0001'
);

-- Cannot promote Facility-attached user or staff to system_admin.
select pg_temp.assert_raises(format('select public.system_set_system_admin_role(%L, true)', :'pending_b'), 'Facility-attached pending cannot become system_admin', '55000');
select pg_temp.assert_raises(format('select public.system_set_system_admin_role(%L, true)', :'staff_a'), 'staff cannot become system_admin', '55000');
select pg_temp.assert_raises(format('select public.system_set_system_admin_role(%L, true)', gen_random_uuid()), 'missing user returns P0002', 'P0002');

-- Promote pending_none to system_admin. Now 2 system_admins exist (sys1, pending_none).
select public.system_set_system_admin_role(:'pending_none', true);
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select role::text, facility_id from public.profiles where id = %L', :'pending_none'),
  $$ select 'system_admin'::text, null::bigint $$,
  'unassigned pending promoted to system_admin with null facility_id'
);

-- With 2 system_admins, self-demotion raises 42501, and demoting the other succeeds.
select pg_temp.act_as(:'sys1');
select pg_temp.assert_raises(
  format('select public.system_set_system_admin_role(%L, false)', :'sys1'),
  'system_admin cannot demote themselves even when another system_admin exists (42501)',
  '42501'
);
select public.system_set_system_admin_role(:'pending_none', false);
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select role::text, facility_id from public.profiles where id = %L', :'pending_none'),
  $$ select 'pending'::text, null::bigint $$,
  'demoted system_admin returns to unassigned pending'
);
select pg_temp.assert(exists (select 1 from auth.users where id = :'pending_none'), 'demoted system_admin keeps auth account');

-- Trigger guard keep_one_system_admin(): blocks authenticated last-admin / self-demotion even outside RPC, while owner/service_role bypasses.
select pg_temp.act_as_owner();
create function pg_temp.probe_update_role(p_id uuid, p_role public.app_role)
returns void language plpgsql security definer as $$
begin
  update public.profiles set role = p_role where id = p_id;
end;
$$;
create function pg_temp.probe_delete_profile(p_id uuid)
returns void language plpgsql security definer as $$
begin
  delete from public.profiles where id = p_id;
end;
$$;

select pg_temp.act_as(:'sys1');
select pg_temp.assert_raises(format('select pg_temp.probe_update_role(%L, ''pending'')', :'sys1'), 'trigger blocks demoting last system_admin (P0001)', 'P0001');
select pg_temp.assert_raises(format('select pg_temp.probe_delete_profile(%L)', :'sys1'), 'trigger blocks deleting last system_admin (P0001)', 'P0001');

select public.system_set_system_admin_role(:'pending_none', true);
select pg_temp.assert_raises(format('select pg_temp.probe_update_role(%L, ''pending'')', :'sys1'), 'trigger blocks authenticated self-demotion even with 2 system_admins (42501)', '42501');
select pg_temp.probe_update_role(:'pending_none', 'pending');

select pg_temp.act_as_service_role();
update public.profiles set role = 'pending' where id = :'sys1';
update public.profiles set role = 'system_admin', facility_id = null where id = :'sys1';

-- Delete unassigned pending user: erases auth.users & profiles; refuses Facility-attached / non-pending.
select pg_temp.act_as(:'sys1');
select pg_temp.assert_raises(format('select public.system_delete_unassigned_pending_user(%L)', :'pending_b'), 'cannot delete Facility-attached pending user', '55000');
select pg_temp.assert_raises(format('select public.system_delete_unassigned_pending_user(%L)', :'staff_a'), 'cannot delete staff user', '55000');
select pg_temp.assert_raises(format('select public.system_delete_unassigned_pending_user(%L)', :'sys1'), 'cannot delete system_admin', '55000');
select pg_temp.assert_raises(format('select public.system_delete_unassigned_pending_user(%L)', gen_random_uuid()), 'missing user returns P0002', 'P0002');

select public.system_delete_unassigned_pending_user(:'pending_doomed');
select pg_temp.assert_raises(format('select public.system_delete_unassigned_pending_user(%L)', :'pending_doomed'), 'deleting already deleted user returns P0002', 'P0002');
select pg_temp.act_as_owner();
select pg_temp.assert(not exists (select 1 from auth.users where id = :'pending_doomed'), 'system_delete_unassigned_pending_user deletes auth.users row');
select pg_temp.assert(not exists (select 1 from public.profiles where id = :'pending_doomed'), 'system_delete_unassigned_pending_user cascades profile');

-- Signing in again with the same Google account starts over as a new unassigned pending User.
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values (gen_random_uuid(), 'test-' || :'pending_doomed' || '@example.test', '{"full_name": "Back again"}', 'authenticated', 'authenticated')
returning id as returned_doomed \gset
select pg_temp.assert_rows(
  format('select role::text, facility_id, full_name from public.profiles where id = %L', :'returned_doomed'),
  $$select 'pending'::text, null::bigint, 'Back again'::text$$,
  'a deleted User who signs in again starts over as a new unassigned pending User');

-- 5. Verify system_admin has ZERO operational Core access or Facility-admin RPC access.
select pg_temp.act_as(:'sys1');
select pg_temp.assert_eq((select count(*) from public.students), 0::bigint, 'system_admin sees 0 students');
select pg_temp.assert_eq((select count(*) from public.groups), 0::bigint, 'system_admin sees 0 groups');
select pg_temp.assert_eq((select count(*) from public.cycles), 0::bigint, 'system_admin sees 0 cycles');
select pg_temp.assert_eq((select count(*) from public.announcements), 0::bigint, 'system_admin sees 0 announcements');
select pg_temp.assert_eq((select count(*) from public.notifications), 0::bigint, 'system_admin sees 0 notifications');
select pg_temp.assert_eq((select count(*) from public.app_settings), 0::bigint, 'system_admin sees 0 app_settings');
select pg_temp.assert_raises($$ insert into public.students (first_name, last_name) values ('No', 'Access') $$, 'system_admin cannot insert students', '42501');
select pg_temp.assert_raises('select public.get_facility_code()', 'system_admin cannot call get_facility_code', '42501');
select pg_temp.assert_raises('select public.regenerate_facility_code()', 'system_admin cannot call regenerate_facility_code', '42501');
select pg_temp.assert_raises(format('select public.remove_pending_user_from_facility(%L)', :'pending_b'), 'system_admin cannot call remove_pending_user_from_facility', '42501');
