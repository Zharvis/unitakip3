-- ─────────────────────────────────────────────────────────────
-- Atomic Group/Club Archived plan activation RPC (ADR 0007, Ticket #170).
--
-- `activate_group_plan_archive(p_archive bigint, p_outgoing_name text default null) returns jsonb`:
--   Copies every entry from the target Archived plan (`p_archive`) into `group_schedule_entries`
--   for that Group or Club (attributed to the acting Staff user, with per-entry audit logging
--   suppressed), leaving the source Archived plan untouched. If the Group or Club currently has a
--   non-empty active plan, atomically archives the outgoing active plan first (using
--   `p_outgoing_name` or null for the archive-date fallback, writing one `archived` History entry),
--   then writes one clean `activated` `audit_log` entry under `group_plan_archives`.
--
-- Errors:
--   42501 (insufficient_privilege)  — caller is not Staff
--   22023 (invalid_parameter_value) — trimmed `p_outgoing_name` exceeds 120 characters
--   23503 (foreign_key_violation)   — unknown or null `p_archive`
-- ─────────────────────────────────────────────────────────────

create function public.activate_group_plan_archive(
  p_archive       bigint,
  p_outgoing_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor               uuid := auth.uid();
  v_actor_email         text;
  v_outgoing_name       text;
  v_group_id            bigint;
  v_group_kind          public.group_kind;
  v_group_name          text;
  v_archive_name        text;
  v_archived_at         timestamptz;
  v_outgoing_archive_id bigint := null;
  v_activated_count     integer;
begin
  if not public.is_staff() then
    raise exception 'Only staff can activate an archived plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_archive is null then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  v_outgoing_name := nullif(btrim(p_outgoing_name), '');
  if v_outgoing_name is not null and char_length(v_outgoing_name) > 120 then
    raise exception 'Archived plan name can be at most 120 characters.'
      using errcode = 'invalid_parameter_value';
  end if;

  select a.group_id into v_group_id
  from public.group_plan_archives a
  where a.id = p_archive;

  if not found then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  -- Serialize concurrent archive/activate operations for the same Group or Club.
  perform pg_advisory_xact_lock(hashtext('group_plan_archive'), hashtext(v_group_id::text));

  -- Re-verify the target Archived plan after acquiring the per-Group lock.
  select a.name, a.archived_at, g.kind, g.name
  into v_archive_name, v_archived_at, v_group_kind, v_group_name
  from public.group_plan_archives a
  join public.groups g on g.id = a.group_id
  where a.id = p_archive;

  if not found then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if exists (select 1 from public.group_schedule_entries where group_id = v_group_id) then
    v_outgoing_archive_id := public.archive_group_plan(v_group_id, v_outgoing_name);
  end if;

  perform set_config('schedules.suppress_group_plan_audit', 'on', true);
  insert into public.group_schedule_entries
    (group_id, weekday, start_time, end_time, location_id, title)
  select v_group_id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
  from public.group_plan_archive_entries e
  where e.archive_id = p_archive
  order by e.weekday, e.start_time, e.id;
  get diagnostics v_activated_count = row_count;
  perform set_config('schedules.suppress_group_plan_audit', '', true);

  select p.email into v_actor_email
  from public.profiles p
  where p.id = v_actor;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'group_plan_archives',
    p_archive,
    'update',
    v_actor,
    v_actor_email,
    null,
    jsonb_build_object(
      'id', p_archive,
      'group_id', v_group_id,
      'group_kind', v_group_kind,
      'group_name', v_group_name,
      'name', v_archive_name,
      'archived_at', v_archived_at,
      'entry_count', v_activated_count,
      'event', 'activated',
      'outgoing_archive_id', v_outgoing_archive_id
    )
  );

  return jsonb_build_object(
    'activated_entries', v_activated_count,
    'outgoing_archive_id', v_outgoing_archive_id
  );
end;
$$;

revoke execute on function public.activate_group_plan_archive(bigint, text) from public, anon;
grant execute on function public.activate_group_plan_archive(bigint, text) to authenticated;
