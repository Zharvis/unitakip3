-- ─────────────────────────────────────────────────────────────
-- Travel time (see docs/CONTEXT.md): how long a Student takes between the Facility and Uni, one
-- duration both ways, in whole minutes from 1 to 180. Null means not set; there is no 0.
--
-- Staff and admins write it through the existing "staff update" policy on students. A Student
-- account reads its own through "student own read" and has no update policy, so it can't change
-- it. It is not part of a Uni plan submission.
-- ─────────────────────────────────────────────────────────────
alter table public.students
  add column travel_minutes smallint check (travel_minutes between 1 and 180);

-- Column-level grant (see 20261118000000_student_accounts.sql): new columns must be added to it.
grant select (travel_minutes) on public.students to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Audit: setting a Travel time, on a new Student or an existing one, goes into audit_log, so
-- History shows it with who made it. Only Travel time is logged, not other changes to the
-- Student: the snapshots hold just `student_id` and `travel_minutes` (never the staff notes),
-- under their own table_name 'student_travel_time'.
-- ─────────────────────────────────────────────────────────────
create function public.write_travel_time_audit()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'student_travel_time',
    new.id,
    lower(tg_op),
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    case when tg_op = 'UPDATE' then jsonb_build_object('student_id', old.id, 'travel_minutes', old.travel_minutes) end,
    jsonb_build_object('student_id', new.id, 'travel_minutes', new.travel_minutes)
  );
  return null;
end;
$$;

revoke execute on function public.write_travel_time_audit() from public, anon, authenticated;

create trigger write_travel_time_audit_insert
  after insert on public.students
  for each row
  when (new.travel_minutes is not null)
  execute function public.write_travel_time_audit();

create trigger write_travel_time_audit
  after update of travel_minutes on public.students
  for each row
  when (old.travel_minutes is distinct from new.travel_minutes)
  execute function public.write_travel_time_audit();
