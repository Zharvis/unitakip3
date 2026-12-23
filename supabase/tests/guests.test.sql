-- Guests and Module access (#372, ADR 0021): what a Guest account may be, who may make one or change
-- their Modules, when Module access ends, and the has_module_access() check Modules build on.
-- What a Guest can't read or call: access_by_role.test.sql.

do $body$
declare
  v_fac     bigint := pg_temp.create_facility('Guest Alpha');
  v_fac_b   bigint := pg_temp.create_facility('Guest Beta');
  v_fac_off bigint := pg_temp.create_facility('Guest Inactive', false);
  v_admin   uuid := pg_temp.create_user('facility_admin', v_fac);
  v_admin2  uuid := pg_temp.create_user('facility_admin', v_fac);
  v_admin_b uuid := pg_temp.create_user('facility_admin', v_fac_b);
  v_staff   uuid := pg_temp.create_user('staff', v_fac);
  v_sys     uuid := pg_temp.create_user('system_admin', null);
  v_ada     bigint := pg_temp.create_student('Ada', 'Guest', true, false, v_fac);
  v_student uuid := pg_temp.create_student_account(v_ada);
  v_pending uuid := pg_temp.create_user('pending', v_fac);
  v_other   uuid := pg_temp.create_guest('{laundry}', v_fac);
  v_idle    uuid := pg_temp.create_guest('{}', v_fac);
  v_off     uuid := pg_temp.create_guest('{laundry}', v_fac_off);
  v_guest_b uuid := pg_temp.create_guest('{laundry}', v_fac_b);
  v_gone    uuid := pg_temp.create_guest('{laundry}', v_fac);
  v_who     uuid;
  v_role    public.app_role;
  v_access  constant text := 'select module_id from public.module_access where user_id = %L';
  v_none    constant text := 'select ''''::text where false';
begin
  -- ── A Guest account ──────────────────────────────────────
  perform pg_temp.assert_raises(
    format('update public.profiles set facility_id = null where id = %L', v_other),
    'a Guest must have a Facility', '23514');
  perform pg_temp.assert_raises(
    format('update public.profiles set roll_call_taker = true where id = %L', v_other),
    'a Guest can''t be a Roll call taker', '23514');
  update public.profiles set student_id = v_ada where id = v_idle;
  perform pg_temp.assert(
    (select student_id is null from public.profiles where id = v_idle), 'a Guest is never linked to a Student');
  perform pg_temp.assert_raises(
    format('insert into public.module_access (user_id, facility_id, module_id) values (%L, %s, ''schedules'')', v_idle, v_fac),
    'only Modules that support Guests can be given', '23514');

  -- ── Making someone a Guest ───────────────────────────────
  perform pg_temp.act_as(v_admin);
  perform pg_temp.assert_raises(
    format('update public.profiles set role = ''guest'' where id = %L', v_pending),
    'the role can''t be set past the command', '42501');
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, ''{}'')', v_pending),
    'a new Guest needs a Module', '22023');
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, null)', v_pending),
    'the Modules can''t be left out', '22023');
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, ''{laundry,schedules}'')', v_pending),
    'a Module that doesn''t support Guests is refused', '23514');
  perform pg_temp.assert_eq((select role from public.profiles where id = v_pending), 'pending'::public.app_role,
    'a refused Module leaves the role as it was');
  perform pg_temp.assert_rows(format(v_access, v_pending), v_none, 'and gives no access');

  perform public.set_guest_modules(v_pending, '{laundry,laundry}');
  perform pg_temp.assert_eq((select role from public.profiles where id = v_pending), 'guest'::public.app_role,
    'a Facility admin makes a pending User a Guest');
  perform pg_temp.assert_rows(format(v_access, v_pending), 'select ''laundry''::text', 'with the Modules given');

  -- An existing Guest's last Module can go, and come back.
  perform public.set_guest_modules(v_pending, '{}');
  perform pg_temp.assert_rows(format(v_access, v_pending), v_none, 'the last Module can be cleared');
  perform pg_temp.assert_eq((select role from public.profiles where id = v_pending), 'guest'::public.app_role,
    'and the User stays a Guest');
  perform public.set_guest_modules(v_pending, '{laundry}');
  perform pg_temp.assert_rows(format(v_access, v_pending), 'select ''laundry''::text', 'and given back');

  -- Undo brings back a Guest who had no Modules; only when asked for by name.
  update public.profiles set role = 'pending' where id = v_pending;
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, ''{}'', p_restore => false)', v_pending),
    'approval still needs a Module', '22023');
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, ''{}'', p_restore => null)', v_pending),
    'an unclear restore is no restore', '22023');
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, null, p_restore => true)', v_pending),
    'a restore can''t leave the Modules out', '22023');
  perform public.set_guest_modules(v_pending, '{}', p_restore => true);
  perform pg_temp.assert_eq((select role from public.profiles where id = v_pending), 'guest'::public.app_role,
    'a restore makes them a Guest again');
  perform pg_temp.assert_rows(format(v_access, v_pending), v_none, 'without Modules, as before');
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, ''{}'', p_restore => true)', v_guest_b),
    'a restore doesn''t reach another Facility', 'P0002');
  perform public.set_guest_modules(v_pending, '{laundry}');

  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, ''{laundry}'')', v_admin),
    'an admin can''t give up their own role this way', '42501');
  perform pg_temp.assert_raises(
    format('select public.set_guest_modules(%L, ''{laundry}'')', v_guest_b),
    'a Guest of another Facility is out of reach', 'P0002');

  -- A Student account that becomes a Guest loses its Student link.
  perform public.set_guest_modules(v_student, '{laundry}');
  perform pg_temp.assert((select student_id is null from public.profiles where id = v_student),
    'a Student account turned Guest is unlinked');

  -- ── A Guest's name ───────────────────────────────────────
  perform public.set_guest_name(v_other, E'  Ayşe Yılmaz \n');
  perform pg_temp.assert_eq((select full_name from public.profiles where id = v_other), 'Ayşe Yılmaz',
    'a Facility admin corrects a Guest''s name, trimmed');
  perform pg_temp.assert_raises(format('select public.set_guest_name(%L, %L)', v_other, E' \t '),
    'the name can''t be empty', '22023');
  perform pg_temp.assert_raises(format('select public.set_guest_name(%L, null)', v_other),
    'the name can''t be left out', '22023');
  perform pg_temp.assert_raises(format('select public.set_guest_name(%L, ''X'')', v_staff),
    'another role''s name can''t be changed', '55000');
  perform pg_temp.assert_raises(format('select public.set_guest_name(%L, ''X'')', v_guest_b),
    'nor a name in another Facility', 'P0002');
  perform pg_temp.assert_raises(format('update public.profiles set full_name = ''X'' where id = %L', v_staff),
    'nor directly in the table', '42501');

  -- ── Who may do it ────────────────────────────────────────
  foreach v_who in array array[v_staff, v_student, v_other, v_idle, v_sys] loop
    perform pg_temp.act_as(v_who);
    perform pg_temp.assert_raises(format('select public.set_guest_modules(%L, ''{laundry}'')', v_idle),
      'only a Facility admin changes Modules', '42501');
    perform pg_temp.assert_raises(format('select public.set_guest_modules(%L, ''{}'', p_restore => true)', v_idle),
      'nor restores a Guest', '42501');
    perform pg_temp.assert_raises(format('select public.set_guest_name(%L, ''X'')', v_other),
      'only a Facility admin changes a Guest''s name', '42501');
  end loop;
  foreach v_who in array array[v_admin, v_staff, v_other] loop
    perform pg_temp.act_as(v_who);
    perform pg_temp.assert_raises(
      format('insert into public.module_access (user_id, facility_id, module_id) values (%L, %s, ''laundry'')', v_idle, v_fac),
      'nobody inserts Module access directly', '42501');
    perform pg_temp.assert_raises(format('update public.module_access set user_id = %L', v_idle),
      'nobody updates Module access directly', '42501');
    perform pg_temp.assert_raises('delete from public.module_access', 'nobody deletes Module access directly', '42501');
  end loop;

  -- ── Who reads it ─────────────────────────────────────────
  perform pg_temp.act_as(v_admin2);
  perform pg_temp.assert_rows('select user_id from public.module_access',
    format('select unnest(array[%L, %L, %L, %L]::uuid[])', v_pending, v_student, v_other, v_gone),
    'a Facility admin reads the Module access of their own Facility');
  perform pg_temp.act_as(v_other);
  perform pg_temp.assert_rows('select user_id from public.module_access', format('select %L::uuid', v_other),
    'a Guest reads their own');
  perform pg_temp.act_as(v_staff);
  perform pg_temp.assert_rows('select user_id from public.module_access', 'select null::uuid where false',
    'staff read none');

  -- ── has_module_access() ──────────────────────────────────
  perform pg_temp.act_as(v_other);
  perform pg_temp.assert(public.has_module_access('laundry'), 'a Guest with the Module has access');
  perform pg_temp.assert(not public.has_module_access('schedules'), 'but not to another Module');
  perform pg_temp.assert(not public.has_module_access(null), 'nor to none in particular');
  foreach v_who in array array[v_idle, v_off, v_admin, v_staff, v_sys] loop
    perform pg_temp.act_as(v_who);
    perform pg_temp.assert(public.has_module_access('laundry') is false,
      'no access without the Module, in an inactive Facility or in another role');
  end loop;

  -- ── When Module access ends ──────────────────────────────
  foreach v_role in array array['pending', 'staff', 'facility_admin', 'student']::public.app_role[] loop
    perform pg_temp.act_as(v_admin);
    perform public.set_guest_modules(v_pending, '{laundry}');
    update public.profiles set role = v_role where id = v_pending;
    perform pg_temp.act_as_owner();
    perform pg_temp.assert_rows(format(v_access, v_pending), v_none, 'becoming ' || v_role || ' ends Module access');
  end loop;
  update public.profiles set facility_id = v_fac_b where id = v_other;
  perform pg_temp.assert_rows(format(v_access, v_other), v_none, 'moving to another Facility ends Module access');
  delete from auth.users where id = v_gone;
  perform pg_temp.assert_rows(format(v_access, v_gone), v_none, 'deleting the User deletes their Module access');

  -- ── A System admin sees Guests in a Facility's Users list, before those still waiting ──
  perform pg_temp.create_user('pending', v_fac);
  perform pg_temp.act_as(v_sys);
  perform pg_temp.assert_eq(
    (select array_agg(role::text order by first) from (
      select role, min(n) as first
      from public.system_list_facility_users(v_fac) with ordinality u(id, full_name, email, role, n) group by role) r),
    array['facility_admin', 'staff', 'student', 'guest', 'pending'],
    'Guests are listed after Student accounts and before pending Users');
end;
$body$;
