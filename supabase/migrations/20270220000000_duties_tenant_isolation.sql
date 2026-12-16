-- ─────────────────────────────────────────────────────────────
-- Duties Module tenant isolation (#304, ADR 0017):
--
-- 1. Add non-null facility_id (backfilled to the initial Facility, defaulting to
--    public.current_facility_id()) and facility_id immutability triggers to all Duties tables:
--    duty_areas, duty_types, duty_plans, and duty_assignments.
-- 2. Scope uniqueness and singletons per facility_id:
--    - duty_areas: name uniqueness and one protected default area (is_default = true) per Facility.
--    - duty_types: name and short-code uniqueness (active + retired) per Facility.
--    - duty_plans: at-most-one draft and at-most-one active plan per Facility, keeping public_id
--      globally unique.
-- 3. Enforce same-Facility composite FKs across duty_types.area_id -> duty_areas,
--    duty_assignments.duty_plan_id -> duty_plans, duty_assignments.duty_type_id -> duty_types,
--    and duty_assignments.student_id -> students.
-- 4. Update all Duties RLS policies, triggers, and RPCs (my_duties, duty_plan_overview,
--    move_duty_area, delete_duty_area, move_duty_type, retire_duty_type, create_duty_plan_draft,
--    set_draft_student_duties, publish_duty_plan_draft, record_duty_plan_past_round,
--    edit_published_duty_plan, delete_archived_duty_plan, lock_duty_plan_round_order) to scope
--    strictly to current_facility_id(), deny system_admin, and block inactive-Facility users.
-- 5. Add internal helper public.duties_seed_facility(p_facility_id bigint) to idempotently seed
--    the protected default Duty area ('General', is_default = true, position = 1) for a Facility.
-- ─────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────────────
-- 1. duty_areas: facility_id, per-Facility uniqueness/default, RLS, duties_seed_facility()
-- ─────────────────────────────────────────────────────────────
alter table public.duty_areas
  add column facility_id bigint references public.facilities (id) on delete restrict;

alter table public.duty_areas disable trigger set_authorship;

update public.duty_areas
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.duty_areas enable trigger set_authorship;

alter table public.duty_areas
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint duty_areas_id_facility_key unique (id, facility_id);

drop index public.duty_areas_name_ci_idx;
create unique index duty_areas_name_ci_idx
  on public.duty_areas (facility_id, lower(btrim(name, E' \t\r\n')));

drop index public.duty_areas_single_default_idx;
create unique index duty_areas_single_default_idx
  on public.duty_areas (facility_id)
  where is_default;

create index duty_areas_facility_position_idx
  on public.duty_areas (facility_id, position, name, id);

create or replace function public.protect_default_duty_area()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if auth.role() = 'service_role' then
      return old;
    end if;
    if old.is_default then
      raise exception 'Cannot delete the default Duty area.'
        using errcode = 'restrict_violation';
    end if;
    return old;
  end if;

  if new.is_default is distinct from old.is_default then
    raise exception 'Cannot change the default Duty area flag.'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.protect_default_duty_area() from public, anon, authenticated;

create trigger duty_areas_prevent_facility_id_update
  before update of facility_id on public.duty_areas
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.duty_areas
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.duty_areas
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- Internal helper: idempotently seeds the protected default Duty area for a newly created Facility (#307).
create function public.duties_seed_facility(p_facility_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null then
    raise exception 'Facility id is required.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1 from public.duty_areas
    where facility_id = p_facility_id and is_default
  ) then
    return;
  end if;

  insert into public.duty_areas (facility_id, name, position, is_default)
  values (p_facility_id, 'General', 1, true)
  on conflict do nothing;
end;
$$;

revoke execute on function public.duties_seed_facility(bigint) from public, anon, authenticated;
grant execute on function public.duties_seed_facility(bigint) to service_role;

-- ─────────────────────────────────────────────────────────────
-- 2. duty_types: facility_id, same-Facility area FK, per-Facility name & code uniqueness, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.duty_types
  add column facility_id bigint references public.facilities (id) on delete restrict;

alter table public.duty_types disable trigger set_authorship;

update public.duty_types dt
set facility_id = a.facility_id
from public.duty_areas a
where a.id = dt.area_id
  and dt.facility_id is null;

alter table public.duty_types enable trigger set_authorship;

alter table public.duty_types
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint duty_types_id_facility_key unique (id, facility_id),
  drop constraint duty_types_area_id_fkey,
  add constraint duty_types_area_facility_fkey
    foreign key (area_id, facility_id)
    references public.duty_areas (id, facility_id);

drop index public.duty_types_name_ci_idx;
create unique index duty_types_name_ci_idx
  on public.duty_types (facility_id, lower(btrim(name, E' \t\r\n')));

drop index public.duty_types_code_ci_idx;
create unique index duty_types_code_ci_idx
  on public.duty_types (facility_id, lower(code));

create index duty_types_facility_area_pos_idx
  on public.duty_types (facility_id, area_id, position, name, id);

create or replace function public.set_default_duty_area()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.area_id is null then
    select id into new.area_id
    from public.duty_areas
    where facility_id = new.facility_id
      and is_default;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_default_duty_area() from public, anon, authenticated;

create trigger duty_types_prevent_facility_id_update
  before update of facility_id on public.duty_types
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.duty_types
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.duty_types
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 3. duty_plans: facility_id, per-Facility draft/active singletons, guard, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.duty_plans
  add column facility_id bigint references public.facilities (id) on delete restrict;

alter table public.duty_plans disable trigger duty_plans_guard;
alter table public.duty_plans disable trigger set_authorship;

update public.duty_plans
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.duty_plans enable trigger duty_plans_guard;
alter table public.duty_plans enable trigger set_authorship;

alter table public.duty_plans
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint duty_plans_id_facility_key unique (id, facility_id);

drop index public.duty_plans_one_draft_idx;
create unique index duty_plans_one_draft_idx
  on public.duty_plans (facility_id)
  where status = 'draft';

drop index public.duty_plans_one_active_idx;
create unique index duty_plans_one_active_idx
  on public.duty_plans (facility_id)
  where status = 'active';

drop index public.duty_plans_status_published_idx;
create index duty_plans_status_published_idx
  on public.duty_plans (facility_id, status, published_at desc, id desc);

create or replace function public.duty_plans_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.facility_id is distinct from old.facility_id then
    raise exception 'facility_id is immutable.' using errcode = 'check_violation';
  end if;

  if auth.role() = 'service_role' or public.duties_privileged_op('publish', tg_relid) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Only draft Duty plans can be created directly.'
        using errcode = 'invalid_parameter_value';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status in ('active', 'archived') then
      -- Allow FK `on delete set null` when a staff profile referenced by authorship/publisher is deleted.
      if new.status = old.status
         and new.title is not distinct from old.title
         and new.published_at is not distinct from old.published_at
         and (new.published_by is not distinct from old.published_by
              or (new.published_by is null and not exists (select 1 from public.profiles where id = old.published_by)))
         and (new.created_by is not distinct from old.created_by
              or (new.created_by is null and not exists (select 1 from public.profiles where id = old.created_by)))
         and (new.updated_by is not distinct from old.updated_by
              or (new.updated_by is null and not exists (select 1 from public.profiles where id = old.updated_by)))
      then
        return new;
      end if;
      raise exception 'Active and archived Duty plans are immutable.'
        using errcode = 'invalid_parameter_value';
    end if;

    if new.status <> 'draft' then
      raise exception 'Use publish_duty_plan_draft() to publish a Duty plan.'
        using errcode = 'invalid_parameter_value';
    end if;
    return new;
  end if;

  -- DELETE
  if old.status in ('active', 'archived') then
    raise exception 'Active and archived Duty plans cannot be deleted.'
      using errcode = 'invalid_parameter_value';
  end if;
  return old;
end;
$$;

create trigger duty_plans_prevent_facility_id_update
  before update of facility_id on public.duty_plans
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.duty_plans
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "staff insert draft" on public.duty_plans
  with check (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
    and status = 'draft'
  );

alter policy "staff update draft" on public.duty_plans
  using (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
    and status = 'draft'
  )
  with check (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
    and status = 'draft'
  );

alter policy "staff delete draft" on public.duty_plans
  using (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
    and status = 'draft'
  );

-- ─────────────────────────────────────────────────────────────
-- 4. duty_assignments: facility_id, same-Facility composite FKs, guard, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.duty_assignments
  add column facility_id bigint references public.facilities (id) on delete restrict;

alter table public.duty_assignments disable trigger duty_assignments_guard;

update public.duty_assignments da
set facility_id = dp.facility_id
from public.duty_plans dp
where dp.id = da.duty_plan_id
  and da.facility_id is null;

alter table public.duty_assignments enable trigger duty_assignments_guard;

alter table public.duty_assignments
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint duty_assignments_duty_plan_id_fkey,
  add constraint duty_assignments_duty_plan_facility_fkey
    foreign key (duty_plan_id, facility_id)
    references public.duty_plans (id, facility_id) on delete cascade,
  drop constraint duty_assignments_duty_type_id_fkey,
  add constraint duty_assignments_duty_type_facility_fkey
    foreign key (duty_type_id, facility_id)
    references public.duty_types (id, facility_id) on delete restrict,
  drop constraint duty_assignments_student_id_fkey,
  add constraint duty_assignments_student_facility_fkey
    foreign key (student_id, facility_id)
    references public.students (id, facility_id) on delete cascade;

create index duty_assignments_facility_idx
  on public.duty_assignments (facility_id);

create or replace function public.duty_assignments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_plan_status public.duty_plan_status;
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();

    -- Duty plan commands (record a past round, edit a published plan) check the Students and Duty
    -- types they add themselves, and may write to archived or active plans.
    if public.duties_privileged_op('publish', tg_relid) then
      return new;
    end if;

    select status into v_plan_status
    from public.duty_plans
    where id = new.duty_plan_id and facility_id = new.facility_id;
    -- Leave unknown or cross-Facility plan/student/duty_type ids to composite foreign-key checks.
    if found and v_plan_status <> 'draft' then
      raise exception 'Assignments can only be added to a draft Duty plan.'
        using errcode = 'invalid_parameter_value';
    end if;

    if exists (
      select 1 from public.students
      where id = new.student_id and facility_id = new.facility_id and not is_active
    ) then
      raise exception 'Only active Students can be assigned to a Duty.'
        using errcode = 'invalid_parameter_value';
    end if;

    if exists (
      select 1 from public.duty_types
      where id = new.duty_type_id and facility_id = new.facility_id and retired_at is not null
    ) then
      raise exception 'Retired Duty types cannot be assigned.'
        using errcode = 'invalid_parameter_value';
    end if;

    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.facility_id is distinct from old.facility_id then
      raise exception 'facility_id is immutable.' using errcode = 'check_violation';
    end if;

    if new.duty_plan_id = old.duty_plan_id
       and new.duty_type_id = old.duty_type_id
       and new.student_id = old.student_id
       and new.created_at = old.created_at
       and new.created_by is null
       and old.created_by is not null
       and not exists (select 1 from public.profiles where id = old.created_by)
    then
      return new;
    end if;
    raise exception 'Duty assignments cannot be updated; add or remove rows instead.'
      using errcode = 'invalid_parameter_value';
  end if;

  -- DELETE
  if auth.role() = 'service_role'
     or public.duties_privileged_op('retire', tg_relid)
     or public.duties_privileged_op('publish', tg_relid) then
    return old;
  end if;

  -- Allow cascade deletes when the parent plan or Student was deleted.
  select status into v_plan_status
  from public.duty_plans
  where id = old.duty_plan_id and facility_id = old.facility_id;
  if not found or v_plan_status = 'draft' then
    return old;
  end if;
  if not exists (
    select 1 from public.students
    where id = old.student_id and facility_id = old.facility_id
  ) then
    return old;
  end if;

  raise exception 'Assignments can only be removed from a draft Duty plan.'
    using errcode = 'invalid_parameter_value';
end;
$$;

create trigger duty_assignments_prevent_facility_id_update
  before update of facility_id on public.duty_assignments
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.duty_assignments
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "staff insert draft" on public.duty_assignments
  with check (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
    and exists (
      select 1 from public.duty_plans p
      where p.id = duty_plan_id
        and p.facility_id = duty_assignments.facility_id
        and p.status = 'draft'
    )
  );

alter policy "staff delete draft" on public.duty_assignments
  using (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
    and exists (
      select 1 from public.duty_plans p
      where p.id = duty_plan_id
        and p.facility_id = duty_assignments.facility_id
        and p.status = 'draft'
    )
  );

-- ─────────────────────────────────────────────────────────────
-- 5. Facility-scoped Duties RPCs & internal round-order lock
-- ─────────────────────────────────────────────────────────────
create or replace function public.move_duty_area(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_ids         bigint[];
  v_pos         int;
  v_other       int;
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can reorder Duty areas.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.duty_areas where facility_id = v_facility_id for update;
  select array_agg(id order by position, name, id)
  into v_ids
  from public.duty_areas
  where facility_id = v_facility_id;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Duty area with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  if v_other < 1 or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.duty_areas a
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where a.id = o.id
    and a.facility_id = v_facility_id
    and a.position is distinct from o.pos;

  return true;
end;
$$;

create or replace function public.delete_duty_area(p_id bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_is_default  boolean;
  v_default_id  bigint;
  v_max_pos     int;
  v_moved       int := 0;
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can delete Duty areas.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.duty_areas where facility_id = v_facility_id for update;

  select is_default into v_is_default
  from public.duty_areas
  where id = p_id and facility_id = v_facility_id;

  if not found then
    raise exception 'No Duty area with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  if v_is_default then
    raise exception 'Cannot delete the default Duty area.'
      using errcode = 'restrict_violation';
  end if;

  select id into v_default_id
  from public.duty_areas
  where facility_id = v_facility_id and is_default;

  perform 1
  from public.duty_types
  where facility_id = v_facility_id and area_id in (p_id, v_default_id)
  for update;

  select coalesce(max(position), 0) into v_max_pos
  from public.duty_types
  where facility_id = v_facility_id and area_id = v_default_id;

  with ordered as (
    select
      id,
      row_number() over (order by position, name, id) as rn
    from public.duty_types
    where facility_id = v_facility_id and area_id = p_id
  )
  update public.duty_types dt
  set
    area_id = v_default_id,
    position = v_max_pos + o.rn
  from ordered o
  where dt.id = o.id and dt.facility_id = v_facility_id;

  get diagnostics v_moved = row_count;

  delete from public.duty_areas
  where id = p_id and facility_id = v_facility_id;

  return v_moved;
end;
$$;

create or replace function public.move_duty_type(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_area_id     bigint;
  v_ids         bigint[];
  v_pos         int;
  v_other       int;
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can reorder Duty types.'
      using errcode = 'insufficient_privilege';
  end if;

  select area_id into v_area_id
  from public.duty_types
  where id = p_id and facility_id = v_facility_id;

  if v_area_id is null then
    raise exception 'No Duty type with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  perform 1
  from public.duty_types
  where facility_id = v_facility_id and area_id = v_area_id
  for update;

  select array_agg(id order by position, name, id)
  into v_ids
  from public.duty_types
  where facility_id = v_facility_id and area_id = v_area_id;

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
            array_agg(da.duty_type_id order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id) as duty_type_ids,
            array_agg(dt.name order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id) as duty_names
          from public.duty_assignments da
          join public.duty_types dt on dt.id = da.duty_type_id and dt.facility_id = v_facility_id
          join public.duty_areas ar on ar.id = dt.area_id and ar.facility_id = v_facility_id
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
    'affected_students', v_affected_students
  );
end;
$$;

create or replace function public.create_duty_plan_draft(
  p_copy_from_plan_id bigint default null,
  p_title text default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_draft_id    bigint;
  v_title       text := nullif(btrim(coalesce(p_title, ''), E' \t\r\n'), '');
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can create a draft Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_copy_from_plan_id is not null and not exists (
    select 1 from public.duty_plans
    where id = p_copy_from_plan_id
      and facility_id = v_facility_id
      and status in ('active', 'archived')
  ) then
    raise exception 'Source Duty plan not found.'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.duty_plans (facility_id, status, title)
  values (v_facility_id, 'draft', v_title)
  returning id into v_draft_id;

  if p_copy_from_plan_id is not null then
    insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
    select v_facility_id, v_draft_id, da.duty_type_id, da.student_id
    from public.duty_assignments da
    join public.students s on s.id = da.student_id and s.facility_id = v_facility_id and s.is_active
    join public.duty_types dt on dt.id = da.duty_type_id and dt.facility_id = v_facility_id and dt.retired_at is null
    where da.duty_plan_id = p_copy_from_plan_id
      and da.facility_id = v_facility_id;
  end if;

  return v_draft_id;
end;
$$;

create or replace function public.set_draft_student_duties(
  p_draft_id bigint,
  p_student_id bigint,
  p_duty_type_ids bigint[]
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id    bigint := public.current_facility_id();
  v_student_active boolean;
  v_raw            bigint[] := coalesce(p_duty_type_ids, '{}'::bigint[]);
  v_ids            bigint[];
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can edit draft Duty assignments.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1
  from public.duty_plans
  where id = p_draft_id
    and facility_id = v_facility_id
    and status = 'draft'
  for update;

  if not found then
    raise exception 'Open draft Duty plan not found.'
      using errcode = 'no_data_found';
  end if;

  select is_active into v_student_active
  from public.students
  where id = p_student_id and facility_id = v_facility_id;

  if not found then
    raise exception 'Student not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if exists (select 1 from unnest(v_raw) as x where x is null) then
    raise exception 'Duty type id cannot be null.'
      using errcode = 'foreign_key_violation';
  end if;

  select coalesce(array_agg(distinct x), '{}'::bigint[])
  into v_ids
  from unnest(v_raw) as x;

  if cardinality(v_ids) = 0 then
    delete from public.duty_assignments
    where duty_plan_id = p_draft_id
      and facility_id = v_facility_id
      and student_id = p_student_id;
    return;
  end if;

  if not v_student_active then
    raise exception 'Only active Students can be assigned to a Duty.'
      using errcode = 'invalid_parameter_value';
  end if;

  if (
    select count(*) from public.duty_types
    where id = any(v_ids) and facility_id = v_facility_id
  ) <> cardinality(v_ids) then
    raise exception 'Duty type not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if exists (
    select 1
    from public.duty_types
    where id = any(v_ids)
      and facility_id = v_facility_id
      and retired_at is not null
  ) then
    raise exception 'Retired Duty types cannot be assigned.'
      using errcode = 'invalid_parameter_value';
  end if;

  delete from public.duty_assignments
  where duty_plan_id = p_draft_id
    and facility_id = v_facility_id
    and student_id = p_student_id
    and not (duty_type_id = any(v_ids));

  insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
  select v_facility_id, p_draft_id, x, p_student_id
  from unnest(v_ids) as x
  on conflict (duty_plan_id, duty_type_id, student_id) do nothing;
end;
$$;

-- Scope the round-order advisory lock per Facility so Facilities do not contend with one another.
create function public.lock_duty_plan_round_order(p_facility_id bigint)
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(
    hashtext('public.duty_plans'),
    hashtext('round_sequence:' || p_facility_id::text)
  );
$$;

revoke execute on function public.lock_duty_plan_round_order(bigint) from public, anon, authenticated;

create or replace function public.publish_duty_plan_draft()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id    bigint := public.current_facility_id();
  v_actor          uuid := auth.uid();
  v_published_at   timestamptz;
  v_draft_id       bigint;
  v_prev_active_id bigint;
  v_changes        jsonb := '[]'::jsonb;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can publish a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  perform public.lock_duty_plan_round_order(v_facility_id);
  -- After the lock, so the plan is dated after any past round or re-dated round committed meanwhile.
  v_published_at := clock_timestamp();

  perform 1
  from public.duty_plans
  where facility_id = v_facility_id and status in ('draft', 'active')
  for update;

  select id into v_draft_id
  from public.duty_plans
  where facility_id = v_facility_id and status = 'draft';

  if v_draft_id is null then
    raise exception 'No open draft Duty plan to publish.'
      using errcode = 'no_data_found';
  end if;

  if exists (
    select 1
    from public.duty_assignments da
    join public.students s on s.id = da.student_id and s.facility_id = v_facility_id
    where da.duty_plan_id = v_draft_id
      and da.facility_id = v_facility_id
      and not s.is_active
  ) then
    raise exception 'Remove inactive Students from the draft before publishing.'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id and dt.facility_id = v_facility_id
    where da.duty_plan_id = v_draft_id
      and da.facility_id = v_facility_id
      and dt.retired_at is not null
  ) then
    raise exception 'Remove retired Duty types from the draft before publishing.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  select id into v_prev_active_id
  from public.duty_plans
  where facility_id = v_facility_id and status = 'active';

  v_changes := public.duty_plan_student_changes(
    public.duty_plan_student_sets(v_prev_active_id),
    public.duty_plan_student_sets(v_draft_id)
  );

  perform set_config('duties.privileged_op', 'publish', true);

  if v_prev_active_id is not null then
    update public.duty_plans
    set status = 'archived'
    where id = v_prev_active_id and facility_id = v_facility_id;
  end if;

  update public.duty_plans
  set
    status = 'active',
    published_at = v_published_at,
    published_by = v_actor
  where id = v_draft_id and facility_id = v_facility_id;

  perform set_config('duties.privileged_op', '', true);

  return jsonb_build_object(
    'plan_id', v_draft_id,
    'archived_plan_id', v_prev_active_id,
    'changed_students', public.duty_changes_for_active_students(v_changes)
  );
end;
$$;

create or replace function public.record_duty_plan_past_round(
  p_title        text,
  p_published_at timestamptz,
  p_assignments  jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id         bigint := public.current_facility_id();
  v_actor               uuid := auth.uid();
  v_title               text := nullif(btrim(coalesce(p_title, ''), E' \t\r\n'), '');
  v_active_published_at timestamptz;
  v_plan_id             bigint;
  v_student_ids         bigint[];
  v_duty_type_ids       bigint[];
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can record a past round.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Serialise with publishing (and other re-dating commands) within this Facility.
  perform public.lock_duty_plan_round_order(v_facility_id);

  select published_at into v_active_published_at
  from public.duty_plans
  where facility_id = v_facility_id and status = 'active'
  for update;

  if p_published_at is null
     or p_published_at >= coalesce(v_active_published_at, 'infinity'::timestamptz)
     or (v_active_published_at is null and p_published_at > now()) then
    raise exception 'A past round must be published before the active Duty plan (and not in the future).'
      using errcode = 'datetime_field_overflow';
  end if;

  select coalesce(array_agg(distinct (e ->> 'student_id')::bigint), '{}'),
         coalesce(array_agg(distinct (e ->> 'duty_type_id')::bigint), '{}')
  into v_student_ids, v_duty_type_ids
  from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb)) e;

  if cardinality(v_student_ids) = 0 then
    raise exception 'A past round needs at least one assignment.'
      using errcode = 'null_value_not_allowed';
  end if;

  if exists (
    select 1 from public.students
    where id = any (v_student_ids) and facility_id = v_facility_id and not is_active
  ) or exists (
    select 1 from public.duty_types
    where id = any (v_duty_type_ids) and facility_id = v_facility_id and retired_at is not null
  ) then
    raise exception 'Only active Students and active Duty types can be assigned.'
      using errcode = 'invalid_parameter_value';
  end if;

  perform set_config('duties.privileged_op', 'publish', true);

  insert into public.duty_plans (facility_id, status, title, published_at, published_by)
  values (v_facility_id, 'archived', v_title, p_published_at, v_actor)
  returning id into v_plan_id;

  insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
  select distinct v_facility_id, v_plan_id, (e ->> 'duty_type_id')::bigint, (e ->> 'student_id')::bigint
  from jsonb_array_elements(p_assignments) e;

  perform set_config('duties.privileged_op', '', true);

  return v_plan_id;
end;
$$;

create or replace function public.edit_published_duty_plan(
  p_plan_id             bigint,
  p_expected_updated_at timestamptz,
  p_title               text,
  p_published_at        timestamptz,
  p_assignments         jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id         bigint := public.current_facility_id();
  v_plan                public.duty_plans%rowtype;
  v_title               text;
  v_published_at        timestamptz;
  v_active_published_at timestamptz;
  v_before_sets         jsonb;
  v_changes             jsonb;
  v_assignments_changed boolean := false;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can edit a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Serialise with publishing (and other re-dating commands) within this Facility.
  perform public.lock_duty_plan_round_order(v_facility_id);

  select * into v_plan
  from public.duty_plans
  where id = p_plan_id and facility_id = v_facility_id
  for update;

  if not found then
    raise exception 'Duty plan not found.'
      using errcode = 'no_data_found';
  end if;

  if v_plan.status = 'draft' then
    raise exception 'Only published Duty plans can be edited here; the draft has its own editor.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  if v_plan.updated_at is distinct from p_expected_updated_at then
    raise exception 'The Duty plan changed since it was loaded.'
      using errcode = 'DP409';
  end if;

  v_title := case
    when p_title is null then v_plan.title
    else nullif(btrim(p_title, E' \t\r\n'), '')
  end;
  v_published_at := coalesce(p_published_at, v_plan.published_at);

  if v_published_at is distinct from v_plan.published_at then
    if v_plan.status = 'active' then
      raise exception 'The active Duty plan''s publish time cannot be changed.'
        using errcode = 'DP423';
    end if;

    select published_at into v_active_published_at
    from public.duty_plans
    where facility_id = v_facility_id and status = 'active'
    for update;

    if v_published_at >= coalesce(v_active_published_at, 'infinity'::timestamptz)
       or (v_active_published_at is null and v_published_at > now()) then
      raise exception 'An archived Duty plan must be published before the active one (and not in the future).'
        using errcode = 'datetime_field_overflow';
    end if;
  end if;

  if p_assignments is not null then
    create temp table if not exists pg_temp.duty_plan_edit_wanted (
      duty_type_id bigint not null,
      student_id   bigint not null,
      primary key (duty_type_id, student_id)
    ) on commit drop;
    truncate pg_temp.duty_plan_edit_wanted;

    insert into pg_temp.duty_plan_edit_wanted (duty_type_id, student_id)
    select distinct (e ->> 'duty_type_id')::bigint, (e ->> 'student_id')::bigint
    from jsonb_array_elements(p_assignments) e;

    -- Only additions are checked: kept assignments of inactive Students or retired Duty types stay.
    if exists (
      select 1
      from pg_temp.duty_plan_edit_wanted w
      where not exists (
          select 1 from public.duty_assignments da
          where da.duty_plan_id = p_plan_id
            and da.facility_id = v_facility_id
            and da.duty_type_id = w.duty_type_id
            and da.student_id = w.student_id
        )
        and (
          exists (
            select 1 from public.students s
            where s.id = w.student_id and s.facility_id = v_facility_id and not s.is_active
          )
          or exists (
            select 1 from public.duty_types dt
            where dt.id = w.duty_type_id and dt.facility_id = v_facility_id and dt.retired_at is not null
          )
        )
    ) then
      raise exception 'Only active Students and active Duty types can be added.'
        using errcode = 'invalid_parameter_value';
    end if;

    v_assignments_changed :=
      exists (
        select 1 from pg_temp.duty_plan_edit_wanted w
        where not exists (
          select 1 from public.duty_assignments da
          where da.duty_plan_id = p_plan_id
            and da.facility_id = v_facility_id
            and da.duty_type_id = w.duty_type_id
            and da.student_id = w.student_id
        )
      )
      or exists (
        select 1 from public.duty_assignments da
        where da.duty_plan_id = p_plan_id
          and da.facility_id = v_facility_id
          and not exists (
            select 1 from pg_temp.duty_plan_edit_wanted w
            where w.duty_type_id = da.duty_type_id and w.student_id = da.student_id
          )
      );
  end if;

  if not v_assignments_changed
     and v_title is not distinct from v_plan.title
     and v_published_at is not distinct from v_plan.published_at then
    return jsonb_build_object('plan_id', p_plan_id, 'changed', false, 'changed_students', '[]'::jsonb);
  end if;

  v_before_sets := public.duty_plan_student_sets(p_plan_id);

  perform set_config('duties.privileged_op', 'publish', true);

  if v_assignments_changed then
    delete from public.duty_assignments da
    where da.duty_plan_id = p_plan_id
      and da.facility_id = v_facility_id
      and not exists (
        select 1 from pg_temp.duty_plan_edit_wanted w
        where w.duty_type_id = da.duty_type_id and w.student_id = da.student_id
      );

    insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
    select v_facility_id, p_plan_id, w.duty_type_id, w.student_id
    from pg_temp.duty_plan_edit_wanted w
    where not exists (
      select 1 from public.duty_assignments da
      where da.duty_plan_id = p_plan_id
        and da.facility_id = v_facility_id
        and da.duty_type_id = w.duty_type_id
        and da.student_id = w.student_id
    );
  end if;

  -- Always written, so `updated_at` moves on and a concurrent editor's save is refused.
  update public.duty_plans
  set title = v_title,
      published_at = v_published_at
  where id = p_plan_id and facility_id = v_facility_id;

  perform set_config('duties.privileged_op', '', true);

  v_changes := public.duty_plan_student_changes(v_before_sets, public.duty_plan_student_sets(p_plan_id));

  return jsonb_build_object(
    'plan_id', p_plan_id,
    'changed', true,
    'changed_students', case
      when v_plan.status = 'active' then public.duty_changes_for_active_students(v_changes)
      else '[]'::jsonb
    end
  );
end;
$$;

create or replace function public.delete_archived_duty_plan(
  p_plan_id             bigint,
  p_expected_updated_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_plan        public.duty_plans%rowtype;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can delete a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  perform public.lock_duty_plan_round_order(v_facility_id);

  select * into v_plan
  from public.duty_plans
  where id = p_plan_id and facility_id = v_facility_id
  for update;

  if not found then
    raise exception 'Duty plan not found.'
      using errcode = 'no_data_found';
  end if;

  if v_plan.status <> 'archived' then
    raise exception 'Only archived Duty plans can be deleted.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  if v_plan.updated_at is distinct from p_expected_updated_at then
    raise exception 'The Duty plan changed since it was loaded.'
      using errcode = 'DP409';
  end if;

  perform set_config('duties.privileged_op', 'publish', true);
  delete from public.duty_plans where id = p_plan_id and facility_id = v_facility_id;
  perform set_config('duties.privileged_op', '', true);
end;
$$;

-- Now all RPCs call lock_duty_plan_round_order(bigint); drop the legacy 0-argument signature.
drop function public.lock_duty_plan_round_order();

create or replace function public.my_duties()
returns table (
  duty_type_id bigint,
  duty_name    text
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.current_student_id() as student_id,
      public.current_facility_id() as facility_id
  ),
  active_plan as (
    select p.id, p.facility_id
    from public.duty_plans p
    join me on p.facility_id = me.facility_id
    where p.status = 'active'
      and me.student_id is not null
  )
  select
    dt.id as duty_type_id,
    dt.name as duty_name
  from me
  join active_plan ap on true
  join public.duty_assignments da
    on da.duty_plan_id = ap.id
   and da.facility_id = ap.facility_id
   and da.student_id = me.student_id
  join public.duty_types dt
    on dt.id = da.duty_type_id
   and dt.facility_id = ap.facility_id
   and dt.retired_at is null
  join public.duty_areas ar
    on ar.id = dt.area_id
   and ar.facility_id = ap.facility_id
  order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id;
$$;

create or replace function public.duty_plan_overview()
returns table (
  duty_type_id     bigint,
  duty_name        text,
  duty_description text,
  area_id          bigint,
  area_name        text,
  plan_id          bigint,
  plan_title       text,
  published_at     timestamptz,
  assignees        jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.current_student_id() as student_id,
      public.current_facility_id() as facility_id
  ),
  active_plan as (
    select p.id, p.facility_id, p.title, p.published_at
    from public.duty_plans p
    join me on p.facility_id = me.facility_id
    where p.status = 'active'
      and me.student_id is not null
  )
  select
    dt.id as duty_type_id,
    dt.name as duty_name,
    dt.description as duty_description,
    ar.id as area_id,
    ar.name as area_name,
    ap.id as plan_id,
    ap.title as plan_title,
    ap.published_at as published_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'first_name', s.first_name,
            'last_name', s.last_name,
            'is_me', s.id = me.student_id
          )
          order by lower(s.last_name), lower(s.first_name), s.id
        )
        from public.duty_assignments da
        join public.students s
          on s.id = da.student_id
         and s.facility_id = ap.facility_id
         and s.is_active
        where da.duty_plan_id = ap.id
          and da.facility_id = ap.facility_id
          and da.duty_type_id = dt.id
      ),
      '[]'::jsonb
    ) as assignees
  from me
  join active_plan ap on true
  join public.duty_types dt
    on dt.facility_id = ap.facility_id
   and dt.retired_at is null
  join public.duty_areas ar
    on ar.id = dt.area_id
   and ar.facility_id = ap.facility_id
  order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id;
$$;
