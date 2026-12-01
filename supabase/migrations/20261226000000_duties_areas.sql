-- ─────────────────────────────────────────────────────────────
-- Duty areas for visual grouping and two-level sorting of Duty types.
--
-- 1. public.duty_areas: admin-managed ordered sections (1–120 trimmed chars, case-insensitive
--    trimmed uniqueness, manual position). One seeded default Duty area ('General', is_default =
--    true) always exists: renameable and reorderable, never deletable or stripped of is_default.
-- 2. public.duty_types.area_id: required FK to public.duty_areas. Existing Duty types backfill
--    into the default area without mutating authorship or History; inserts omitting area_id
--    default to the default Duty area via BEFORE INSERT trigger.
-- 3. RPCs:
--    - move_duty_area(p_id, p_up): admin-only neighbour swap in (position, name, id) order.
--    - delete_duty_area(p_id): admin-only; refuses default area (23001), appends all of its Duty
--      types (active and retired) to the end of the default area in preserved relative order,
--      deletes the area, and returns the moved count.
--    - move_duty_type(p_id, p_up): updated to reorder strictly within the Duty type's area.
-- 4. Canonical ordering (area.position, area.name, area.id, dt.position, dt.name, dt.id) wired
--    into my_duties(), publish_duty_plan_draft(), and retire_duty_type().
-- ─────────────────────────────────────────────────────────────

-- 1. Duty areas table & seeded default area.
create table public.duty_areas (
  id         bigint primary key generated always as identity,
  name       text not null check (char_length(btrim(name, E' \t\r\n')) between 1 and 120),
  position   integer not null default 0,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create unique index duty_areas_name_ci_idx
  on public.duty_areas (lower(btrim(name, E' \t\r\n')));

create unique index duty_areas_single_default_idx
  on public.duty_areas (is_default)
  where is_default;

comment on table public.duty_areas is
  'Duties: visual sections for grouping and ordering Duty types. Exactly one seeded default area always exists.';

insert into public.duty_areas (name, position, is_default)
values ('General', 1, true);

-- Access: staff read, admins write; anon, pending, and Student accounts have zero access.
alter table public.duty_areas enable row level security;

revoke all on public.duty_areas from anon, authenticated;
grant select, insert, update, delete on public.duty_areas to authenticated;

create policy "staff read" on public.duty_areas
  for select to authenticated using ((select public.is_staff()));
create policy "admin write" on public.duty_areas
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Protect the seeded default area from deletion or flag changes.
create function public.protect_default_duty_area()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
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

create trigger duty_areas_protect
  before update or delete on public.duty_areas
  for each row execute function public.protect_default_duty_area();

create trigger set_authorship
  before insert or update on public.duty_areas
  for each row execute function public.set_authorship();

create trigger write_audit_log
  after insert or update or delete on public.duty_areas
  for each row execute function public.write_audit_log();

-- 2. Required area_id on duty_types + silent backfill to default area + BEFORE INSERT default.
alter table public.duty_types
  add column area_id bigint references public.duty_areas (id);

create index duty_types_area_id_idx
  on public.duty_types (area_id);

alter table public.duty_types disable trigger set_authorship;
alter table public.duty_types disable trigger write_audit_log;

update public.duty_types
set area_id = (select id from public.duty_areas where is_default)
where area_id is null;

alter table public.duty_types enable trigger set_authorship;
alter table public.duty_types enable trigger write_audit_log;

alter table public.duty_types
  alter column area_id set not null;

create function public.set_default_duty_area()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.area_id is null then
    select id into new.area_id from public.duty_areas where is_default;
  end if;
  return new;
end;
$$;

create trigger set_default_duty_area
  before insert on public.duty_types
  for each row execute function public.set_default_duty_area();

-- 3. Area RPCs & within-area move_duty_type().
create function public.move_duty_area(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_pos int;
  v_other int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder Duty areas.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.duty_areas for update;
  select array_agg(id order by position, name, id) into v_ids from public.duty_areas;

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
  where a.id = o.id and a.position is distinct from o.pos;

  return true;
end;
$$;

revoke execute on function public.move_duty_area(bigint, boolean) from public, anon;
grant execute on function public.move_duty_area(bigint, boolean) to authenticated;

create function public.delete_duty_area(p_id bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_is_default boolean;
  v_default_id bigint;
  v_max_pos int;
  v_moved int := 0;
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete Duty areas.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.duty_areas for update;

  select is_default into v_is_default
  from public.duty_areas
  where id = p_id;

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
  where is_default;

  perform 1 from public.duty_types where area_id in (p_id, v_default_id) for update;

  select coalesce(max(position), 0) into v_max_pos
  from public.duty_types
  where area_id = v_default_id;

  with ordered as (
    select
      id,
      row_number() over (order by position, name, id) as rn
    from public.duty_types
    where area_id = p_id
  )
  update public.duty_types dt
  set
    area_id = v_default_id,
    position = v_max_pos + o.rn
  from ordered o
  where dt.id = o.id;

  get diagnostics v_moved = row_count;

  delete from public.duty_areas where id = p_id;

  return v_moved;
end;
$$;

revoke execute on function public.delete_duty_area(bigint) from public, anon;
grant execute on function public.delete_duty_area(bigint) to authenticated;

-- Update move_duty_type() to reorder strictly within the Duty type's current area.
create or replace function public.move_duty_type(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_area_id bigint;
  v_ids bigint[];
  v_pos int;
  v_other int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder Duty types.'
      using errcode = 'insufficient_privilege';
  end if;

  select area_id into v_area_id
  from public.duty_types
  where id = p_id;

  if v_area_id is null then
    raise exception 'No Duty type with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  perform 1 from public.duty_types where area_id = v_area_id for update;
  select array_agg(id order by position, name, id)
  into v_ids
  from public.duty_types
  where area_id = v_area_id;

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
  where d.id = o.id and d.position is distinct from o.pos;

  return true;
end;
$$;

-- 4. Update canonical ordering in my_duties(), publish_duty_plan_draft(), and retire_duty_type().
create or replace function public.my_duties()
returns table (
  duty_type_id     bigint,
  duty_name        text,
  duty_description text,
  duty_position    integer,
  plan_id          bigint,
  plan_title       text,
  published_at     timestamptz,
  partners         jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.current_student_id() as student_id
  ),
  active_plan as (
    select p.id, p.title, p.published_at
    from public.duty_plans p
    where p.status = 'active'
  )
  select
    dt.id as duty_type_id,
    dt.name as duty_name,
    dt.description as duty_description,
    dt.position as duty_position,
    ap.id as plan_id,
    ap.title as plan_title,
    ap.published_at as published_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'first_name', ps.first_name,
            'last_name', ps.last_name
          )
          order by lower(ps.first_name), lower(ps.last_name), ps.id
        )
        from public.duty_assignments pda
        join public.students ps
          on ps.id = pda.student_id
         and ps.is_active
        where pda.duty_plan_id = ap.id
          and pda.duty_type_id = dt.id
          and pda.student_id <> me.student_id
      ),
      '[]'::jsonb
    ) as partners
  from me
  join active_plan ap on me.student_id is not null
  join public.duty_assignments da
    on da.duty_plan_id = ap.id
   and da.student_id = me.student_id
  join public.duty_types dt
    on dt.id = da.duty_type_id
   and dt.retired_at is null
  join public.duty_areas ar
    on ar.id = dt.area_id
  order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id;
$$;

create or replace function public.publish_duty_plan_draft()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor                  uuid := auth.uid();
  v_actor_email            text;
  v_published_at           timestamptz := now();
  v_draft_id               bigint;
  v_draft_title            text;
  v_prev_active_id         bigint;
  v_prev_active_title      text;
  v_covered_count          int := 0;
  v_unassigned_count       int := 0;
  v_assigned_student_count int := 0;
  v_changed                jsonb := '[]'::jsonb;
  v_audit_changes          jsonb := '[]'::jsonb;
begin
  if not public.is_staff() then
    raise exception 'Only staff can publish a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.duty_plans where status in ('draft', 'active') for update;

  select id, title into v_draft_id, v_draft_title
  from public.duty_plans
  where status = 'draft';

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

  select id, title into v_prev_active_id, v_prev_active_title
  from public.duty_plans
  where status = 'active';

  select p.email into v_actor_email
  from public.profiles p
  where p.id = v_actor;

  with plan_sets as (
    select
      da.duty_plan_id,
      da.student_id,
      array_agg(da.duty_type_id order by da.duty_type_id) as type_ids_sorted,
      array_agg(da.duty_type_id order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id) as type_ids_ordered,
      array_agg(dt.name order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id) as duty_names
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id
    join public.duty_areas ar on ar.id = dt.area_id
    where da.duty_plan_id in (v_prev_active_id, v_draft_id)
    group by da.duty_plan_id, da.student_id
  ),
  diff as (
    select
      s.id as student_id,
      s.is_active,
      jsonb_build_object(
        'student_id', s.id,
        'duty_type_ids', to_jsonb(coalesce(n.type_ids_ordered, '{}'::bigint[])),
        'duty_names', to_jsonb(coalesce(n.duty_names, '{}'::text[])),
        'previous_duty_type_ids', to_jsonb(coalesce(p.type_ids_ordered, '{}'::bigint[])),
        'previous_duty_names', to_jsonb(coalesce(p.duty_names, '{}'::text[]))
      ) as change
    from public.students s
    left join plan_sets p on p.duty_plan_id = v_prev_active_id and p.student_id = s.id
    left join plan_sets n on n.duty_plan_id = v_draft_id and n.student_id = s.id
    where coalesce(p.type_ids_sorted, '{}'::bigint[]) is distinct from coalesce(n.type_ids_sorted, '{}'::bigint[])
  )
  select
    coalesce(jsonb_agg(d.change order by d.student_id) filter (where d.is_active), '[]'::jsonb),
    coalesce(jsonb_agg(d.change order by d.student_id), '[]'::jsonb)
  into v_changed, v_audit_changes
  from diff d;

  select
    count(*) filter (where exists (
      select 1 from public.duty_assignments da
      where da.duty_plan_id = v_draft_id and da.duty_type_id = dt.id
    ))::int,
    count(*) filter (where not exists (
      select 1 from public.duty_assignments da
      where da.duty_plan_id = v_draft_id and da.duty_type_id = dt.id
    ))::int
  into v_covered_count, v_unassigned_count
  from public.duty_types dt
  where dt.retired_at is null;

  select count(distinct da.student_id)::int
  into v_assigned_student_count
  from public.duty_assignments da
  where da.duty_plan_id = v_draft_id;

  perform set_config('duties.privileged_op', 'publish', true);

  if v_prev_active_id is not null then
    update public.duty_plans
    set status = 'archived'
    where id = v_prev_active_id;
  end if;

  update public.duty_plans
  set
    status = 'active',
    published_at = v_published_at,
    published_by = v_actor
  where id = v_draft_id;

  perform set_config('duties.privileged_op', '', true);

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'duty_plans',
    v_draft_id,
    'insert',
    v_actor,
    v_actor_email,
    null,
    jsonb_build_object(
      'id', v_draft_id,
      'title', v_draft_title,
      'status', 'active',
      'published_at', v_published_at,
      'published_by', v_actor,
      'archived_plan_id', v_prev_active_id,
      'covered_duty_type_count', v_covered_count,
      'unassigned_duty_type_count', v_unassigned_count,
      'assigned_student_count', v_assigned_student_count
    )
  );

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  select
    'duty_assignments',
    (e ->> 'student_id')::bigint,
    case
      when jsonb_array_length(e -> 'previous_duty_type_ids') = 0 then 'insert'
      when jsonb_array_length(e -> 'duty_type_ids') = 0 then 'delete'
      else 'update'
    end,
    v_actor,
    v_actor_email,
    case
      when jsonb_array_length(e -> 'previous_duty_type_ids') = 0 then null
      else jsonb_build_object(
        'duty_plan_id', v_prev_active_id,
        'duty_plan_title', v_prev_active_title,
        'student_id', (e ->> 'student_id')::bigint,
        'duty_type_ids', e -> 'previous_duty_type_ids',
        'duty_names', e -> 'previous_duty_names'
      )
    end,
    case
      when jsonb_array_length(e -> 'duty_type_ids') = 0 then null
      else jsonb_build_object(
        'duty_plan_id', v_draft_id,
        'duty_plan_title', v_draft_title,
        'student_id', (e ->> 'student_id')::bigint,
        'duty_type_ids', e -> 'duty_type_ids',
        'duty_names', e -> 'duty_names'
      )
    end
  from jsonb_array_elements(v_audit_changes) e;

  return jsonb_build_object(
    'plan_id', v_draft_id,
    'archived_plan_id', v_prev_active_id,
    'changed_students', v_changed
  );
end;
$$;

create or replace function public.retire_duty_type(p_id bigint, p_retired boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor             uuid := auth.uid();
  v_actor_email       text;
  v_duty_type_name    text;
  v_active_plan_id    bigint;
  v_active_plan_title text;
  v_draft_plan_id     bigint;
  v_active_cleared    int := 0;
  v_draft_cleared     int := 0;
  v_removed_students  bigint[] := '{}'::bigint[];
  v_affected_students jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only admins can retire or restore Duty types.'
      using errcode = 'insufficient_privilege';
  end if;

  update public.duty_types
  set retired_at = case when p_retired then coalesce(retired_at, now()) else null end
  where id = p_id
  returning name into v_duty_type_name;

  if not found then
    raise exception 'No Duty type with this id.'
      using errcode = 'invalid_parameter_value';
  end if;

  if p_retired then
    select id, title into v_active_plan_id, v_active_plan_title
    from public.duty_plans
    where status = 'active'
    for update;

    select id into v_draft_plan_id
    from public.duty_plans
    where status = 'draft'
    for update;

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
      select coalesce(array_agg(student_id order by student_id), '{}'::bigint[])
      into v_removed_students
      from deleted;

      v_active_cleared := cardinality(v_removed_students);

      if v_active_cleared > 0 then
        select p.email into v_actor_email
        from public.profiles p
        where p.id = v_actor;

        insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
        select
          'duty_assignments',
          s_id,
          'delete',
          v_actor,
          v_actor_email,
          jsonb_build_object(
            'duty_plan_id', v_active_plan_id,
            'duty_plan_title', v_active_plan_title,
            'student_id', s_id,
            'duty_type_ids', jsonb_build_array(p_id),
            'duty_names', jsonb_build_array(v_duty_type_name),
            'duty_type_id', p_id,
            'duty_type_name', v_duty_type_name,
            'reason', 'duty_type_retired'
          ),
          null
        from unnest(v_removed_students) as s_id
        order by s_id;

        with remaining as (
          select
            da.student_id,
            array_agg(da.duty_type_id order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id) as duty_type_ids,
            array_agg(dt.name order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id) as duty_names
          from public.duty_assignments da
          join public.duty_types dt on dt.id = da.duty_type_id
          join public.duty_areas ar on ar.id = dt.area_id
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
