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
