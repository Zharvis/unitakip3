-- Coverage's + (#365) adds the Student it picked through one RPC that checks and inserts together.
--
-- The pick runs in the app on what it read, so two presses on different Duty types at once could
-- both pick the same Student with no Duty; the plain insert only conflicts on the same
-- (plan, Duty type, Student). add_duty_fair_assignment locks the open draft row, as
-- set_draft_student_duties does, so presses and cell edits on one draft run one after another, then
-- refuses with unique_violation (23505, "already assigned") when the Student already holds any
-- assignment there, a Rep included.
--
-- Security invoker: RLS and duty_assignments_guard still decide what may be inserted. Adds a
-- function only; no existing data changes.

create function public.add_duty_fair_assignment(
  p_draft_id bigint,
  p_student_id bigint,
  p_duty_type_id bigint
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_staff() then
    raise exception 'Only staff can edit draft Duty assignments.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1
  from public.duty_plans
  where id = p_draft_id and status = 'draft'
  for update;

  if not found then
    raise exception 'Open draft Duty plan not found.'
      using errcode = 'no_data_found';
  end if;

  if exists (
    select 1
    from public.duty_assignments
    where duty_plan_id = p_draft_id and student_id = p_student_id
  ) then
    raise exception 'The Student already has a Duty in this draft.'
      using errcode = 'unique_violation';
  end if;

  insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  values (p_draft_id, p_duty_type_id, p_student_id);
end;
$$;

revoke execute on function public.add_duty_fair_assignment(bigint, bigint, bigint) from public, anon;
grant execute on function public.add_duty_fair_assignment(bigint, bigint, bigint) to authenticated;
