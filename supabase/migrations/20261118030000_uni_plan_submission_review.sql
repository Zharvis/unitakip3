-- Staff review Uni plan submissions (see docs/CONTEXT.md, "Uni plan submission" and "Permissions").
--
-- confirm_uni_plan_submission(id) replaces the Student's whole Uni plan with the submitted entries;
-- reject_uni_plan_submission(id, reason) only records the decision. Both are for staff only and
-- only act on a pending submission. They lock the submission, so two reviewers at once can't both
-- decide it: the second one finds it no longer pending.

-- ─────────────────────────────────────────────────────────────
-- confirm_uni_plan_submission(id): staff confirm a pending submission. In one transaction the
-- Student's Uni plan becomes exactly the submitted entries and the submission is marked confirmed.
-- Outside paused is left as it is. The plan changes are audited with the reviewer as the actor.
-- ─────────────────────────────────────────────────────────────
create function public.confirm_uni_plan_submission(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student bigint;
begin
  if not public.is_staff() then
    raise exception 'Only staff can confirm a Uni plan submission.' using errcode = 'insufficient_privilege';
  end if;

  -- Lock the Student first, in the same order as submit_uni_plan(), so a resubmission running at
  -- the same time waits instead of deadlocking.
  select student_id into v_student from public.uni_plan_submissions where id = p_id;
  perform 1 from public.students where id = v_student for update;

  perform 1 from public.uni_plan_submissions where id = p_id and status = 'pending' for update;
  if not found then
    raise exception 'No pending submission with this id.' using errcode = 'no_data_found';
  end if;

  delete from public.student_schedule_entries where student_id = v_student;
  insert into public.student_schedule_entries (student_id, weekday, start_time, end_time, title)
  select v_student, e.weekday, e.start_time, e.end_time, e.title
  from public.uni_plan_submission_entries e
  where e.submission_id = p_id;

  update public.uni_plan_submissions
  set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- reject_uni_plan_submission(id, reason): staff reject a pending submission, with an optional
-- reason the student sees on My week. The Uni plan is unchanged.
-- ─────────────────────────────────────────────────────────────
create function public.reject_uni_plan_submission(p_id bigint, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not public.is_staff() then
    raise exception 'Only staff can reject a Uni plan submission.' using errcode = 'insufficient_privilege';
  end if;
  if length(v_reason) > 500 then
    raise exception 'The reason can be at most 500 characters.' using errcode = 'check_violation';
  end if;

  -- The update locks the row: a concurrent decision waits, then finds it no longer pending.
  update public.uni_plan_submissions
  set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), reason = v_reason
  where id = p_id and status = 'pending';
  if not found then
    raise exception 'No pending submission with this id.' using errcode = 'no_data_found';
  end if;
end;
$$;

revoke execute on function public.confirm_uni_plan_submission(bigint) from public, anon;
revoke execute on function public.reject_uni_plan_submission(bigint, text) from public, anon;
grant execute on function public.confirm_uni_plan_submission(bigint) to authenticated;
grant execute on function public.reject_uni_plan_submission(bigint, text) to authenticated;
