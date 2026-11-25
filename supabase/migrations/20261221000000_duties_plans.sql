-- ─────────────────────────────────────────────────────────────
-- Standing Duty plans and assignments (Spec #134, Ticket #136).
--
-- A Duty plan assigns one or more active Students to active Duty types and applies every day
-- until a new Duty plan is published. At most one shared `draft` and at most one `active` plan
-- exist at a time; publishing atomically archives the previous `active` plan and promotes the
-- `draft` to `active`.
--
-- 1. duty_plan_status: 'draft' | 'active' | 'archived'.
-- 2. duty_plans: partial unique indexes for singleton draft and singleton active plan, CHECK
--    keeping published_at null iff draft (while allowing published_by to be nulled when a user
--    is deleted), and immutability guards blocking direct mutations to active/archived rows.
-- 3. duty_assignments: duty_plan_id (cascade), duty_type_id (restrict), student_id (cascade),
--    unique per (plan, duty_type, student), direct writes restricted to draft plans for active
--    Students and non-retired Duty types.
-- 4. RLS: Staff (is_staff()) read all plans/assignments and mutate only draft rows; anon,
--    pending, and Student accounts have zero direct table access.
-- 5. Staff RPCs: create_duty_plan_draft() and publish_duty_plan_draft().
-- 6. Admin RPC upgrade: retire_duty_type() clears assignments from the active plan and open
--    draft without touching archived plans, returning cleared counts and affected active
--    Students with their remaining Duty names.
-- ─────────────────────────────────────────────────────────────

-- 1. Plan status enum.
create type public.duty_plan_status as enum ('draft', 'active', 'archived');

-- 2. Duty plans.
create table public.duty_plans (
  id           bigint primary key generated always as identity,
  status       public.duty_plan_status not null default 'draft',
  title        text check (title is null or char_length(btrim(title, E' \t\r\n')) between 1 and 120),
  published_at timestamptz,
  published_by uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles (id) on delete set null,
  updated_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  constraint duty_plans_publish_state_check check (
    (status = 'draft' and published_at is null and published_by is null)
    or (status in ('active', 'archived') and published_at is not null)
  )
);

create unique index duty_plans_one_draft_idx
  on public.duty_plans ((true))
  where status = 'draft';

create unique index duty_plans_one_active_idx
  on public.duty_plans ((true))
  where status = 'active';

create index duty_plans_status_published_idx
  on public.duty_plans (status, published_at desc, id desc);

comment on table public.duty_plans is
  'Duties: standing daily chore plans (draft -> active -> archived). At most one draft and one active plan exist at a time.';

-- 3. Duty assignments.
create table public.duty_assignments (
  id           bigint primary key generated always as identity,
  duty_plan_id bigint not null references public.duty_plans (id) on delete cascade,
  duty_type_id bigint not null references public.duty_types (id) on delete restrict,
  student_id   bigint not null references public.students (id) on delete cascade,
  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles (id) on delete set null,
  unique (duty_plan_id, duty_type_id, student_id)
);

create index duty_assignments_plan_type_idx
  on public.duty_assignments (duty_plan_id, duty_type_id);

create index duty_assignments_student_idx
  on public.duty_assignments (student_id);

comment on table public.duty_assignments is
  'Duties: one Student assigned to one Duty type inside a Duty plan. Multiple Duties per Student are allowed.';

-- 4. RLS: Staff read all and write only draft rows; anon, pending, and Student accounts see nothing.
alter table public.duty_plans enable row level security;
alter table public.duty_assignments enable row level security;

revoke all on public.duty_plans, public.duty_assignments from anon, authenticated;
grant select, insert, update, delete on public.duty_plans to authenticated;
grant select, insert, delete on public.duty_assignments to authenticated;

create policy "staff read" on public.duty_plans
  for select to authenticated using ((select public.is_staff()));
create policy "staff insert draft" on public.duty_plans
  for insert to authenticated with check ((select public.is_staff()) and status = 'draft');
create policy "staff update draft" on public.duty_plans
  for update to authenticated
  using ((select public.is_staff()) and status = 'draft')
  with check ((select public.is_staff()) and status = 'draft');
create policy "staff delete draft" on public.duty_plans
  for delete to authenticated using ((select public.is_staff()) and status = 'draft');

create policy "staff read" on public.duty_assignments
  for select to authenticated using ((select public.is_staff()));
create policy "staff insert draft" on public.duty_assignments
  for insert to authenticated
  with check (
    (select public.is_staff())
    and exists (
      select 1 from public.duty_plans p
      where p.id = duty_plan_id and p.status = 'draft'
    )
  );
create policy "staff delete draft" on public.duty_assignments
  for delete to authenticated
  using (
    (select public.is_staff())
    and exists (
      select 1 from public.duty_plans p
      where p.id = duty_plan_id and p.status = 'draft'
    )
  );

-- 5. Guards & authorship triggers.
--    `service_role` is allowed to clean up active/archived plans (e.g. integration test teardown);
--    all application sessions (`authenticated`, `anon`, and direct owner writes outside the
--    publish RPC) must go through the draft -> publish lifecycle.
create function public.duty_plans_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() = 'service_role' or current_setting('duties.privileged_op', true) = 'publish' then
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

revoke execute on function public.duty_plans_guard() from public, anon, authenticated;

create trigger duty_plans_guard
  before insert or update or delete on public.duty_plans
  for each row execute function public.duty_plans_guard();

-- Skip set_authorship during internal RI triggers (profile deletion setting created_by/updated_by to null).
create trigger set_authorship
  before insert or update on public.duty_plans
  for each row when (pg_trigger_depth() = 0)
  execute function public.set_authorship();

create function public.duty_assignments_guard()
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

    select status into v_plan_status from public.duty_plans where id = new.duty_plan_id;
    -- Leave unknown plan/student/duty_type ids to foreign-key checks.
    if found and v_plan_status <> 'draft' then
      raise exception 'Assignments can only be added to a draft Duty plan.'
        using errcode = 'invalid_parameter_value';
    end if;

    if exists (select 1 from public.students where id = new.student_id and not is_active) then
      raise exception 'Only active Students can be assigned to a Duty.'
        using errcode = 'invalid_parameter_value';
    end if;

    if exists (select 1 from public.duty_types where id = new.duty_type_id and retired_at is not null) then
      raise exception 'Retired Duty types cannot be assigned.'
        using errcode = 'invalid_parameter_value';
    end if;

    return new;
  end if;

  if tg_op = 'UPDATE' then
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
  if auth.role() = 'service_role' or current_setting('duties.privileged_op', true) = 'retire' then
    return old;
  end if;

  -- Allow cascade deletes when the parent plan or Student was deleted.
  select status into v_plan_status from public.duty_plans where id = old.duty_plan_id;
  if not found or v_plan_status = 'draft' then
    return old;
  end if;
  if not exists (select 1 from public.students where id = old.student_id) then
    return old;
  end if;

  raise exception 'Assignments can only be removed from a draft Duty plan.'
    using errcode = 'invalid_parameter_value';
end;
$$;

revoke execute on function public.duty_assignments_guard() from public, anon, authenticated;

create trigger duty_assignments_guard
  before insert or update or delete on public.duty_assignments
  for each row execute function public.duty_assignments_guard();

-- 6. Staff RPC: create a new draft Duty plan (empty or copied from an active/archived plan).
--    Omits inactive Students and retired Duty types when copying.
--    Errors: 42501 (not staff), 23505 (draft already exists), 22023 (invalid source plan),
--    23514 (title too long).
create function public.create_duty_plan_draft(
  p_copy_from_plan_id bigint default null,
  p_title text default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_draft_id bigint;
  v_title    text := nullif(btrim(coalesce(p_title, ''), E' \t\r\n'), '');
begin
  if not public.is_staff() then
    raise exception 'Only staff can create a draft Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_copy_from_plan_id is not null and not exists (
    select 1 from public.duty_plans
    where id = p_copy_from_plan_id and status in ('active', 'archived')
  ) then
    raise exception 'Source Duty plan not found.'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.duty_plans (status, title)
  values ('draft', v_title)
  returning id into v_draft_id;

  if p_copy_from_plan_id is not null then
    insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
    select v_draft_id, da.duty_type_id, da.student_id
    from public.duty_assignments da
    join public.students s on s.id = da.student_id and s.is_active
    join public.duty_types dt on dt.id = da.duty_type_id and dt.retired_at is null
    where da.duty_plan_id = p_copy_from_plan_id;
  end if;

  return v_draft_id;
end;
$$;

revoke execute on function public.create_duty_plan_draft(bigint, text) from public, anon;
grant execute on function public.create_duty_plan_draft(bigint, text) to authenticated;

-- 7. Staff RPC: atomically publish the open draft Duty plan.
--    Archives the previous active plan (if any), promotes the draft to active with authorship
--    and timestamp, blocks if any draft assignment references an inactive Student or retired
--    Duty type, and returns the newly active plan id, archived plan id, and the exact set of
--    active Students whose assigned Duty type set changed (with ordered Duty names).
--    Errors: 42501 (not staff), P0002 (no open draft), 23514 (inactive student in draft),
--    55000 (retired duty type in draft).
create function public.publish_duty_plan_draft()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft_id       bigint;
  v_prev_active_id bigint;
  v_changed        jsonb;
begin
  if not public.is_staff() then
    raise exception 'Only staff can publish a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Serialize concurrent publishes against the singleton draft/active slots.
  perform 1 from public.duty_plans where status in ('draft', 'active') for update;

  select id into v_draft_id from public.duty_plans where status = 'draft';
  if v_draft_id is null then
    raise exception 'No open draft Duty plan to publish.'
      using errcode = 'no_data_found';
  end if;

  if exists (
    select 1
    from public.duty_assignments da
    join public.students s on s.id = da.student_id
    where da.duty_plan_id = v_draft_id and not s.is_active
  ) then
    raise exception 'Remove inactive Students from the draft before publishing.'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id
    where da.duty_plan_id = v_draft_id and dt.retired_at is not null
  ) then
    raise exception 'Remove retired Duty types from the draft before publishing.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  select id into v_prev_active_id from public.duty_plans where status = 'active';

  -- Compute per-Student diff across all active Students comparing sorted duty_type_id sets.
  with prev_sets as (
    select
      da.student_id,
      array_agg(da.duty_type_id order by da.duty_type_id) as type_ids_sorted,
      array_agg(da.duty_type_id order by dt.position, dt.name, dt.id) as type_ids_ordered,
      array_agg(dt.name order by dt.position, dt.name, dt.id) as duty_names
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id
    where da.duty_plan_id = v_prev_active_id
    group by da.student_id
  ),
  next_sets as (
    select
      da.student_id,
      array_agg(da.duty_type_id order by da.duty_type_id) as type_ids_sorted,
      array_agg(da.duty_type_id order by dt.position, dt.name, dt.id) as type_ids_ordered,
      array_agg(dt.name order by dt.position, dt.name, dt.id) as duty_names
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id
    where da.duty_plan_id = v_draft_id
    group by da.student_id
  ),
  diff as (
    select
      s.id as student_id,
      coalesce(n.type_ids_ordered, '{}'::bigint[]) as duty_type_ids,
      coalesce(n.duty_names, '{}'::text[]) as duty_names,
      coalesce(p.type_ids_ordered, '{}'::bigint[]) as previous_duty_type_ids,
      coalesce(p.duty_names, '{}'::text[]) as previous_duty_names
    from public.students s
    left join prev_sets p on p.student_id = s.id
    left join next_sets n on n.student_id = s.id
    where s.is_active
      and coalesce(p.type_ids_sorted, '{}'::bigint[]) is distinct from coalesce(n.type_ids_sorted, '{}'::bigint[])
    order by s.id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'student_id', d.student_id,
        'duty_type_ids', to_jsonb(d.duty_type_ids),
        'duty_names', to_jsonb(d.duty_names),
        'previous_duty_type_ids', to_jsonb(d.previous_duty_type_ids),
        'previous_duty_names', to_jsonb(d.previous_duty_names)
      )
      order by d.student_id
    ),
    '[]'::jsonb
  )
  into v_changed
  from diff d;

  perform set_config('duties.privileged_op', 'publish', true);

  if v_prev_active_id is not null then
    update public.duty_plans
    set status = 'archived'
    where id = v_prev_active_id;
  end if;

  update public.duty_plans
  set
    status = 'active',
    published_at = now(),
    published_by = auth.uid()
  where id = v_draft_id;

  perform set_config('duties.privileged_op', '', true);

  return jsonb_build_object(
    'plan_id', v_draft_id,
    'archived_plan_id', v_prev_active_id,
    'changed_students', v_changed
  );
end;
$$;

revoke execute on function public.publish_duty_plan_draft() from public, anon;
grant execute on function public.publish_duty_plan_draft() to authenticated;

-- 8. Upgrade Admin RPC: retire_duty_type() now clears assignments from the active plan and open
--    draft without touching archived plans, returning cleared counts and affected active Students
--    with their remaining active Duty type ids and names.
create or replace function public.retire_duty_type(p_id bigint, p_retired boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active_plan_id     bigint;
  v_draft_plan_id      bigint;
  v_active_cleared     int := 0;
  v_draft_cleared      int := 0;
  v_removed_students   bigint[] := '{}'::bigint[];
  v_affected_students  jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only admins can retire or restore Duty types.'
      using errcode = 'insufficient_privilege';
  end if;

  update public.duty_types
  set retired_at = case when p_retired then coalesce(retired_at, now()) else null end
  where id = p_id;

  if not found then
    raise exception 'No Duty type with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  if p_retired then
    select id into v_active_plan_id from public.duty_plans where status = 'active' for update;
    select id into v_draft_plan_id from public.duty_plans where status = 'draft' for update;

    perform set_config('duties.privileged_op', 'retire', true);

    if v_draft_plan_id is not null then
      delete from public.duty_assignments
      where duty_plan_id = v_draft_plan_id and duty_type_id = p_id;
      get diagnostics v_draft_cleared = row_count;
    end if;

    if v_active_plan_id is not null then
      with deleted as (
        delete from public.duty_assignments
        where duty_plan_id = v_active_plan_id and duty_type_id = p_id
        returning student_id
      )
      select coalesce(array_agg(student_id), '{}'::bigint[])
      into v_removed_students
      from deleted;

      v_active_cleared := cardinality(v_removed_students);

      if v_active_cleared > 0 then
        with remaining as (
          select
            da.student_id,
            array_agg(da.duty_type_id order by dt.position, dt.name, dt.id) as duty_type_ids,
            array_agg(dt.name order by dt.position, dt.name, dt.id) as duty_names
          from public.duty_assignments da
          join public.duty_types dt on dt.id = da.duty_type_id
          where da.duty_plan_id = v_active_plan_id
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
        where s.id = any(v_removed_students) and s.is_active;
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

revoke execute on function public.retire_duty_type(bigint, boolean) from public, anon;
grant execute on function public.retire_duty_type(bigint, boolean) to authenticated;
