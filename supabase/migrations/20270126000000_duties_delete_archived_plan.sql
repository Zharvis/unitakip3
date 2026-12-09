-- Duties: delete an archived Duty plan (Spec #244, Ticket #249, ADR 0014).
--
-- delete_archived_duty_plan(plan_id, expected_updated_at) deletes one archived Duty plan and (by
-- cascade) its assignments, so a wrong or duplicate round stops counting toward fairness. Round
-- numbers come only from `published_at asc, id asc`, so every later round is renumbered on read.
-- The active plan is never deleted (publishing a new round is the only way to replace it), and the
-- shared draft has its own discard.
--
-- History (the plan is gone afterwards, so every entry carries its own snapshot):
--   - one `duty_plans` entry, action 'delete', old_data = { id, title, status, published_at,
--     published_by, assigned_student_count, assignments: [{ student_id, duty_type_ids, duty_names }] };
--   - one `duty_assignments` 'delete' entry per Student on the plan (so it shows in that Student's
--     History), old_data = { duty_plan_id, duty_plan_title, duty_plan_published_at, student_id,
--     duty_type_ids, duty_names, reason: 'duty_plan_deleted' }.
--
-- Optimistic concurrency: the plan row is locked and its `updated_at` compared with the value the
-- caller's page loaded. A plan changed (or deleted) since then refuses the delete, changing nothing.
--
-- Errors (SQLSTATE):
--   42501 insufficient_privilege          caller is not staff
--   P0002 no_data_found                   no plan with this id (already deleted elsewhere)
--   55000 object_not_in_prerequisite_state the plan is the active plan or the draft
--   DP409 (custom)                        updated_at differs from p_expected_updated_at. Not
--         serialization_failure: PostgREST answers that with 503, which clients retry.
-- ─────────────────────────────────────────────────────────────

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
  v_plan        public.duty_plans%rowtype;
  v_sets        jsonb;
  v_actor       uuid := auth.uid();
  v_actor_email text;
begin
  if not public.is_staff() then
    raise exception 'Only staff can delete a Duty plan.'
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
    '[]'::jsonb,
    null, null, null, null
  );

  select p.email into v_actor_email from public.profiles p where p.id = v_actor;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  select
    'duty_assignments',
    (e ->> 'student_id')::bigint,
    'delete',
    v_actor,
    v_actor_email,
    jsonb_build_object(
      'duty_plan_id', v_plan.id,
      'duty_plan_title', v_plan.title,
      'duty_plan_published_at', v_plan.published_at,
      'student_id', (e ->> 'student_id')::bigint,
      'duty_type_ids', e -> 'duty_type_ids',
      'duty_names', e -> 'duty_names',
      'reason', 'duty_plan_deleted'
    ),
    null
  from jsonb_array_elements(v_sets) with ordinality t(e, ord)
  order by t.ord;
end;
$$;

revoke execute on function public.delete_archived_duty_plan(bigint, timestamptz) from public, anon;
grant execute on function public.delete_archived_duty_plan(bigint, timestamptz) to authenticated;
