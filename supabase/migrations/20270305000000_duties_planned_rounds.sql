-- Planned rounds (ADR 0018), part 2: a draft scheduled to publish itself at a chosen time.
-- A Planned round keeps its publish time in `published_at` and whoever scheduled it in
-- `published_by` (the author of its automatic publish).

alter table public.duty_plans
  drop constraint duty_plans_publish_state_check,
  add constraint duty_plans_publish_state_check check (
    (status = 'draft' and published_at is null and published_by is null)
    or (status in ('planned', 'active', 'archived') and published_at is not null)
  );

-- Two Planned rounds of a Facility never share a publish time.
create unique index duty_plans_one_planned_per_time_idx
  on public.duty_plans (facility_id, published_at)
  where status = 'planned';

-- Turns the shared draft into a Planned round, freeing the draft slot.
create function public.schedule_duty_plan_draft(p_publish_at timestamptz)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_draft_id    bigint;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can schedule a Duty plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_publish_at is null or p_publish_at <= now() then
    raise exception 'A Planned round must publish in the future.'
      using errcode = 'invalid_parameter_value';
  end if;

  select id into v_draft_id
  from public.duty_plans
  where facility_id = v_facility_id and status = 'draft'
  for update;

  if v_draft_id is null then
    raise exception 'No open draft Duty plan to schedule.'
      using errcode = 'no_data_found';
  end if;

  if exists (
    select 1
    from public.duty_assignments da
    join public.students s on s.id = da.student_id and s.facility_id = v_facility_id
    where da.duty_plan_id = v_draft_id and da.facility_id = v_facility_id and not s.is_active
  ) then
    raise exception 'Remove inactive Students from the draft before scheduling it.'
      using errcode = 'check_violation';
  end if;

  if exists (
    select 1
    from public.duty_assignments da
    join public.duty_types dt on dt.id = da.duty_type_id and dt.facility_id = v_facility_id
    where da.duty_plan_id = v_draft_id and da.facility_id = v_facility_id and dt.retired_at is not null
  ) then
    raise exception 'Remove retired Duty types from the draft before scheduling it.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  perform set_config('duties.privileged_op', 'publish', true);
  update public.duty_plans
  set status = 'planned', published_at = p_publish_at, published_by = auth.uid()
  where id = v_draft_id and facility_id = v_facility_id;
  perform set_config('duties.privileged_op', '', true);

  return v_draft_id;
end;
$$;

revoke execute on function public.schedule_duty_plan_draft(timestamptz) from public, anon;
grant execute on function public.schedule_duty_plan_draft(timestamptz) to authenticated;

-- Publishes every Planned round whose publish time is at or before p_now, in every Facility, in
-- publish-time order (catching up after missed runs). Each keeps its scheduled publish time and
-- scheduler. Active Students whose Duties differ between the plan active before this run and the
-- one active after it get one Duties Notification each, queued for p_now. Run by pg_cron.
create function public.publish_due_planned_rounds(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id    bigint;
  v_round          record;
  v_active_id      bigint;
  v_before_sets    jsonb;
  v_change         jsonb;
  v_names          jsonb;
  v_published      integer := 0;
begin
  for v_facility_id in
    select distinct facility_id
    from public.duty_plans
    where status = 'planned' and published_at <= p_now
    order by facility_id
  loop
    perform public.lock_duty_plan_round_order(v_facility_id);

    select id into v_active_id
    from public.duty_plans
    where facility_id = v_facility_id and status = 'active'
    for update;
    v_before_sets := public.duty_plan_student_sets(v_active_id);

    perform set_config('duties.privileged_op', 'publish', true);
    for v_round in
      select id
      from public.duty_plans
      where facility_id = v_facility_id and status = 'planned' and published_at <= p_now
      order by published_at, id
      for update
    loop
      if v_active_id is not null then
        update public.duty_plans set status = 'archived'
        where id = v_active_id and facility_id = v_facility_id;
      end if;
      update public.duty_plans set status = 'active'
      where id = v_round.id and facility_id = v_facility_id;
      v_active_id := v_round.id;
      v_published := v_published + 1;
    end loop;
    perform set_config('duties.privileged_op', '', true);

    for v_change in
      select e
      from jsonb_array_elements(public.duty_changes_for_active_students(
        public.duty_plan_student_changes(v_before_sets, public.duty_plan_student_sets(v_active_id))
      )) e
    loop
      v_names := coalesce(v_change -> 'duty_names', '[]'::jsonb);
      perform public.settle_notifications(
        'duties', 'duties:student:' || (v_change ->> 'student_id'), v_facility_id
      );
      perform public.schedule_notification(
        p_module             => 'duties',
        p_kind               => case when jsonb_array_length(v_names) > 0 then 'duties_updated' else 'duties_cleared' end,
        p_audience           => 'student',
        p_send_at            => p_now,
        p_audience_entity_id => (v_change ->> 'student_id')::bigint,
        p_params             => case when jsonb_array_length(v_names) > 0
                                  then jsonb_build_object('dutyNames', v_names) else '{}'::jsonb end,
        p_link               => '/me/duties',
        p_settle_key         => 'duties:student:' || (v_change ->> 'student_id'),
        p_facility_id        => v_facility_id
      );
    end loop;
  end loop;

  return v_published;
end;
$$;

revoke execute on function public.publish_due_planned_rounds(timestamptz) from public, anon, authenticated;

-- Retiring a Duty type also clears it from every Planned round (as from the draft and the active plan).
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
    'planned_cleared', v_planned_cleared,
    'affected_students', v_affected_students
  );
end;
$$;

-- Editing a Planned round: its publish time may move to any other future time (ADR 0018).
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
  end if;

  if v_published_at is distinct from v_plan.published_at and v_plan.status = 'planned' then
    if v_published_at <= now() then
      raise exception 'A Planned round must publish in the future.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif v_published_at is distinct from v_plan.published_at then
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

-- Loads a Planned round of the caller's Facility for a staff command, locked, refusing a stale copy.
create function public.lock_planned_round_for_staff(p_plan_id bigint, p_expected_updated_at timestamptz)
returns public.duty_plans
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_plan        public.duty_plans%rowtype;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can change a Planned round.'
      using errcode = 'insufficient_privilege';
  end if;

  perform public.lock_duty_plan_round_order(v_facility_id);

  select * into v_plan
  from public.duty_plans
  where id = p_plan_id and facility_id = v_facility_id
  for update;

  if not found or v_plan.status <> 'planned' then
    raise exception 'Planned round not found.'
      using errcode = 'no_data_found';
  end if;

  if v_plan.updated_at is distinct from p_expected_updated_at then
    raise exception 'The Duty plan changed since it was loaded.'
      using errcode = 'DP409';
  end if;

  return v_plan;
end;
$$;

revoke execute on function public.lock_planned_round_for_staff(bigint, timestamptz) from public, anon, authenticated;

-- Turns a Planned round back into the shared draft (refused while another draft is open).
create function public.unschedule_planned_round(p_plan_id bigint, p_expected_updated_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.duty_plans%rowtype := public.lock_planned_round_for_staff(p_plan_id, p_expected_updated_at);
begin
  perform set_config('duties.privileged_op', 'publish', true);
  update public.duty_plans
  set status = 'draft', published_at = null, published_by = null
  where id = v_plan.id and facility_id = v_plan.facility_id;
  perform set_config('duties.privileged_op', '', true);
end;
$$;

revoke execute on function public.unschedule_planned_round(bigint, timestamptz) from public, anon;
grant execute on function public.unschedule_planned_round(bigint, timestamptz) to authenticated;

-- Publishes a Planned round at once, exactly like publishing the draft: the active plan is archived,
-- the round becomes active at the current time with the caller as publisher, and the active Students
-- whose Duties changed are returned for the app to notify.
create function public.publish_planned_round_now(p_plan_id bigint, p_expected_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan           public.duty_plans%rowtype := public.lock_planned_round_for_staff(p_plan_id, p_expected_updated_at);
  v_published_at   timestamptz := clock_timestamp();
  v_prev_active_id bigint;
  v_changes        jsonb;
begin
  select id into v_prev_active_id
  from public.duty_plans
  where facility_id = v_plan.facility_id and status = 'active'
  for update;

  v_changes := public.duty_plan_student_changes(
    public.duty_plan_student_sets(v_prev_active_id),
    public.duty_plan_student_sets(v_plan.id)
  );

  perform set_config('duties.privileged_op', 'publish', true);
  if v_prev_active_id is not null then
    update public.duty_plans set status = 'archived'
    where id = v_prev_active_id and facility_id = v_plan.facility_id;
  end if;
  update public.duty_plans
  set status = 'active', published_at = v_published_at, published_by = auth.uid()
  where id = v_plan.id and facility_id = v_plan.facility_id;
  perform set_config('duties.privileged_op', '', true);

  return jsonb_build_object(
    'plan_id', v_plan.id,
    'archived_plan_id', v_prev_active_id,
    'changed_students', public.duty_changes_for_active_students(v_changes)
  );
end;
$$;

revoke execute on function public.publish_planned_round_now(bigint, timestamptz) from public, anon;
grant execute on function public.publish_planned_round_now(bigint, timestamptz) to authenticated;

-- Deletes a Planned round (and its assignments). Nobody is notified.
create function public.delete_planned_round(p_plan_id bigint, p_expected_updated_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.duty_plans%rowtype := public.lock_planned_round_for_staff(p_plan_id, p_expected_updated_at);
begin
  perform set_config('duties.privileged_op', 'publish', true);
  delete from public.duty_plans where id = v_plan.id and facility_id = v_plan.facility_id;
  perform set_config('duties.privileged_op', '', true);
end;
$$;

revoke execute on function public.delete_planned_round(bigint, timestamptz) from public, anon;
grant execute on function public.delete_planned_round(bigint, timestamptz) to authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'publish-due-planned-rounds') then
    perform cron.unschedule('publish-due-planned-rounds');
  end if;
  perform cron.schedule(
    'publish-due-planned-rounds',
    '* * * * *',
    'select public.publish_due_planned_rounds()'
  );
end;
$$;
