-- Duties: record a past round (Spec #244, Ticket #246, ADR 0014).
--
-- Staff record a round from before the app as an ordinary `archived` Duty plan with a chosen publish
-- time earlier than the active plan's. It fits into the round sequence by that time (round numbers
-- come from `published_at asc, id asc`), counts toward fairness like any published round, never
-- touches the shared draft or the active plan, and notifies nobody.
--
--   record_duty_plan_past_round(title, published_at, assignments) -> new plan id
--
-- Also:
--   - duty_assignments_guard(): security-definer Duty plan commands that set the transaction-local
--     `duties.privileged_op` flag to 'publish' may now add and remove assignments on published plans
--     (they validate Students and Duty types themselves). Every other writer is still limited to
--     the open draft.
--   - log_duty_plan_change(..., p_reason): a 10-argument variant that marks every History entry it
--     writes with a `reason` key in the snapshots, so History can label record / edit / delete apart
--     from a publish. The 9-argument helper keeps its signature and now delegates with a null
--     reason (which adds nothing), so publish and other callers are unchanged.
-- ─────────────────────────────────────────────────────────────

-- 1. Assignment guard: allow privileged published-plan writes.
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
  if auth.role() = 'service_role'
     or public.duties_privileged_op('retire', tg_relid)
     or public.duties_privileged_op('publish', tg_relid) then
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

-- 2. log_duty_plan_change() with a reason marker on every entry it writes (null adds nothing).
create function public.log_duty_plan_change(
  p_action              text,
  p_plan_id             bigint,
  p_old_data            jsonb,
  p_new_data            jsonb,
  p_changes             jsonb,
  p_previous_plan_id    bigint,
  p_previous_plan_title text,
  p_next_plan_id        bigint,
  p_next_plan_title     text,
  p_reason              text
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_actor       uuid := auth.uid();
  v_actor_email text;
  v_reason      jsonb := case when p_reason is null then '{}'::jsonb else jsonb_build_object('reason', p_reason) end;
begin
  select p.email into v_actor_email
  from public.profiles p
  where p.id = v_actor;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'duty_plans',
    p_plan_id,
    p_action,
    v_actor,
    v_actor_email,
    case when p_old_data is null then null else p_old_data || v_reason end,
    case when p_new_data is null then null else p_new_data || v_reason end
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
        'duty_plan_id', p_previous_plan_id,
        'duty_plan_title', p_previous_plan_title,
        'student_id', (e ->> 'student_id')::bigint,
        'duty_type_ids', e -> 'previous_duty_type_ids',
        'duty_names', e -> 'previous_duty_names'
      ) || v_reason
    end,
    case
      when jsonb_array_length(e -> 'duty_type_ids') = 0 then null
      else jsonb_build_object(
        'duty_plan_id', p_next_plan_id,
        'duty_plan_title', p_next_plan_title,
        'student_id', (e ->> 'student_id')::bigint,
        'duty_type_ids', e -> 'duty_type_ids',
        'duty_names', e -> 'duty_names'
      ) || v_reason
    end
  from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) with ordinality t(e, ord)
  order by t.ord;
end;
$$;

revoke execute on function public.log_duty_plan_change(text, bigint, jsonb, jsonb, jsonb, bigint, text, bigint, text, text)
  from public, anon, authenticated;

-- The 9-argument helper (Ticket #245) keeps its signature and delegates without a reason.
create or replace function public.log_duty_plan_change(
  p_action              text,
  p_plan_id             bigint,
  p_old_data            jsonb,
  p_new_data            jsonb,
  p_changes             jsonb,
  p_previous_plan_id    bigint,
  p_previous_plan_title text,
  p_next_plan_id        bigint,
  p_next_plan_title     text
)
returns void
language sql
set search_path = ''
as $$
  select public.log_duty_plan_change(
    p_action, p_plan_id, p_old_data, p_new_data, p_changes,
    p_previous_plan_id, p_previous_plan_title, p_next_plan_id, p_next_plan_title, null::text
  );
$$;

revoke execute on function public.log_duty_plan_change(text, bigint, jsonb, jsonb, jsonb, bigint, text, bigint, text)
  from public, anon, authenticated;

-- 3. Staff command: record a past round.
--    p_assignments: JSON array of { student_id, duty_type_id } (duplicates are ignored).
--    Errors: 42501 (not staff), 22008 (publish time missing, at/after the active plan's, or in the
--    future when no plan is active), 22004 (no assignments), 22023 (inactive Student or retired Duty
--    type), 23503 (unknown Student or Duty type), 23514 (title too long).
create function public.record_duty_plan_past_round(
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
  v_actor                  uuid := auth.uid();
  v_title                  text := nullif(btrim(coalesce(p_title, ''), E' \t\r\n'), '');
  v_active_published_at    timestamptz;
  v_plan_id                bigint;
  v_student_ids            bigint[];
  v_duty_type_ids          bigint[];
  v_covered_count          int := 0;
  v_unassigned_count       int := 0;
  v_assigned_student_count int := 0;
begin
  if not public.is_staff() then
    raise exception 'Only staff can record a past round.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Serialise with publishing, which moves the active plan's publish time forward.
  select published_at into v_active_published_at
  from public.duty_plans
  where status = 'active'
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

  if exists (select 1 from public.students where id = any (v_student_ids) and not is_active)
     or exists (select 1 from public.duty_types where id = any (v_duty_type_ids) and retired_at is not null) then
    raise exception 'Only active Students and active Duty types can be assigned.'
      using errcode = 'invalid_parameter_value';
  end if;

  perform set_config('duties.privileged_op', 'publish', true);

  insert into public.duty_plans (status, title, published_at, published_by)
  values ('archived', v_title, p_published_at, v_actor)
  returning id into v_plan_id;

  insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  select distinct v_plan_id, (e ->> 'duty_type_id')::bigint, (e ->> 'student_id')::bigint
  from jsonb_array_elements(p_assignments) e;

  perform set_config('duties.privileged_op', '', true);

  select
    count(*) filter (where exists (
      select 1 from public.duty_assignments da
      where da.duty_plan_id = v_plan_id and da.duty_type_id = dt.id
    ))::int,
    count(*) filter (where not exists (
      select 1 from public.duty_assignments da
      where da.duty_plan_id = v_plan_id and da.duty_type_id = dt.id
    ))::int
  into v_covered_count, v_unassigned_count
  from public.duty_types dt
  where dt.retired_at is null;

  select count(distinct da.student_id)::int
  into v_assigned_student_count
  from public.duty_assignments da
  where da.duty_plan_id = v_plan_id;

  perform public.log_duty_plan_change(
    'insert',
    v_plan_id,
    null,
    jsonb_build_object(
      'id', v_plan_id,
      'title', v_title,
      'status', 'archived',
      'published_at', p_published_at,
      'published_by', v_actor,
      'covered_duty_type_count', v_covered_count,
      'unassigned_duty_type_count', v_unassigned_count,
      'assigned_student_count', v_assigned_student_count
    ),
    public.duty_plan_student_changes('[]'::jsonb, public.duty_plan_student_sets(v_plan_id)),
    null,
    null,
    v_plan_id,
    v_title,
    'past_round_recorded'
  );

  return v_plan_id;
end;
$$;

revoke execute on function public.record_duty_plan_past_round(text, timestamptz, jsonb) from public, anon;
grant execute on function public.record_duty_plan_past_round(text, timestamptz, jsonb) to authenticated;
