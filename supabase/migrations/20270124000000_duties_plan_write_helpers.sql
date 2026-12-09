-- Duties: reusable Duty plan write helpers (Spec #244, Ticket #245, ADR 0014).
--
-- Publishing a Duty plan used to work out, inline, each Student's change between the outgoing and
-- incoming assignments, the `duty_plans` / `duty_assignments` History entries, and which changed
-- Students to notify. These helpers pull each of those out so the later Duty plan write functions
-- (record a past round, edit a published plan, delete an archived plan) reuse them:
--
--   duty_plan_student_sets(plan_id)            -> per-Student Duty type snapshot of one plan
--   duty_plan_student_changes(before, after)   -> per-Student change between two snapshots
--   duty_changes_for_active_students(changes)  -> the changes whose Students get a Notification
--   log_duty_plan_change(action, ...)          -> the plan-level and per-Student History entries
--
-- They are internal: only the `security definer` Duty plan commands call them, so client roles
-- can't execute them. publish_duty_plan_draft() is rewritten on top of them and behaves exactly as
-- before (same checks, return shape, History entries and Notifications).
-- ─────────────────────────────────────────────────────────────

-- 1. Snapshot of one plan's assignments: a JSON array ordered by student_id of
--    { student_id, duty_type_ids, duty_names }, Duty types in canonical Duty order
--    (area position, area name, area id, type position, type name, type id).
--    A null or empty plan gives '[]'.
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
        'duty_type_ids', to_jsonb(array_agg(da.duty_type_id order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id)),
        'duty_names', to_jsonb(array_agg(dt.name order by ar.position, ar.name, ar.id, dt.position, dt.name, dt.id))
      ) as snapshot
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id
    join public.duty_areas ar on ar.id = dt.area_id
    where da.duty_plan_id = p_plan_id
    group by da.student_id
  ) s;
$$;

revoke execute on function public.duty_plan_student_sets(bigint) from public, anon, authenticated;

-- 2. Per-Student change between two snapshots (as returned by duty_plan_student_sets, or built the
--    same way). Only Students whose Duty type SET differs are listed, ordered by student_id; Students
--    missing from public.students are skipped. Each entry:
--      { student_id,
--        duty_type_ids, duty_names,                    -- after (snapshot order kept)
--        previous_duty_type_ids, previous_duty_names,  -- before
--        added_duty_type_ids, added_duty_names,        -- in after, not before (after's order)
--        removed_duty_type_ids, removed_duty_names }   -- in before, not after (before's order)
create or replace function public.duty_plan_student_changes(p_before jsonb, p_after jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with
  before_sets as (
    select (e ->> 'student_id')::bigint as student_id, e -> 'duty_type_ids' as ids, e -> 'duty_names' as names
    from jsonb_array_elements(coalesce(p_before, '[]'::jsonb)) e
  ),
  after_sets as (
    select (e ->> 'student_id')::bigint as student_id, e -> 'duty_type_ids' as ids, e -> 'duty_names' as names
    from jsonb_array_elements(coalesce(p_after, '[]'::jsonb)) e
  ),
  pairs as (
    select
      s.id as student_id,
      coalesce(b.ids, '[]'::jsonb) as before_ids,
      coalesce(b.names, '[]'::jsonb) as before_names,
      coalesce(a.ids, '[]'::jsonb) as after_ids,
      coalesce(a.names, '[]'::jsonb) as after_names
    from public.students s
    left join before_sets b on b.student_id = s.id
    left join after_sets a on a.student_id = s.id
    where b.student_id is not null or a.student_id is not null
  ),
  changed as (
    select p.*
    from pairs p
    where array(select x::bigint from jsonb_array_elements_text(p.before_ids) x order by 1)
          is distinct from
          array(select x::bigint from jsonb_array_elements_text(p.after_ids) x order by 1)
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'student_id', c.student_id,
      'duty_type_ids', c.after_ids,
      'duty_names', c.after_names,
      'previous_duty_type_ids', c.before_ids,
      'previous_duty_names', c.before_names,
      'added_duty_type_ids', coalesce((
        select jsonb_agg(t.id order by t.ord)
        from jsonb_array_elements(c.after_ids) with ordinality t(id, ord)
        where not c.before_ids @> jsonb_build_array(t.id)
      ), '[]'::jsonb),
      'added_duty_names', coalesce((
        select jsonb_agg(c.after_names -> (t.ord::int - 1) order by t.ord)
        from jsonb_array_elements(c.after_ids) with ordinality t(id, ord)
        where not c.before_ids @> jsonb_build_array(t.id)
      ), '[]'::jsonb),
      'removed_duty_type_ids', coalesce((
        select jsonb_agg(t.id order by t.ord)
        from jsonb_array_elements(c.before_ids) with ordinality t(id, ord)
        where not c.after_ids @> jsonb_build_array(t.id)
      ), '[]'::jsonb),
      'removed_duty_names', coalesce((
        select jsonb_agg(c.before_names -> (t.ord::int - 1) order by t.ord)
        from jsonb_array_elements(c.before_ids) with ordinality t(id, ord)
        where not c.after_ids @> jsonb_build_array(t.id)
      ), '[]'::jsonb)
    )
    order by c.student_id
  ), '[]'::jsonb)
  from changed c;
$$;

revoke execute on function public.duty_plan_student_changes(jsonb, jsonb) from public, anon, authenticated;

-- 3. The changes (from duty_plan_student_changes) whose Students are active: the Students that get a
--    `duties_updated` / `duties_cleared` Notification. Order is kept. The Notifications themselves are
--    sent by the server command after commit (notifyAffectedDutyStudents in modules/duties).
create or replace function public.duty_changes_for_active_students(p_changes jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(e order by t.ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) with ordinality t(e, ord)
  join public.students s on s.id = (t.e ->> 'student_id')::bigint
  where s.is_active;
$$;

revoke execute on function public.duty_changes_for_active_students(jsonb) from public, anon, authenticated;

-- 4. History for a Duty plan write, attributed to the calling user:
--    - one `duty_plans` entry (row_id = p_plan_id) with action p_action ('insert' | 'update' |
--      'delete') and the given old/new snapshots;
--    - one `duty_assignments` entry per change (from duty_plan_student_changes), with the action worked
--      out per Student (insert = newly assigned, delete = cleared, update = changed). The `old_data`
--      side refers to p_previous_plan_id / p_previous_plan_title and the `new_data` side to
--      p_next_plan_id / p_next_plan_title (for an edit both ids are the same plan, with old and new title).
--      `student_id` is stored as a JSON number and Duty type names are snapshotted.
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
language plpgsql
set search_path = ''
as $$
declare
  v_actor       uuid := auth.uid();
  v_actor_email text;
begin
  select p.email into v_actor_email
  from public.profiles p
  where p.id = v_actor;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values ('duty_plans', p_plan_id, p_action, v_actor, v_actor_email, p_old_data, p_new_data);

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
      )
    end,
    case
      when jsonb_array_length(e -> 'duty_type_ids') = 0 then null
      else jsonb_build_object(
        'duty_plan_id', p_next_plan_id,
        'duty_plan_title', p_next_plan_title,
        'student_id', (e ->> 'student_id')::bigint,
        'duty_type_ids', e -> 'duty_type_ids',
        'duty_names', e -> 'duty_names'
      )
    end
  from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) with ordinality t(e, ord)
  order by t.ord;
end;
$$;

revoke execute on function public.log_duty_plan_change(text, bigint, jsonb, jsonb, jsonb, bigint, text, bigint, text)
  from public, anon, authenticated;

-- 5. publish_duty_plan_draft() on top of the helpers. Same checks, return shape, History and
--    Notification targets as 20261226000000_duties_areas.sql.
create or replace function public.publish_duty_plan_draft()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor                  uuid := auth.uid();
  v_published_at           timestamptz := now();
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
    v_draft_title
  );

  return jsonb_build_object(
    'plan_id', v_draft_id,
    'archived_plan_id', v_prev_active_id,
    'changed_students', public.duty_changes_for_active_students(v_changes)
  );
end;
$$;
