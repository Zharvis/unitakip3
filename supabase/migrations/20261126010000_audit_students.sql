-- ─────────────────────────────────────────────────────────────
-- Audit: a Student's own record goes into audit_log, so History shows who created, renamed,
-- deactivated or reactivated, paused or resumed (Outside paused), edited the notes of or deleted
-- a Student, and from what to what (see docs/CONTEXT.md, "Authorship").
--
-- The snapshots hold the Student's own fields under `student_id` (not `id`), so History's student
-- filter matches them like every other student entry. They leave out Travel time, which is
-- logged under its own name (student_travel_time), and the bookkeeping columns. An update that
-- changes none of the snapshot fields (only Travel time or updated_at) writes no entry, so no
-- change is listed twice. A bulk paste inserts one row per Student, so it writes one entry each.
-- ─────────────────────────────────────────────────────────────
-- A Student's snapshot as History shows it (see above). It lives in its own schema, which the API
-- doesn't expose: a public function taking a students row would be served as a computed column.
create schema audit;
revoke all on schema audit from public;

create function audit.student_data(p_student public.students)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('student_id', p_student.id, 'first_name', p_student.first_name,
    'last_name', p_student.last_name, 'notes', p_student.notes, 'is_active', p_student.is_active,
    'outside_paused', p_student.outside_paused)
$$;

revoke execute on function audit.student_data(public.students) from public, anon, authenticated;

create function public.write_student_audit()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_old   jsonb;
  v_new   jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := audit.student_data(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := audit.student_data(new);
  end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'students',
    (coalesce(v_new, v_old) ->> 'student_id')::bigint,
    lower(tg_op),
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    v_old,
    v_new
  );
  return null;
end;
$$;

revoke execute on function public.write_student_audit() from public, anon, authenticated;

create trigger write_student_audit
  after insert or update or delete on public.students
  for each row execute function public.write_student_audit();
