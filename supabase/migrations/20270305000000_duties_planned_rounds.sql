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
