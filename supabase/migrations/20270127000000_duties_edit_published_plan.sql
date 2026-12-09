-- Duties: edit a published Duty plan (Spec #244, Ticket #247, ADR 0014).
--
-- edit_published_duty_plan(plan_id, expected_updated_at, title, published_at, assignments) replaces
-- a published plan's full assignment set and, when given, its title and publish time, in one step.
-- One function serves both published states:
--   - an archived plan (Ticket #247): title, publish time and assignments; nobody is notified;
--   - the active plan (Ticket #248): title and assignments; the publish time is locked. The result's
--     `changed_students` lists the active Students whose Duties changed, for the server command to
--     notify after commit (same as publish_duty_plan_draft()).
--
-- Arguments:
--   p_title         null keeps the title; '' (or blank) clears it; anything else is trimmed.
--   p_published_at  null keeps the publish time. A different one must stay earlier than the active
--                   plan's (or not be in the future when no plan is active). Round numbers come only
--                   from `published_at asc, id asc`, so a new time renumbers the rounds.
--   p_assignments   the full new assignment set, [{ student_id, duty_type_id }] (duplicates ignored);
--                   null keeps the assignments. Only pairs that are not on the plan yet are checked:
--                   existing assignments of inactive Students or retired Duty types may stay (or go).
--
-- Optimistic concurrency: the plan row is locked and its `updated_at` compared with the value the
-- caller's page loaded; every saved edit moves `updated_at` on. A save that changes nothing writes
-- nothing (no History entry, no `updated_at` bump) and returns `changed: false`.
--
-- History (only when something changed):
--   - one `duty_plans` 'update' entry: old/new snapshots of { id, title, status, published_at,
--     published_by, covered_duty_type_count, unassigned_duty_type_count, assigned_student_count },
--     so History lists the old and new title and publish time;
--   - one `duty_assignments` entry per Student whose Duty type set changed;
--   all marked with reason 'published_plan_edited'.
--
-- Returns { plan_id, changed, changed_students } (changed_students is [] for an archived plan).
--
-- Errors (SQLSTATE):
--   42501 insufficient_privilege            caller is not staff
--   P0002 no_data_found                     no plan with this id (deleted elsewhere)
--   55000 object_not_in_prerequisite_state  the plan is the draft
--   DP409 (custom)                          updated_at differs from p_expected_updated_at
--   DP423 (custom)                          a new publish time for the active plan
--   22008 datetime_field_overflow           publish time at/after the active plan's, or future
--   22023 invalid_parameter_value           adds an inactive Student or a retired Duty type
--   23503 foreign_key_violation             unknown Student or Duty type
--   23514 check_violation                   title too long
-- ─────────────────────────────────────────────────────────────

-- 1. Internal: a published plan's History snapshot (plan fields plus coverage counts).
create or replace function public.duty_plan_audit_snapshot(p_plan_id bigint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'title', p.title,
    'status', p.status,
    'published_at', p.published_at,
    'published_by', p.published_by,
    'covered_duty_type_count', (
      select count(*)::int from public.duty_types dt
      where dt.retired_at is null
        and exists (select 1 from public.duty_assignments da where da.duty_plan_id = p.id and da.duty_type_id = dt.id)
    ),
    'unassigned_duty_type_count', (
      select count(*)::int from public.duty_types dt
      where dt.retired_at is null
        and not exists (select 1 from public.duty_assignments da where da.duty_plan_id = p.id and da.duty_type_id = dt.id)
    ),
    'assigned_student_count', (
      select count(distinct da.student_id)::int from public.duty_assignments da where da.duty_plan_id = p.id
    )
  )
  from public.duty_plans p
  where p.id = p_plan_id
$$;

revoke execute on function public.duty_plan_audit_snapshot(bigint) from public, anon, authenticated;

-- 2. Staff command: edit a published Duty plan.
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
  v_plan                public.duty_plans%rowtype;
  v_title               text;
  v_published_at        timestamptz;
  v_active_published_at timestamptz;
  v_before_sets         jsonb;
  v_old_data            jsonb;
  v_changes             jsonb;
  v_assignments_changed boolean := false;
begin
  if not public.is_staff() then
    raise exception 'Only staff can edit a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_plan
  from public.duty_plans
  where id = p_plan_id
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

    -- Serialise with publishing, which moves the active plan's publish time forward.
    select published_at into v_active_published_at
    from public.duty_plans
    where status = 'active'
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
          where da.duty_plan_id = p_plan_id and da.duty_type_id = w.duty_type_id and da.student_id = w.student_id
        )
        and (
          exists (select 1 from public.students s where s.id = w.student_id and not s.is_active)
          or exists (select 1 from public.duty_types dt where dt.id = w.duty_type_id and dt.retired_at is not null)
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
          where da.duty_plan_id = p_plan_id and da.duty_type_id = w.duty_type_id and da.student_id = w.student_id
        )
      )
      or exists (
        select 1 from public.duty_assignments da
        where da.duty_plan_id = p_plan_id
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
  v_old_data := public.duty_plan_audit_snapshot(p_plan_id);

  perform set_config('duties.privileged_op', 'publish', true);

  if v_assignments_changed then
    delete from public.duty_assignments da
    where da.duty_plan_id = p_plan_id
      and not exists (
        select 1 from pg_temp.duty_plan_edit_wanted w
        where w.duty_type_id = da.duty_type_id and w.student_id = da.student_id
      );

    insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
    select p_plan_id, w.duty_type_id, w.student_id
    from pg_temp.duty_plan_edit_wanted w
    where not exists (
      select 1 from public.duty_assignments da
      where da.duty_plan_id = p_plan_id and da.duty_type_id = w.duty_type_id and da.student_id = w.student_id
    );
  end if;

  -- Always written, so `updated_at` moves on and a concurrent editor's save is refused.
  update public.duty_plans
  set title = v_title,
      published_at = v_published_at
  where id = p_plan_id;

  perform set_config('duties.privileged_op', '', true);

  v_changes := public.duty_plan_student_changes(v_before_sets, public.duty_plan_student_sets(p_plan_id));

  perform public.log_duty_plan_change(
    'update',
    p_plan_id,
    v_old_data,
    public.duty_plan_audit_snapshot(p_plan_id),
    v_changes,
    p_plan_id,
    v_plan.title,
    p_plan_id,
    v_title,
    'published_plan_edited'
  );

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

revoke execute on function public.edit_published_duty_plan(bigint, timestamptz, text, timestamptz, jsonb) from public, anon;
grant execute on function public.edit_published_duty_plan(bigint, timestamptz, text, timestamptz, jsonb) to authenticated;
