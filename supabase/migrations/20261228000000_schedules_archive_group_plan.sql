-- ─────────────────────────────────────────────────────────────
-- Atomic Group/Club plan archiving RPC (ADR 0007, Ticket #169).
--
-- `archive_group_plan(p_group bigint, p_name text default null) returns bigint`:
--   Snapshots every active entry of `p_group` into a new immutable `group_plan_archives` /
--   `group_plan_archive_entries` record, clears `group_schedule_entries` for `p_group` with
--   per-entry audit logging suppressed, and writes one clean `audit_log` entry under
--   `group_plan_archives`.
--
-- Errors:
--   42501 (insufficient_privilege)           — caller is not Staff
--   22023 (invalid_parameter_value)          — trimmed `p_name` exceeds 120 characters
--   23503 (foreign_key_violation)            — unknown or null `p_group`
--   55000 (object_not_in_prerequisite_state) — Group/Club has 0 active plan entries
-- ─────────────────────────────────────────────────────────────

create function public.archive_group_plan(p_group bigint, p_name text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor       uuid := auth.uid();
  v_actor_email text;
  v_archived_at timestamptz := now();
  v_name        text;
  v_group_kind  public.group_kind;
  v_group_name  text;
  v_archive_id  bigint;
  v_entry_count integer;
begin
  if not public.is_staff() then
    raise exception 'Only staff can archive a plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_group is null then
    raise exception 'Group not found.'
      using errcode = 'foreign_key_violation';
  end if;

  v_name := nullif(btrim(p_name), '');
  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'Archived plan name can be at most 120 characters.'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Serialize concurrent archive/activate operations for the same Group or Club.
  perform pg_advisory_xact_lock(hashtext('group_plan_archive'), hashtext(p_group::text));

  select g.kind, g.name into v_group_kind, v_group_name
  from public.groups g
  where g.id = p_group;

  if not found then
    raise exception 'Group not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if not exists (select 1 from public.group_schedule_entries where group_id = p_group) then
    raise exception 'Active plan has no entries to archive.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  insert into public.group_plan_archives (group_id, name, archived_at)
  values (p_group, v_name, v_archived_at)
  returning id into v_archive_id;

  insert into public.group_plan_archive_entries
    (archive_id, weekday, start_time, end_time, location_id, title)
  select v_archive_id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
  from public.group_schedule_entries e
  where e.group_id = p_group
  order by e.weekday, e.start_time, e.id;
  get diagnostics v_entry_count = row_count;

  perform set_config('schedules.suppress_group_plan_audit', 'on', true);
  delete from public.group_schedule_entries where group_id = p_group;
  perform set_config('schedules.suppress_group_plan_audit', '', true);

  select p.email into v_actor_email
  from public.profiles p
  where p.id = v_actor;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'group_plan_archives',
    v_archive_id,
    'insert',
    v_actor,
    v_actor_email,
    null,
    jsonb_build_object(
      'id', v_archive_id,
      'group_id', p_group,
      'group_kind', v_group_kind,
      'group_name', v_group_name,
      'name', v_name,
      'archived_at', v_archived_at,
      'entry_count', v_entry_count,
      'event', 'archived'
    )
  );

  return v_archive_id;
end;
$$;

revoke execute on function public.archive_group_plan(bigint, text) from public, anon;
grant execute on function public.archive_group_plan(bigint, text) to authenticated;
