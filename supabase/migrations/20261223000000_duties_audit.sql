-- ─────────────────────────────────────────────────────────────
-- Core History auditing for Duty plan publishes and active-plan Duty type retirements
-- (Spec #134, Ticket #139).
--
-- Mirrors Attendance's custom auditing convention: creating, editing, or discarding an
-- unpublished `draft` Duty plan writes ZERO entries to `audit_log` (no triggers on
-- `duty_plans` or `duty_assignments`). Instead:
--
-- 1. `publish_duty_plan_draft()` appends:
--    - one `duty_plans` insert entry capturing title, published_at, covered/unassigned active
--      Duty type counts, and assigned Student count;
--    - one `duty_assignments` entry per changed Student (insert / update / delete) with numeric
--      `student_id` and preserved Duty type IDs & names in canonical display order.
--    Unchanged Students produce zero `duty_assignments` entries.
-- 2. `retire_duty_type(p_id, true)` appends one `duty_assignments` delete entry per Student
--    removed from the `active` plan, preserving numeric `student_id` and the retired Duty
--    type's name snapshot. Draft-only removals produce zero `duty_assignments` entries.
-- 3. This is the one definition of `publish_duty_plan_draft()` and the final one of
--    `retire_duty_type()` (20261220000000_duties_types.sql has its first, catalog-only version).
--    Both bypass the Duty plan guards through `duties.privileged_op` (see
--    20261221000000_duties_plans.sql, section 5).
--
-- `audit_log.row_id` on `duty_assignments` entries is the Student's id, not an assignment row id:
-- one entry summarizes a Student's whole Duty set change (docs/module-conventions.md, Migrations).
--
-- publish_duty_plan_draft(): archives the previous active plan (if any), promotes the open draft
-- to active with authorship and timestamp, blocks if any draft assignment references an inactive
-- Student or retired Duty type, and returns the new plan id, the archived plan id and the active
-- Students whose Duty type set changed (with ordered Duty names).
-- Errors: 42501 (not staff), P0002 (no open draft), 23514 (inactive Student in draft),
-- 55000 (retired Duty type in draft).
--
-- retire_duty_type(): retiring also clears the Duty type from the active plan and open draft
-- (archived plans stay intact) and returns the cleared counts and the affected active Students
-- with their remaining Duty type ids and names.
-- ─────────────────────────────────────────────────────────────

create function public.publish_duty_plan_draft()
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

  -- Serialize concurrent publishes against the singleton draft/active slots.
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

  -- Compute per-Student diff between previous active plan (if any) and incoming draft:
  -- - `v_changed` includes active Students only (returned for Notifications).
  -- - `v_audit_changes` includes every Student whose Duty set changed (including a Student who
  --   was deactivated while holding a Duty on the previous active plan and is now cleared).
  with plan_sets as (
    select
      da.duty_plan_id,
      da.student_id,
      array_agg(da.duty_type_id order by da.duty_type_id) as type_ids_sorted,
      array_agg(da.duty_type_id order by dt.position, dt.name, dt.id) as type_ids_ordered,
      array_agg(dt.name order by dt.position, dt.name, dt.id) as duty_names
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id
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

  -- Coverage counts snapshot at publish time.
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

  -- Record the published plan in Core History.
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

  -- Record one duty_assignments entry per changed Student (student_id stored as JSON number).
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

revoke execute on function public.publish_duty_plan_draft() from public, anon;
grant execute on function public.publish_duty_plan_draft() to authenticated;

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

        -- Audit each active-plan removal with numeric student_id and preserved Duty type name.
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
