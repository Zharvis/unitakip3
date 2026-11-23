-- ─────────────────────────────────────────────────────────────
-- uni_plan_last_changed(student): when each Student's Uni plan last changed (see docs/CONTEXT.md,
-- "Uni plan"), read from audit_log so nothing has to keep a column in step.
--
-- A change is any audit entry of the Student's Uni plan entries (adding, editing, removing,
-- clearing), or a Uni plan submission being confirmed. Confirming replaces the whole plan, so it
-- counts even when the entries are the same as before, and also when an empty submission is
-- confirmed over an empty plan (which deletes and inserts nothing). Travel time, the
-- outside-paused switch and Holiday mode are audited under other tables and don't count.
--
-- One row per Student: changed_at is null when the plan was never entered. With p_student null,
-- every Student. Staff may ask for anyone; a Student account only for itself (null means
-- itself), because Student accounts can't read audit_log. Everyone else is refused.
-- ─────────────────────────────────────────────────────────────

-- Finds a Student's entries without scanning the log. Snapshots of both tables carry student_id.
create index audit_log_uni_plan_student_idx
  on public.audit_log (((coalesce(new_data, old_data) ->> 'student_id')::bigint), changed_at desc)
  where table_name in ('student_schedule_entries', 'uni_plan_submissions');

create function public.uni_plan_last_changed(p_student bigint default null)
returns table (student_id bigint, changed_at timestamptz)
language plpgsql
stable
security definer   -- Student accounts can't read audit_log; the checks below scope them
set search_path = ''
as $$
declare
  v_own bigint;
begin
  if not public.is_staff() then
    v_own := public.current_student_id();
    if v_own is null or (p_student is not null and p_student <> v_own) then
      raise exception 'Only staff can read when another Student''s Uni plan changed.'
        using errcode = 'insufficient_privilege';
    end if;
    p_student := v_own;
  end if;

  return query
  select s.id, c.changed_at
  from public.students s
  left join (
    select (coalesce(a.new_data, a.old_data) ->> 'student_id')::bigint as student_id,
           max(a.changed_at) as changed_at
    from public.audit_log a
    where (a.table_name = 'student_schedule_entries'
           or (a.table_name = 'uni_plan_submissions'
               and a.old_data ->> 'status' = 'pending'
               and a.new_data ->> 'status' = 'confirmed'))
      and (p_student is null or (coalesce(a.new_data, a.old_data) ->> 'student_id')::bigint = p_student)
    group by 1
  ) c on c.student_id = s.id
  where p_student is null or s.id = p_student;
end;
$$;

revoke execute on function public.uni_plan_last_changed(bigint) from public, anon;
grant execute on function public.uni_plan_last_changed(bigint) to authenticated;
