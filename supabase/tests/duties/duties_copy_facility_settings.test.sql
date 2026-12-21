-- Duties Module one-time Facility settings copy (#308, parent spec #299):
-- 1. Privilege hygiene & parameter validation for duties_copy_facility_settings().
-- 2. Copies all duty_areas in position order preserving is_default, name, position.
-- 3. Copies active (retired_at is null) duty_types in position order mapped to newly created area_id.
--    Active Reps (no Duty area) are copied too, keeping their kind and order.
-- 4. Never copies retired duty_types, duty_plans, or duty_assignments.
-- 5. Preserves protect_default_duty_area() in target and post-copy independence.

do $body$
declare
  v_fac_src      bigint := pg_temp.create_facility('Duties Copy Src', true);
  v_fac_dst      bigint;
  v_fadmin_src   uuid := pg_temp.create_user('facility_admin', v_fac_src);
  v_staff_src    uuid := pg_temp.create_user('staff', v_fac_src);
  v_sysadmin     uuid := pg_temp.create_user('system_admin', null);
  v_stu_src      bigint := pg_temp.create_student('Ada', 'Duty', true, false, v_fac_src);

  v_area_def_src bigint;
  v_area_kit_src bigint;
  v_dt_active_1  bigint;
  v_dt_active_2  bigint;
  v_dt_retired   bigint;
  v_plan_src     bigint;
  v_area_def_dst bigint;
begin
  -- Rename & move default area to position 2, add custom area at position 1.
  select id into v_area_def_src
  from public.duty_areas
  where facility_id = v_fac_src and is_default;

  update public.duty_areas
  set name = 'Common Halls', position = 2
  where id = v_area_def_src;

  insert into public.duty_areas (facility_id, name, position, is_default)
  values (v_fac_src, 'Kitchen', 1, false)
  returning id into v_area_kit_src;

  insert into public.duty_types (facility_id, area_id, name, code, description, position)
  values (v_fac_src, v_area_kit_src, 'Dishwashing', 'DW', 'Wash after dinner', 1)
  returning id into v_dt_active_1;

  insert into public.duty_types (facility_id, area_id, name, code, description, position)
  values (v_fac_src, v_area_def_src, 'Vacuuming', 'VAC', 'Vacuum main corridor', 1)
  returning id into v_dt_active_2;

  insert into public.duty_types (facility_id, area_id, name, code, description, position, retired_at)
  values (v_fac_src, v_area_kit_src, 'Old Chore', 'OLD', 'No longer used', 2, now())
  returning id into v_dt_retired;

  insert into public.duty_types (facility_id, kind, name, code, description, position)
  values (v_fac_src, 'rep', 'Floor rep', 'FR', 'Keeps the floor in order', 1);

  insert into public.duty_plans (facility_id, status, title)
  values (v_fac_src, 'draft', 'Week 1')
  returning id into v_plan_src;

  insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
  values (v_fac_src, v_plan_src, v_dt_active_1, v_stu_src);

  insert into public.facilities (name, is_active)
  values (pg_temp.unique_name('Duties Copy Dst'), true)
  returning id into v_fac_dst;

  -- 1. Privilege hygiene.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select public.duties_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'anon cannot call duties_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_fadmin_src);
  perform pg_temp.assert_raises(
    format('select public.duties_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'facility_admin cannot call duties_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_staff_src);
  perform pg_temp.assert_raises(
    format('select public.duties_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'staff cannot call duties_copy_facility_settings', '42501'
  );
  perform pg_temp.act_as(v_sysadmin);
  perform pg_temp.assert_raises(
    format('select public.duties_copy_facility_settings(%s, %s)', v_fac_src, v_fac_dst),
    'system_admin cannot call duties_copy_facility_settings', '42501'
  );

  -- 2. Parameter validation & copy execution.
  perform pg_temp.act_as_owner();
  perform pg_temp.assert_raises(
    format('select public.duties_copy_facility_settings(null, %s)', v_fac_dst),
    'null source fails', '22023'
  );
  perform pg_temp.assert_raises(
    format('select public.duties_copy_facility_settings(%s, null)', v_fac_src),
    'null target fails', '22023'
  );

  perform public.duties_copy_facility_settings(v_fac_src, v_fac_dst);

  -- Areas copied in position order with preserved is_default
  perform pg_temp.assert_rows(
    format('select name, position, is_default from public.duty_areas where facility_id = %s order by position, id', v_fac_dst),
    $$
      select 'Kitchen'::text,      1, false union all
      select 'Common Halls'::text, 2, true
    $$,
    'duty_areas copied in order preserving default Duty area role and name'
  );

  -- Active duty_types copied mapped to target areas; retired duty_types excluded
  perform pg_temp.assert_rows(
    format($$
      select ar.name, dt.name, dt.code, dt.description, dt.position
      from public.duty_types dt
      join public.duty_areas ar on ar.id = dt.area_id and ar.facility_id = dt.facility_id
      where dt.facility_id = %s
      order by ar.position, dt.position, dt.id
    $$, v_fac_dst),
    $$
      select 'Kitchen'::text,      'Dishwashing'::text, 'DW'::text,  'Wash after dinner'::text,    1 union all
      select 'Common Halls'::text, 'Vacuuming'::text,   'VAC'::text, 'Vacuum main corridor'::text, 1
    $$,
    'active duty_types copied mapped to newly created areas; retired excluded'
  );

  perform pg_temp.assert_rows(
    format($$
      select dt.kind, dt.name, dt.code, dt.description, dt.position, dt.area_id is null
      from public.duty_types dt
      where dt.facility_id = %s and dt.kind = 'rep'
    $$, v_fac_dst),
    $$ select 'rep'::text, 'Floor rep'::text, 'FR'::text, 'Keeps the floor in order'::text, 1, true $$,
    'Reps copied with their kind and no Duty area'
  );

  -- Zero operational Duties data copied
  perform pg_temp.assert_eq((select count(*)::int from public.duty_plans where facility_id = v_fac_dst), 0, 'duty_plans not copied');
  perform pg_temp.assert_eq((select count(*)::int from public.duty_assignments where facility_id = v_fac_dst), 0, 'duty_assignments not copied');

  -- Default area protection holds in target, and edits in target do not touch source
  select id into v_area_def_dst from public.duty_areas where facility_id = v_fac_dst and is_default;
  perform pg_temp.assert_raises(
    format('update public.duty_areas set is_default = false where id = %s', v_area_def_dst),
    'target default duty area remains protected', '23001'
  );

  update public.duty_types set name = 'Target Dishwashing' where facility_id = v_fac_dst and code = 'DW';
  perform pg_temp.assert_eq(
    (select name from public.duty_types where id = v_dt_active_1),
    'Dishwashing'::text,
    'renaming target duty type does not affect source duty type'
  );
end;
$body$;
