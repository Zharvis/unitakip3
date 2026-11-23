-- ─────────────────────────────────────────────────────────────
-- Audit: a student joining or leaving a Group or Club goes into audit_log, so History shows who
-- did it and when (see docs/CONTEXT.md, "Authorship").
--
-- Memberships have no id of their own: their entries use the student's id as row_id and carry the
-- student, the Group or Club and its kind as the snapshot, so History can still say "Club" after
-- the Club was deleted. Only inserts and deletes happen (moving to another Group is a leave and a
-- join), so only those are logged.
--
-- Cascades are logged as they happen: deleting a Student or a Group logs each Membership ending,
-- attributed to whoever deleted it.
-- ─────────────────────────────────────────────────────────────
create function public.write_membership_audit()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_row   public.group_members := case when tg_op = 'DELETE' then old else new end;
  v_data  jsonb := jsonb_build_object(
    'student_id', v_row.student_id, 'group_id', v_row.group_id, 'group_kind', v_row.group_kind
  );
begin
  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'group_members',
    v_row.student_id,
    lower(tg_op),
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    case when tg_op = 'DELETE' then v_data end,
    case when tg_op = 'INSERT' then v_data end
  );
  return null;
end;
$$;

revoke execute on function public.write_membership_audit() from public, anon, authenticated;

create trigger write_membership_audit
  after insert or delete on public.group_members
  for each row execute function public.write_membership_audit();
