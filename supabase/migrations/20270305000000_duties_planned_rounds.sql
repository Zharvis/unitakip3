-- Planned rounds (ADR 0018), part 2: a draft scheduled to publish itself at a chosen time.
-- A Planned round keeps its publish time in `published_at` and whoever scheduled it in
-- `published_by` (the author of its automatic publish).

alter table public.duty_plans
  drop constraint duty_plans_publish_state_check,
  add constraint duty_plans_publish_state_check check (
    (status = 'draft' and published_at is null and published_by is null)
    or (status in ('planned', 'active', 'archived') and published_at is not null)
  );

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

  select id into v_draft_id
  from public.duty_plans
  where facility_id = v_facility_id and status = 'draft'
  for update;

  if v_draft_id is null then
    raise exception 'No open draft Duty plan to schedule.'
      using errcode = 'no_data_found';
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
