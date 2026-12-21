-- ─────────────────────────────────────────────────────────────
-- Reps (#366, ADR 0020): a Duty type is created as a Duty or as a Rep ("Başkan"), a standing
-- responsibility with no Duty area.
--
-- 1. public.duty_types.kind: 'duty' (default) or 'rep', fixed after insert (trigger, 55000).
--    Existing rows read as 'duty' through the column default; no row is rewritten.
-- 2. area_id becomes nullable, with a check that it is null exactly when the kind is 'rep'.
--    Codes stay unique per Facility across both kinds (duty_types_code_ci_idx, unchanged).
-- 3. set_default_duty_area() fills the default Duty area only for Duties.
-- 4. move_duty_type() reorders a Rep among the Facility's Reps (position, name, id).
-- 5. delete_duty_area() is unchanged: it only moves the area's own Duty types, so Reps stay put.
-- 6. duties_copy_facility_settings() also copies active Reps, keeping kind and order.
-- 7. duty_plan_student_sets() and retire_duty_type() left-join the Duty area so Reps stay in the
--    per-Student snapshots, ordered after every Duty area (nulls last).
-- ─────────────────────────────────────────────────────────────

-- 1–2. Kind and the area check.
alter table public.duty_types
  add column kind text not null default 'duty'
    constraint duty_types_kind_check check (kind in ('duty', 'rep'));

alter table public.duty_types
  alter column area_id drop not null;

alter table public.duty_types
  add constraint duty_types_area_kind_check check ((kind = 'rep') = (area_id is null));

comment on column public.duty_types.kind is
  'Duties: duty (a rotating chore in a Duty area) or rep (a standing responsibility with no Duty area). Fixed after insert.';

create function public.duty_types_fix_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind is distinct from old.kind then
    raise exception 'A Duty type cannot switch between Duty and Rep.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
  return new;
end;
$$;

revoke execute on function public.duty_types_fix_kind() from public, anon, authenticated;

create trigger duty_types_fix_kind
  before update of kind on public.duty_types
  for each row execute function public.duty_types_fix_kind();

-- 3. Only a Duty falls back to the default Duty area.
create or replace function public.set_default_duty_area()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.area_id is null and new.kind = 'duty' then
    select id into new.area_id
    from public.duty_areas
    where facility_id = new.facility_id
      and is_default;
  end if;
  return new;
end;
$$;

-- 4. A Duty moves within its Duty area, a Rep among Reps.
create or replace function public.move_duty_type(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_kind        text;
  v_area_id     bigint;
  v_ids         bigint[];
  v_pos         int;
  v_other       int;
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can reorder Duty types.'
      using errcode = 'insufficient_privilege';
  end if;

  select kind, area_id into v_kind, v_area_id
  from public.duty_types
  where id = p_id and facility_id = v_facility_id;

  if v_kind is null then
    raise exception 'No Duty type with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  perform 1
  from public.duty_types
  where facility_id = v_facility_id
    and kind = v_kind
    and area_id is not distinct from v_area_id
  for update;

  select array_agg(id order by position, name, id)
  into v_ids
  from public.duty_types
  where facility_id = v_facility_id
    and kind = v_kind
    and area_id is not distinct from v_area_id;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Duty type with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  if v_other < 1 or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.duty_types d
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where d.id = o.id
    and d.facility_id = v_facility_id
    and d.position is distinct from o.pos;

  return true;
end;
$$;

-- 6. Copying Facility settings carries Reps.
create or replace function public.duties_copy_facility_settings(p_source_facility_id bigint, p_target_facility_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_area        record;
  v_new_area_id bigint;
begin
  if p_source_facility_id is null or p_target_facility_id is null then
    raise exception 'Source and target facility ids are required.'
      using errcode = 'invalid_parameter_value';
  end if;

  for v_area in
    select a.id, a.name, a.position, a.is_default
    from public.duty_areas a
    where a.facility_id = p_source_facility_id
    order by a.position, a.name, a.id
  loop
    insert into public.duty_areas (facility_id, name, position, is_default)
    values (p_target_facility_id, v_area.name, v_area.position, v_area.is_default)
    returning id into v_new_area_id;

    insert into public.duty_types (facility_id, kind, area_id, name, code, description, position)
    select p_target_facility_id, 'duty', v_new_area_id, dt.name, dt.code, dt.description, dt.position
    from public.duty_types dt
    where dt.facility_id = p_source_facility_id
      and dt.kind = 'duty'
      and dt.area_id = v_area.id
      and dt.retired_at is null
    order by dt.position, dt.name, dt.id;
  end loop;

  insert into public.duty_types (facility_id, kind, area_id, name, code, description, position)
  select p_target_facility_id, 'rep', null, dt.name, dt.code, dt.description, dt.position
  from public.duty_types dt
  where dt.facility_id = p_source_facility_id
    and dt.kind = 'rep'
    and dt.retired_at is null
  order by dt.position, dt.name, dt.id;

  perform public.duties_seed_facility(p_target_facility_id);
end;
$$;

-- 7. Per-Student snapshots keep Reps, after every Duty area.
create or replace function public.duty_plan_student_sets(p_plan_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(s.snapshot order by s.student_id), '[]'::jsonb)
  from (
    select
      da.student_id,
      jsonb_build_object(
        'student_id', da.student_id,
        'duty_type_ids', to_jsonb(array_agg(da.duty_type_id order by ar.position nulls last, ar.name, ar.id, dt.position, dt.name, dt.id)),
        'duty_names', to_jsonb(array_agg(dt.name order by ar.position nulls last, ar.name, ar.id, dt.position, dt.name, dt.id))
      ) as snapshot
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id
    left join public.duty_areas ar on ar.id = dt.area_id
    where da.duty_plan_id = p_plan_id
    group by da.student_id
  ) s;
$$;

create or replace function public.retire_duty_type(p_id bigint, p_retired boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id       bigint := public.current_facility_id();
  v_active_plan_id    bigint;
  v_draft_plan_id     bigint;
  v_active_cleared    int := 0;
  v_draft_cleared     int := 0;
  v_planned_cleared   int := 0;
  v_removed_students  bigint[] := '{}'::bigint[];
  v_affected_students jsonb := '[]'::jsonb;
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can retire or restore Duty types.'
      using errcode = 'insufficient_privilege';
  end if;

  update public.duty_types
  set retired_at = case when p_retired then coalesce(retired_at, now()) else null end
  where id = p_id and facility_id = v_facility_id;

  if not found then
    raise exception 'No Duty type with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  if p_retired then
    select id into v_active_plan_id
    from public.duty_plans
    where facility_id = v_facility_id and status = 'active'
    for update;

    select id into v_draft_plan_id
    from public.duty_plans
    where facility_id = v_facility_id and status = 'draft'
    for update;

    perform set_config('duties.privileged_op', 'retire', true);

    if v_draft_plan_id is not null then
      delete from public.duty_assignments
      where duty_plan_id = v_draft_plan_id
        and facility_id = v_facility_id
        and duty_type_id = p_id;
      get diagnostics v_draft_cleared = row_count;
    end if;

    perform 1
    from public.duty_plans
    where facility_id = v_facility_id and status = 'planned'
    for update;

    delete from public.duty_assignments da
    using public.duty_plans p
    where p.id = da.duty_plan_id
      and p.facility_id = v_facility_id
      and p.status = 'planned'
      and da.facility_id = v_facility_id
      and da.duty_type_id = p_id;
    get diagnostics v_planned_cleared = row_count;

    if v_active_plan_id is not null then
      with deleted as (
        delete from public.duty_assignments
        where duty_plan_id = v_active_plan_id
          and facility_id = v_facility_id
          and duty_type_id = p_id
        returning student_id
      )
      select coalesce(array_agg(student_id order by student_id), '{}'::bigint[])
      into v_removed_students
      from deleted;

      v_active_cleared := cardinality(v_removed_students);

      if v_active_cleared > 0 then
        with remaining as (
          select
            da.student_id,
            array_agg(da.duty_type_id order by ar.position nulls last, ar.name, ar.id, dt.position, dt.name, dt.id) as duty_type_ids,
            array_agg(dt.name order by ar.position nulls last, ar.name, ar.id, dt.position, dt.name, dt.id) as duty_names
          from public.duty_assignments da
          join public.duty_types dt on dt.id = da.duty_type_id and dt.facility_id = v_facility_id
          left join public.duty_areas ar on ar.id = dt.area_id and ar.facility_id = v_facility_id
          where da.duty_plan_id = v_active_plan_id
            and da.facility_id = v_facility_id
            and da.student_id = any(v_removed_students)
          group by da.student_id
        )
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'student_id', s.id,
              'duty_type_ids', to_jsonb(coalesce(r.duty_type_ids, '{}'::bigint[])),
              'duty_names', to_jsonb(coalesce(r.duty_names, '{}'::text[]))
            )
            order by s.id
          ),
          '[]'::jsonb
        )
        into v_affected_students
        from public.students s
        left join remaining r on r.student_id = s.id
        where s.id = any(v_removed_students)
          and s.facility_id = v_facility_id
          and s.is_active;
      end if;
    end if;

    perform set_config('duties.privileged_op', '', true);
  end if;

  return jsonb_build_object(
    'active_cleared', v_active_cleared,
    'draft_cleared', v_draft_cleared,
    'planned_cleared', v_planned_cleared,
    'affected_students', v_affected_students
  );
end;
$$;
