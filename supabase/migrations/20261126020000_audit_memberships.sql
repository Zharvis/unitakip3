-- ─────────────────────────────────────────────────────────────
-- Audit: a student joining or leaving a Group or Club goes into audit_log, so History shows who
-- did it and when (see docs/CONTEXT.md, "Authorship").
--
-- Memberships have no id of their own: their entries use the student's id as row_id and carry the
-- student, the Group or Club and its kind as the snapshot, so History can still say "Club" after
-- the Club was deleted. History only knows joins and leaves: the app moves a student to another
-- Group as a leave and a join, and an update that changes a Membership in place (staff may update
-- group_members directly) is logged the same way, as a leave of the old row and a join of the new
-- one, by the same person at the same time. An update that changes none of the snapshot writes
-- nothing.
--
-- Cascades are logged as they happen: deleting a Student or a Group logs each Membership ending,
-- attributed to whoever deleted it.
-- ─────────────────────────────────────────────────────────────
-- A Membership's snapshot (see above), in the schema the API doesn't expose (see audit_students).
create function audit.membership_data(p_membership public.group_members)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('student_id', p_membership.student_id, 'group_id', p_membership.group_id,
    'group_kind', p_membership.group_kind)
$$;

revoke execute on function audit.membership_data(public.group_members) from public, anon, authenticated;

create function public.write_membership_audit()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_email text := (select p.email from public.profiles p where p.id = v_actor);
  v_old   jsonb;
  v_new   jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := audit.membership_data(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := audit.membership_data(new);
  end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;

  if v_old is not null then
    insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
    values ('group_members', old.student_id, 'delete', v_actor, v_email, v_old, null);
  end if;
  if v_new is not null then
    insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
    values ('group_members', new.student_id, 'insert', v_actor, v_email, null, v_new);
  end if;
  return null;
end;
$$;

revoke execute on function public.write_membership_audit() from public, anon, authenticated;

create trigger write_membership_audit
  after insert or update or delete on public.group_members
  for each row execute function public.write_membership_audit();
