-- A pending Uni plan submission never outlives the student's access (see docs/CONTEXT.md,
-- "Student account"). The database withdraws it when the Student becomes inactive, when the
-- account link is cleared or moved, or when the User's role changes away from `student` (which
-- clears the link, see keep_student_link()). Deleting the Student removes its submissions and
-- their entries through the foreign keys' `on delete cascade`.
--
-- The withdrawals are audited like any other, with whoever made the change as the actor.
--
-- Lock order. A role change or unlink locks the profiles row (student_id is a unique key) before
-- its trigger runs. submit_uni_plan() therefore takes its key-share lock on the caller's profile
-- before it locks the Student, so the two queue on the profile instead of deadlocking: a
-- submission that got there first is withdrawn by the unlink, one that waited finds no link.

-- ─────────────────────────────────────────────────────────────
-- withdraw_pending_uni_plan_submission(student): withdraws the Student's pending submission, if
-- any. Internal: called by the triggers below and by submit_uni_plan().
-- ─────────────────────────────────────────────────────────────
create function public.withdraw_pending_uni_plan_submission(p_student bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.uni_plan_submissions set status = 'withdrawn'
  where student_id = p_student and status = 'pending';
$$;

revoke execute on function public.withdraw_pending_uni_plan_submission(bigint) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- The Student becomes inactive.
-- ─────────────────────────────────────────────────────────────
create function public.withdraw_submission_on_student_inactive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.withdraw_pending_uni_plan_submission(new.id);
  return null;
end;
$$;

create trigger withdraw_submission_on_student_inactive
  after update of is_active on public.students
  for each row when (old.is_active and not new.is_active)
  execute function public.withdraw_submission_on_student_inactive();

revoke execute on function public.withdraw_submission_on_student_inactive() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- The account link is cleared or moved to another Student: by an admin, by a role change away
-- from `student` (keep_student_link() clears it), or by deleting the User.
-- ─────────────────────────────────────────────────────────────
create function public.withdraw_submission_on_unlink()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.withdraw_pending_uni_plan_submission(old.student_id);
  return null;
end;
$$;

create trigger withdraw_submission_on_unlink
  after update of role, student_id on public.profiles
  for each row when (old.student_id is not null and old.student_id is distinct from new.student_id)
  execute function public.withdraw_submission_on_unlink();

create trigger withdraw_submission_on_profile_delete
  after delete on public.profiles
  for each row when (old.student_id is not null)
  execute function public.withdraw_submission_on_unlink();

revoke execute on function public.withdraw_submission_on_unlink() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- submit_uni_plan(): as before, except that it locks the caller's profile before the Student (see
-- "Lock order" above) and checks the account again once it holds both locks. A deactivation or
-- unlink that committed while it waited would otherwise leave a new pending submission behind.
-- ─────────────────────────────────────────────────────────────
create or replace function public.submit_uni_plan(p_entries jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student bigint := public.current_student_id();
  v_id      bigint;
begin
  if v_student is null then
    raise exception 'Only a Student account can submit a Uni plan.'
      using errcode = 'insufficient_privilege';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'The entries must be a JSON array.' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_array_length(p_entries) > 100 then
    raise exception 'A Uni plan can have at most 100 entries.' using errcode = 'check_violation';
  end if;

  -- The profile first (the key-share lock the insert below needs anyway), then the Student:
  -- serialises submissions of one Student, so two at once can't both find nothing pending.
  perform 1 from public.profiles where id = auth.uid() for key share;
  perform 1 from public.students where id = v_student for update;
  -- Each statement sees what committed before it, so this sees a change we waited for.
  if public.current_student_id() is distinct from v_student then
    raise exception 'This account no longer has a Student.' using errcode = 'insufficient_privilege';
  end if;

  perform public.withdraw_pending_uni_plan_submission(v_student);

  insert into public.uni_plan_submissions (student_id, submitted_by)
  values (v_student, auth.uid())
  returning id into v_id;

  -- Bad weekdays and times fail the table's checks or the casts.
  insert into public.uni_plan_submission_entries (submission_id, weekday, start_time, end_time, title)
  select v_id, (e ->> 'weekday')::smallint, (e ->> 'start_time')::time, (e ->> 'end_time')::time,
         nullif(btrim(e ->> 'title'), '')
  from jsonb_array_elements(p_entries) e;

  return v_id;
end;
$$;
