-- Keep a deleted Group or Club in the audit log.
--
-- Deleting a group cascades to its plan entries, whose audit rows only carry `group_id`. With the
-- group row gone, History couldn't tell whether those entries belonged to a Group or a Club. The
-- delete snapshot (`old_data`, kind and name included) lets it still label them correctly.
-- Only deletes are logged: while a group exists, History reads it from `groups` itself.
-- Groups deleted before this migration aren't recoverable and still show as an unknown group.

create trigger write_audit_log
  after delete on public.groups
  for each row execute function public.write_audit_log();
