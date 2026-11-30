-- ─────────────────────────────────────────────────────────────
-- Atomic per-Student draft assignment setter RPC (Spec #147, Ticket #152).
--
-- Replaces all draft Duty assignments for a single Student inside one transaction:
-- - Staff-only (is_staff(), security invoker so RLS + duty_assignments_guard apply).
-- - Locks and verifies p_draft_id is the open `draft` plan (P0002 otherwise).
-- - Allows empty array `{}` to clear all draft assignments for p_student_id (including a
--   now-inactive Student so Staff can remove them cleanly).
-- - Rejects non-empty sets when p_student_id is missing (23503) or inactive (22023), or when
--   any element of p_duty_type_ids is null/missing (23503) or retired (22023).
-- - Deduplicates p_duty_type_ids, deletes removed rows, inserts added rows, and writes ZERO
--   entries to audit_log (auditing remains publish-only).
-- ─────────────────────────────────────────────────────────────

create function public.set_draft_student_duties(
  p_draft_id bigint,
  p_student_id bigint,
  p_duty_type_ids bigint[]
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_student_active boolean;
  v_raw            bigint[] := coalesce(p_duty_type_ids, '{}'::bigint[]);
  v_ids            bigint[];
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

  select is_active into v_student_active
  from public.students
  where id = p_student_id;

  if not found then
    raise exception 'Student not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if exists (select 1 from unnest(v_raw) as x where x is null) then
    raise exception 'Duty type id cannot be null.'
      using errcode = 'foreign_key_violation';
  end if;

  select coalesce(array_agg(distinct x), '{}'::bigint[])
  into v_ids
  from unnest(v_raw) as x;

  if cardinality(v_ids) = 0 then
    delete from public.duty_assignments
    where duty_plan_id = p_draft_id
      and student_id = p_student_id;
    return;
  end if;

  if not v_student_active then
    raise exception 'Only active Students can be assigned to a Duty.'
      using errcode = 'invalid_parameter_value';
  end if;

  if (select count(*) from public.duty_types where id = any(v_ids)) <> cardinality(v_ids) then
    raise exception 'Duty type not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if exists (
    select 1
    from public.duty_types
    where id = any(v_ids) and retired_at is not null
  ) then
    raise exception 'Retired Duty types cannot be assigned.'
      using errcode = 'invalid_parameter_value';
  end if;

  delete from public.duty_assignments
  where duty_plan_id = p_draft_id
    and student_id = p_student_id
    and not (duty_type_id = any(v_ids));

  insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  select p_draft_id, x, p_student_id
  from unnest(v_ids) as x
  on conflict (duty_plan_id, duty_type_id, student_id) do nothing;
end;
$$;

revoke execute on function public.set_draft_student_duties(bigint, bigint, bigint[]) from public, anon;
grant execute on function public.set_draft_student_duties(bigint, bigint, bigint[]) to authenticated;
