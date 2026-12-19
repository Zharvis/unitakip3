-- Undo of a fair-assign (#337) in one statement, however many pairs it added: the pairs travel as
-- two arrays instead of one URL filter each, which a large Facility's fair-assign outgrew.
-- Security invoker: the caller's "staff delete draft" policy decides what may go, so only the
-- open draft of the caller's own Facility is touched.
create or replace function public.undo_duty_fair_assign(
  p_plan_id bigint,
  p_student_ids bigint[],
  p_duty_type_ids bigint[]
)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.duty_assignments a
  using unnest(p_student_ids, p_duty_type_ids) as pair(student_id, duty_type_id)
  where a.duty_plan_id = p_plan_id
    and a.student_id = pair.student_id
    and a.duty_type_id = pair.duty_type_id;
$$;

revoke execute on function public.undo_duty_fair_assign(bigint, bigint[], bigint[]) from public, anon;
grant execute on function public.undo_duty_fair_assign(bigint, bigint[], bigint[]) to authenticated;
