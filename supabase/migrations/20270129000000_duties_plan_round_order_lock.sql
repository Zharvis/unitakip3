-- Duties: serialise the Duty plan commands that date rounds (Spec #244, ADR 0014).
--
-- Round numbers come from `published_at asc, id asc`, and ADR 0014 keeps every archived round
-- dated before the active plan. record_duty_plan_past_round() and edit_published_duty_plan() check a
-- chosen publish time against the active plan's by locking that row `for update`, but when no plan
-- is active there is no row to lock: a concurrent publish could then commit an active plan dated
-- before the past round. And publish dated the plan with now(), the start of its transaction, which
-- can be earlier than a round committed while it waited.
--
--   lock_duty_plan_round_order()  -> transaction-scoped advisory lock taken first (before any row
--                                    lock) by publish_duty_plan_draft(), record_duty_plan_past_round(),
--                                    edit_published_duty_plan() and delete_archived_duty_plan().
--   publish_duty_plan_draft()     -> dates the plan with clock_timestamp() once it holds the lock.
--
-- Also:
--   - log_duty_plan_change(..., p_reason): every per-Student `duty_assignments` entry now names its
--     round by `duty_plan_published_at` as well as `duty_plan_title`, so History can show an
--     untitled round by its publish time. The time comes from the plan-level snapshot when the side
--     refers to the logged plan itself, else from the plan row.
--   - delete_archived_duty_plan() writes its per-Student entries through log_duty_plan_change() with
--     reason 'duty_plan_deleted', so the plan-level entry carries the reason too.
--   - The 9-argument log_duty_plan_change() is dropped: every caller passes a reason (null for publish).
--
-- The commands still bypass the Duty plan guards with `duties.privileged_op = 'publish'`: the flag
-- names the guard bypass ("a security-definer Duty plan command that checks its own writes"), not
-- the publish command alone. Renaming it would mean redefining both guards for no behaviour change.
-- ─────────────────────────────────────────────────────────────

-- 1. The round order lock. Advisory key pair: (hashtext('public.duty_plans'), hashtext('round_sequence')).
create or replace function public.lock_duty_plan_round_order()
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtext('public.duty_plans'), hashtext('round_sequence'));
$$;

revoke execute on function public.lock_duty_plan_round_order() from public, anon, authenticated;

-- 2. History helper: per-Student entries also carry the round's publish time.
create or replace function public.log_duty_plan_change(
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
  v_previous_at jsonb;
  v_next_at     jsonb;
begin
  select p.email into v_actor_email
  from public.profiles p
  where p.id = v_actor;

  -- The logged plan's own snapshots hold its publish time before and after (it may be gone or
  -- re-dated by now); another plan (the one a publish archives) is read from its row.
  v_previous_at := case
    when p_previous_plan_id is null then null
    when p_previous_plan_id = p_plan_id then p_old_data -> 'published_at'
    else (select to_jsonb(dp.published_at) from public.duty_plans dp where dp.id = p_previous_plan_id)
  end;
  v_next_at := case
    when p_next_plan_id is null then null
    when p_next_plan_id = p_plan_id then p_new_data -> 'published_at'
    else (select to_jsonb(dp.published_at) from public.duty_plans dp where dp.id = p_next_plan_id)
  end;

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
        'duty_plan_published_at', coalesce(v_previous_at, 'null'::jsonb),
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
        'duty_plan_published_at', coalesce(v_next_at, 'null'::jsonb),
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

drop function public.log_duty_plan_change(text, bigint, jsonb, jsonb, jsonb, bigint, text, bigint, text);

-- 3. Publish: take the lock first, then date the plan.
create or replace function public.publish_duty_plan_draft()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor                  uuid := auth.uid();
  v_published_at           timestamptz;
  v_draft_id               bigint;
  v_draft_title            text;
  v_prev_active_id         bigint;
  v_prev_active_title      text;
  v_covered_count          int := 0;
  v_unassigned_count       int := 0;
  v_assigned_student_count int := 0;
  v_changes                jsonb := '[]'::jsonb;
begin
  if not public.is_staff() then
    raise exception 'Only staff can publish a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  perform public.lock_duty_plan_round_order();
  -- After the lock, so the plan is dated after any past round or re-dated round committed meanwhile.
  v_published_at := clock_timestamp();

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

  v_changes := public.duty_plan_student_changes(
    public.duty_plan_student_sets(v_prev_active_id),
    public.duty_plan_student_sets(v_draft_id)
  );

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

  perform public.log_duty_plan_change(
    'insert',
    v_draft_id,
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
    ),
    v_changes,
    v_prev_active_id,
    v_prev_active_title,
    v_draft_id,
    v_draft_title,
    null
  );

  return jsonb_build_object(
    'plan_id', v_draft_id,
    'archived_plan_id', v_prev_active_id,
    'changed_students', public.duty_changes_for_active_students(v_changes)
  );
end;
$$;

-- 4. Record a past round: take the lock before reading the active plan's publish time.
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

  -- Serialise with publishing (and other re-dating commands), also when no plan is active.
  perform public.lock_duty_plan_round_order();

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

-- 5. Edit a published plan: take the lock before the plan row and the active plan's publish time.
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

  -- Serialise with publishing (and other re-dating commands), also when no plan is active.
  perform public.lock_duty_plan_round_order();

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

-- 6. Delete an archived plan: take the lock; History through log_duty_plan_change() with a reason.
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
  v_plan public.duty_plans%rowtype;
  v_sets jsonb;
begin
  if not public.is_staff() then
    raise exception 'Only staff can delete a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  perform public.lock_duty_plan_round_order();

  select * into v_plan
  from public.duty_plans
  where id = p_plan_id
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

  v_sets := public.duty_plan_student_sets(p_plan_id);

  -- The Duty plan guard lets only the owner's privileged writes touch a published plan. Assignments
  -- go with the plan by cascade (the assignment guard allows removals once their plan is gone).
  perform set_config('duties.privileged_op', 'publish', true);
  delete from public.duty_plans where id = p_plan_id;
  perform set_config('duties.privileged_op', '', true);

  -- One 'delete' duty_plans entry with the plan's snapshot, and one 'delete' duty_assignments entry
  -- per Student on it (so it shows in that Student's History), all with reason 'duty_plan_deleted'.
  perform public.log_duty_plan_change(
    'delete',
    p_plan_id,
    jsonb_build_object(
      'id', v_plan.id,
      'title', v_plan.title,
      'status', v_plan.status,
      'published_at', v_plan.published_at,
      'published_by', v_plan.published_by,
      'assigned_student_count', jsonb_array_length(v_sets),
      'assignments', v_sets
    ),
    null,
    public.duty_plan_student_changes(v_sets, '[]'::jsonb),
    p_plan_id,
    v_plan.title,
    null,
    null,
    'duty_plan_deleted'
  );
end;
$$;
