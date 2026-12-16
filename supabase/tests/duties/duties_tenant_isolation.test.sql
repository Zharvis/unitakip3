-- Duties Module tenant isolation (#304, ADR 0017):
-- 1. Backfill & duties_seed_facility(p_facility_id): privilege hygiene, idempotency, default area.
-- 2. facility_id immutability on duty_areas, duty_types, duty_plans, and duty_assignments.
-- 3. Per-Facility uniqueness (area name, default area, type name & code including retired,
--    at-most-one draft and at-most-one active plan) and same-Facility FK integrity.
-- 4. Two-Facility RLS & RPC isolation across every Duties table and RPC (including my_duties()
--    and duty_plan_overview()).
-- 5. facility_admin parity, system_admin total denial, and inactive-Facility blocking.

do $body$
declare
  v_default_fac    bigint := pg_temp.default_facility_id();
  v_fac_a          bigint := pg_temp.create_facility('Duties Alpha', true);
  v_fac_b          bigint := pg_temp.create_facility('Duties Beta', true);
  v_fac_inactive   bigint := pg_temp.create_facility('Duties Inactive', false);

  v_fadmin_a       uuid := pg_temp.create_user('facility_admin', v_fac_a);
  v_staff_a        uuid := pg_temp.create_user('staff', v_fac_a);
  v_fadmin_b       uuid := pg_temp.create_user('facility_admin', v_fac_b);
  v_staff_b        uuid := pg_temp.create_user('staff', v_fac_b);
  v_fadmin_inact   uuid := pg_temp.create_user('facility_admin', v_fac_inactive);
  v_staff_inact    uuid := pg_temp.create_user('staff', v_fac_inactive);
  v_sysadmin       uuid := pg_temp.create_user('system_admin', null);

  v_stu_a1         bigint := pg_temp.create_student('Ada', 'Alpha', true, false, v_fac_a);
  v_stu_a2         bigint := pg_temp.create_student('Ben', 'Alpha', true, false, v_fac_a);
  v_stu_a_inact    bigint := pg_temp.create_student('Inact', 'Alpha', false, false, v_fac_a);
  v_stu_b1         bigint := pg_temp.create_student('Cem', 'Beta', true, false, v_fac_b);
  v_stu_inact_fac  bigint := pg_temp.create_student('Dan', 'InactFac', true, false, v_fac_inactive);

  v_u_stu_a1       uuid := pg_temp.create_student_account(v_stu_a1);
  v_u_stu_b1       uuid := pg_temp.create_student_account(v_stu_b1);
  v_u_stu_inact    uuid := pg_temp.create_student_account(v_stu_inact_fac);

  v_def_area_a     bigint;
  v_def_area_b     bigint;
  v_area_a         bigint;
  v_area_b         bigint;
  v_area_inact     bigint;

  v_dt_a1          bigint;
  v_dt_a2          bigint;
  v_dt_a_ret       bigint;
  v_dt_b1          bigint;
  v_dt_b2          bigint;
  v_dt_inact       bigint;

  v_draft_a        bigint;
  v_draft_b        bigint;
  v_active_a       bigint;
  v_active_b       bigint;
  v_past_a         bigint;
  v_archived_a     bigint;
  v_past_b         bigint;
  v_updated_at     timestamptz;
  v_count          int;
  v_res            jsonb;
begin
  -- ── 1. Backfill & duties_seed_facility() privilege hygiene + idempotency ──
  perform pg_temp.assert(
    not exists (select 1 from public.duty_areas where facility_id is null)
    and not exists (select 1 from public.duty_types where facility_id is null)
    and not exists (select 1 from public.duty_plans where facility_id is null)
    and not exists (select 1 from public.duty_assignments where facility_id is null),
    'all existing Duties rows have non-null facility_id'
  );
  perform pg_temp.assert(
    exists (select 1 from public.duty_areas where facility_id = v_default_fac and is_default),
    'initial Facility retains its seeded default Duty area'
  );

  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select public.duties_seed_facility(%s)', v_fac_a),
    'anon cannot call duties_seed_facility', '42501');

  perform pg_temp.act_as(v_fadmin_a);
  perform pg_temp.assert_raises(
    format('select public.duties_seed_facility(%s)', v_fac_a),
    'facility_admin cannot call duties_seed_facility', '42501');

  perform pg_temp.act_as(v_sysadmin);
  perform pg_temp.assert_raises(
    format('select public.duties_seed_facility(%s)', v_fac_a),
    'system_admin cannot call duties_seed_facility', '42501');

  perform pg_temp.act_as_owner();
  perform public.duties_seed_facility(v_fac_a);
  perform public.duties_seed_facility(v_fac_b);
  perform public.duties_seed_facility(v_fac_inactive);

  select id into v_def_area_a from public.duty_areas where facility_id = v_fac_a and is_default;
  select id into v_def_area_b from public.duty_areas where facility_id = v_fac_b and is_default;
  select id into v_area_inact from public.duty_areas where facility_id = v_fac_inactive and is_default;

  perform pg_temp.assert(
    v_def_area_a is not null and v_def_area_b is not null and v_area_inact is not null
    and v_def_area_a <> v_def_area_b,
    'each Facility gets its own protected default Duty area'
  );

  -- Idempotency even after renaming the default Duty area.
  update public.duty_areas set name = 'Main Area A' where id = v_def_area_a;
  perform public.duties_seed_facility(v_fac_a);
  perform pg_temp.assert_eq(
    (select count(*)::int from public.duty_areas where facility_id = v_fac_a and is_default),
    1,
    'duties_seed_facility is idempotent after default area rename'
  );
  update public.duty_areas set name = 'General' where id = v_def_area_a;

  -- ── 2. Per-Facility uniqueness & default area assignment ──
  perform pg_temp.act_as(v_fadmin_a);
  insert into public.duty_areas (name, position) values ('Kitchen', 2) returning id into v_area_a;
  perform pg_temp.assert_raises(
    $$ insert into public.duty_areas (name, position) values ('  KITCHEN  ', 3) $$,
    'duplicate area name in same Facility fails', '23505');
  perform pg_temp.assert_raises(
    $$ insert into public.duty_areas (name, is_default, position) values ('Second Default', true, 4) $$,
    'second default area in same Facility fails', '23505');

  -- Facility B can create the exact same area name 'Kitchen'.
  perform pg_temp.act_as(v_fadmin_b);
  insert into public.duty_areas (name, position) values ('Kitchen', 2) returning id into v_area_b;

  -- Duty type without explicit area_id lands in its OWN Facility's default area.
  perform pg_temp.act_as(v_fadmin_a);
  insert into public.duty_types (name, code, position) values ('Breakfast', 'BRK', 1) returning id into v_dt_a1;
  perform pg_temp.assert_eq(
    (select area_id from public.duty_types where id = v_dt_a1),
    v_def_area_a,
    'duty_type without area_id defaults to caller Facility default area'
  );
  insert into public.duty_types (name, code, area_id, position) values ('Dishwasher', 'DW', v_area_a, 1)
    returning id into v_dt_a2;
  insert into public.duty_types (name, code, area_id, position, retired_at)
    values ('Old Stove', 'OLD', v_area_a, 2, now())
    returning id into v_dt_a_ret;

  -- Duplicate type name or code (even against retired) in SAME Facility fails.
  perform pg_temp.assert_raises(
    $$ insert into public.duty_types (name, code, position) values ('  breakfast ', 'X1', 2) $$,
    'duplicate duty_type name in same Facility fails', '23505');
  perform pg_temp.assert_raises(
    $$ insert into public.duty_types (name, code, position) values ('Unique Name', 'brk', 2) $$,
    'duplicate active duty_type code in same Facility fails', '23514');
  perform pg_temp.assert_raises(
    $$ insert into public.duty_types (name, code, position) values ('Unique Name', 'OLD', 2) $$,
    'duplicate retired duty_type code in same Facility fails', '23505');

  -- Facility B can reuse the exact same Duty type name and short code ('Breakfast', 'BRK', 'OLD').
  perform pg_temp.act_as(v_fadmin_b);
  insert into public.duty_types (name, code, area_id, position) values ('Breakfast', 'BRK', v_area_b, 1)
    returning id into v_dt_b1;
  insert into public.duty_types (name, code, position) values ('Recycled', 'OLD', 1)
    returning id into v_dt_b2;

  perform pg_temp.act_as_owner();
  insert into public.duty_types (facility_id, name, code, area_id, position)
  values (v_fac_inactive, 'Inactive Fac Duty', 'IFD', v_area_inact, 1)
  returning id into v_dt_inact;

  -- ── 3. Cross-Facility FK integrity & facility_id immutability ──
  perform pg_temp.assert_raises(
    format('insert into public.duty_types (facility_id, name, code, area_id, position) values (%s, ''Cross Area'', ''CA'', %s, 1)',
      v_fac_a, v_area_b),
    'duty_types rejects area_id from another Facility', '23503');

  -- Simultaneous drafts & active plans in Facility A and Facility B.
  perform pg_temp.act_as(v_staff_a);
  v_draft_a := public.create_duty_plan_draft(null, 'Draft Alpha');
  perform pg_temp.assert_raises(
    $$ select public.create_duty_plan_draft(null, 'Second Draft Alpha') $$,
    'second draft in same Facility fails', '23505');

  perform pg_temp.act_as(v_staff_b);
  v_draft_b := public.create_duty_plan_draft(null, 'Draft Beta');

  perform pg_temp.act_as_owner();
  -- Cross-Facility links in duty_assignments are rejected by composite FKs.
  perform pg_temp.assert_raises(
    format('insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id) values (%s, %s, %s, %s)',
      v_fac_a, v_draft_b, v_dt_a1, v_stu_a1),
    'duty_assignments rejects duty_plan_id from another Facility', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id) values (%s, %s, %s, %s)',
      v_fac_a, v_draft_a, v_dt_b1, v_stu_a1),
    'duty_assignments rejects duty_type_id from another Facility', '23503');
  perform pg_temp.assert_raises(
    format('insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id) values (%s, %s, %s, %s)',
      v_fac_a, v_draft_a, v_dt_a1, v_stu_b1),
    'duty_assignments rejects student_id from another Facility', '23503');

  -- Add valid assignments in both drafts and publish both simultaneously.
  perform pg_temp.act_as(v_staff_a);
  perform public.set_draft_student_duties(v_draft_a, v_stu_a1, array[v_dt_a1, v_dt_a2]);
  perform public.set_draft_student_duties(v_draft_a, v_stu_a2, array[v_dt_a2]);
  v_res := public.publish_duty_plan_draft();
  v_active_a := (v_res ->> 'plan_id')::bigint;

  perform pg_temp.act_as(v_staff_b);
  perform public.set_draft_student_duties(v_draft_b, v_stu_b1, array[v_dt_b1]);
  v_res := public.publish_duty_plan_draft();
  v_active_b := (v_res ->> 'plan_id')::bigint;

  perform pg_temp.assert(
    v_active_a <> v_active_b,
    'Facility A and Facility B each hold an independent active Duty plan simultaneously'
  );

  -- facility_id immutability on all 4 Duties tables (including draft & active plans).
  perform pg_temp.act_as_owner();
  perform pg_temp.assert_raises(
    format('update public.duty_areas set facility_id = %s where id = %s', v_fac_b, v_area_a),
    'duty_areas.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.duty_types set facility_id = %s where id = %s', v_fac_b, v_dt_a1),
    'duty_types.facility_id is immutable', '23514');
  perform pg_temp.assert_raises(
    format('update public.duty_plans set facility_id = %s where id = %s', v_fac_b, v_active_a),
    'duty_plans.facility_id is immutable on active plan', '23514');
  perform pg_temp.assert_raises(
    format('update public.duty_assignments set facility_id = %s where duty_plan_id = %s', v_fac_b, v_active_a),
    'duty_assignments.facility_id is immutable', '23514');

  -- ── 4. Two-Facility RLS & RPC isolation ──
  -- Record a past round in Facility A (dated before Facility A's active plan, independent of Facility B).
  perform pg_temp.act_as(v_staff_a);
  v_past_a := public.record_duty_plan_past_round(
    'Past Alpha 1',
    now() - interval '7 days',
    jsonb_build_array(jsonb_build_object('student_id', v_stu_a1, 'duty_type_id', v_dt_a1))
  );

  -- Create a new draft in Facility A to verify draft RLS and setters too.
  v_draft_a := public.create_duty_plan_draft(v_active_a, 'Next Alpha');

  -- Staff A sees ONLY Facility A rows in all 4 tables.
  perform pg_temp.assert_eq(
    (select count(*)::int from public.duty_areas where id in (v_area_a, v_area_b, v_area_inact)),
    1, 'staff A sees only Facility A duty_areas');
  perform pg_temp.assert_eq(
    (select count(*)::int from public.duty_types where id in (v_dt_a1, v_dt_b1, v_dt_inact)),
    1, 'staff A sees only Facility A duty_types');
  perform pg_temp.assert_eq(
    (select count(*)::int from public.duty_plans where id in (v_active_a, v_active_b, v_draft_a, v_past_a)),
    3, 'staff A sees only Facility A duty_plans');
  perform pg_temp.assert_eq(
    (select count(*)::int from public.duty_assignments where duty_plan_id = v_active_b),
    0, 'staff A sees 0 Facility B duty_assignments');

  -- Cross-Facility RPC rejections for Facility A facility_admin & staff.
  perform pg_temp.act_as(v_fadmin_a);
  update public.duty_areas set name = 'Tampered' where id = v_area_b;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'facility_admin A cannot update Facility B duty_area');

  perform pg_temp.assert_raises(format('select public.move_duty_area(%s, true)', v_area_b),
    'move_duty_area rejects Facility B area', '22023');
  perform pg_temp.assert_raises(format('select public.delete_duty_area(%s)', v_area_b),
    'delete_duty_area rejects Facility B area', '22023');
  perform pg_temp.assert_raises(format('select public.move_duty_type(%s, true)', v_dt_b1),
    'move_duty_type rejects Facility B duty_type', '22023');
  perform pg_temp.assert_raises(format('select public.retire_duty_type(%s, true)', v_dt_b1),
    'retire_duty_type rejects Facility B duty_type', '22023');

  delete from public.duty_plans where id = v_draft_a;
  perform pg_temp.assert_raises(format('select public.create_duty_plan_draft(%s, ''Copy B'')', v_active_b),
    'create_duty_plan_draft rejects copying Facility B plan', '22023');

  v_draft_a := public.create_duty_plan_draft(null, 'Cross Test Draft');
  perform pg_temp.assert_raises(
    format('select public.set_draft_student_duties(%s, %s, array[%s]::bigint[])', v_draft_a, v_stu_b1, v_dt_a1),
    'set_draft_student_duties rejects Facility B student', '23503');
  perform pg_temp.assert_raises(
    format('select public.set_draft_student_duties(%s, %s, array[%s]::bigint[])', v_draft_a, v_stu_a1, v_dt_b1),
    'set_draft_student_duties rejects Facility B duty_type', '23503');
  perform pg_temp.assert_raises(
    format('select public.set_draft_student_duties(%s, %s, array[%s]::bigint[])', v_draft_b, v_stu_a1, v_dt_a1),
    'set_draft_student_duties rejects Facility B draft', 'P0002');

  perform pg_temp.assert_raises(
    format(
      'select public.record_duty_plan_past_round(''Cross Past'', now() - interval ''5 days'', jsonb_build_array(jsonb_build_object(''student_id'', %s, ''duty_type_id'', %s)))',
      v_stu_b1, v_dt_a1
    ),
    'record_duty_plan_past_round rejects Facility B student', '23503');
  perform pg_temp.assert_raises(
    format(
      'select public.record_duty_plan_past_round(''Cross Past'', now() - interval ''5 days'', jsonb_build_array(jsonb_build_object(''student_id'', %s, ''duty_type_id'', %s)))',
      v_stu_a1, v_dt_b1
    ),
    'record_duty_plan_past_round rejects Facility B duty_type', '23503');

  perform pg_temp.act_as_owner();
  select updated_at into v_updated_at from public.duty_plans where id = v_active_b;
  perform pg_temp.act_as(v_staff_a);
  perform pg_temp.assert_raises(
    format('select public.edit_published_duty_plan(%s, %L, ''Hack'', null, null)', v_active_b, v_updated_at),
    'edit_published_duty_plan rejects Facility B plan', 'P0002');

  perform pg_temp.act_as_owner();
  select updated_at into v_updated_at from public.duty_plans where id = v_active_a;
  perform pg_temp.act_as(v_staff_a);
  perform pg_temp.assert_raises(
    format(
      'select public.edit_published_duty_plan(%s, %L, null, null, jsonb_build_array(jsonb_build_object(''student_id'', %s, ''duty_type_id'', %s)))',
      v_active_a, v_updated_at, v_stu_b1, v_dt_a1
    ),
    'edit_published_duty_plan rejects adding Facility B student', '23503');

  perform pg_temp.act_as(v_staff_b);
  v_past_b := public.record_duty_plan_past_round(
    'Past Beta 1',
    now() - interval '6 days',
    jsonb_build_array(jsonb_build_object('student_id', v_stu_b1, 'duty_type_id', v_dt_b1))
  );
  perform pg_temp.act_as_owner();
  select updated_at into v_updated_at from public.duty_plans where id = v_past_b;
  perform pg_temp.act_as(v_staff_a);
  perform pg_temp.assert_raises(
    format('select public.delete_archived_duty_plan(%s, %L)', v_past_b, v_updated_at),
    'delete_archived_duty_plan rejects Facility B plan', 'P0002');

  -- Retiring Facility A duty type does not touch Facility B plans.
  perform pg_temp.act_as(v_fadmin_a);
  v_res := public.retire_duty_type(v_dt_a1, true);
  perform pg_temp.assert_eq((v_res ->> 'active_cleared')::int, 1, 'retire clears only Facility A active assignment');
  perform pg_temp.act_as(v_fadmin_b);
  perform pg_temp.assert(
    (select retired_at is null from public.duty_types where id = v_dt_b1)
    and exists (select 1 from public.duty_assignments where duty_plan_id = v_active_b and duty_type_id = v_dt_b1),
    'Facility B duty_type and active assignment stay untouched when Facility A retires its own'
  );
  perform pg_temp.act_as(v_fadmin_a);
  perform public.retire_duty_type(v_dt_a1, false);
  -- Restore v_dt_a1 onto active_a for Student A test.
  perform pg_temp.act_as_owner();
  select updated_at into v_updated_at from public.duty_plans where id = v_active_a;
  perform pg_temp.act_as(v_staff_a);
  perform public.edit_published_duty_plan(
    v_active_a,
    v_updated_at,
    null,
    null,
    jsonb_build_array(
      jsonb_build_object('student_id', v_stu_a1, 'duty_type_id', v_dt_a1),
      jsonb_build_object('student_id', v_stu_a1, 'duty_type_id', v_dt_a2),
      jsonb_build_object('student_id', v_stu_a2, 'duty_type_id', v_dt_a2)
    )
  );

  -- Student my_duties() and duty_plan_overview() strictly isolate per Facility.
  perform pg_temp.act_as(v_u_stu_a1);
  perform pg_temp.assert_rows(
    'select duty_type_id from public.my_duties()',
    format('values (%s::bigint), (%s::bigint)', v_dt_a1, v_dt_a2),
    'Student A my_duties() returns only Facility A duties'
  );
  perform pg_temp.assert_rows(
    'select duty_type_id, plan_id from public.duty_plan_overview()',
    format('values (%s::bigint, %s::bigint), (%s::bigint, %s::bigint)', v_dt_a1, v_active_a, v_dt_a2, v_active_a),
    'Student A duty_plan_overview() returns only Facility A active plan and duty types'
  );

  perform pg_temp.act_as(v_u_stu_b1);
  perform pg_temp.assert_rows(
    'select duty_type_id from public.my_duties()',
    format('values (%s::bigint)', v_dt_b1),
    'Student B my_duties() returns only Facility B duties'
  );
  perform pg_temp.assert_rows(
    'select duty_type_id, plan_id from public.duty_plan_overview()',
    format('values (%s::bigint, %s::bigint), (%s::bigint, %s::bigint)', v_dt_b1, v_active_b, v_dt_b2, v_active_b),
    'Student B duty_plan_overview() returns only Facility B active plan and duty types'
  );

  -- ── 5. system_admin denial & inactive-Facility blocking ──
  for v_count in 1..4 loop
    if v_count = 1 then
      perform pg_temp.act_as(v_sysadmin);
    elsif v_count = 2 then
      perform pg_temp.act_as(v_fadmin_inact);
    elsif v_count = 3 then
      perform pg_temp.act_as(v_staff_inact);
    else
      perform pg_temp.act_as(v_u_stu_inact);
    end if;

    perform pg_temp.assert_eq((select count(*)::int from public.duty_areas), 0, 'denied role sees 0 duty_areas');
    perform pg_temp.assert_eq((select count(*)::int from public.duty_types), 0, 'denied role sees 0 duty_types');
    perform pg_temp.assert_eq((select count(*)::int from public.duty_plans), 0, 'denied role sees 0 duty_plans');
    perform pg_temp.assert_eq((select count(*)::int from public.duty_assignments), 0, 'denied role sees 0 duty_assignments');
    perform pg_temp.assert_eq((select count(*)::int from public.my_duties()), 0, 'denied role gets 0 my_duties');
    perform pg_temp.assert_eq((select count(*)::int from public.duty_plan_overview()), 0, 'denied role gets 0 duty_plan_overview');

    perform pg_temp.assert_raises($$ insert into public.duty_areas (name) values ('Blocked') $$,
      'denied role cannot insert duty_areas', '42501');
    perform pg_temp.assert_raises($$ insert into public.duty_types (name, code) values ('Blocked', 'BLK') $$,
      'denied role cannot insert duty_types', '42501');
    perform pg_temp.assert_raises($$ insert into public.duty_plans (status) values ('draft') $$,
      'denied role cannot insert duty_plans', '42501');
    perform pg_temp.assert_raises(format('select public.move_duty_area(%s, true)', v_area_inact),
      'denied role cannot call move_duty_area', '42501');
    perform pg_temp.assert_raises(format('select public.delete_duty_area(%s)', v_area_inact),
      'denied role cannot call delete_duty_area', '42501');
    perform pg_temp.assert_raises(format('select public.move_duty_type(%s, true)', v_dt_inact),
      'denied role cannot call move_duty_type', '42501');
    perform pg_temp.assert_raises(format('select public.retire_duty_type(%s, true)', v_dt_inact),
      'denied role cannot call retire_duty_type', '42501');
    perform pg_temp.assert_raises($$ select public.create_duty_plan_draft(null, 'Blocked') $$,
      'denied role cannot call create_duty_plan_draft', '42501');
    perform pg_temp.assert_raises(
      format('select public.set_draft_student_duties(%s, %s, array[%s]::bigint[])', v_draft_a, v_stu_inact_fac, v_dt_inact),
      'denied role cannot call set_draft_student_duties', '42501');
    perform pg_temp.assert_raises($$ select public.publish_duty_plan_draft() $$,
      'denied role cannot call publish_duty_plan_draft', '42501');
    perform pg_temp.assert_raises(
      format(
        'select public.record_duty_plan_past_round(''Blocked'', now() - interval ''2 days'', jsonb_build_array(jsonb_build_object(''student_id'', %s, ''duty_type_id'', %s)))',
        v_stu_inact_fac, v_dt_inact
      ),
      'denied role cannot call record_duty_plan_past_round', '42501');
    perform pg_temp.assert_raises(
      format('select public.edit_published_duty_plan(%s, now(), null, null, null)', v_active_a),
      'denied role cannot call edit_published_duty_plan', '42501');
    perform pg_temp.assert_raises(
      format('select public.delete_archived_duty_plan(%s, now())', v_past_a),
      'denied role cannot call delete_archived_duty_plan', '42501');
  end loop;
end $body$;
