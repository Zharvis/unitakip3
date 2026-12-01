-- ─────────────────────────────────────────────────────────────
-- Archived plan name rules and activation confirmation (ADR 0007, review of #167).
--
-- 1. One name rule shared with the app (modules/schedules/archive-name.ts): trimmed of spaces,
--    tabs and line breaks (`btrim(name, E' \t\r\n')`, as Duty names), blank means none, at most
--    120 characters counted by `char_length` (code points). The table check and both RPCs use it.
-- 2. `activate_group_plan_archive` gains `p_replace_active boolean default false`. When the
--    Group or Club's active plan has entries (checked under the per-Group advisory lock) and the
--    caller did not confirm replacing it, it raises 55000 (object_not_in_prerequisite_state) and
--    changes nothing, so a page that thought the active plan was empty always gets the
--    outgoing-name prompt.
--
-- Errors of `activate_group_plan_archive(p_archive, p_outgoing_name, p_replace_active)`:
--   42501 (insufficient_privilege)           — caller is not Staff
--   22023 (invalid_parameter_value)          — trimmed `p_outgoing_name` exceeds 120 characters
--   23503 (foreign_key_violation)            — unknown or null `p_archive`
--   55000 (object_not_in_prerequisite_state) — active plan has entries and `p_replace_active` is not true
-- ─────────────────────────────────────────────────────────────

alter table public.group_plan_archives drop constraint group_plan_archives_name_check;
alter table public.group_plan_archives add constraint group_plan_archives_name_check check (
  name is null
  or (btrim(name, E' \t\r\n') <> '' and name = btrim(name, E' \t\r\n') and char_length(name) <= 120)
);

create or replace function public.archive_group_plan(p_group bigint, p_name text default null)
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

  v_name := nullif(btrim(p_name, E' \t\r\n'), '');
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

-- Grants on archive_group_plan(bigint, text) are unchanged by `create or replace`.

drop function public.activate_group_plan_archive(bigint, text);

create function public.activate_group_plan_archive(
  p_archive        bigint,
  p_outgoing_name  text default null,
  p_replace_active boolean default false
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

  v_outgoing_name := nullif(btrim(p_outgoing_name, E' \t\r\n'), '');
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
    -- Checked under the lock: a caller that saw an empty active plan has not confirmed replacing
    -- (and naming) the entries that appeared since.
    if not coalesce(p_replace_active, false) then
      raise exception 'Active plan has entries; confirm replacing it.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;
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

revoke execute on function public.activate_group_plan_archive(bigint, text, boolean) from public, anon;
grant execute on function public.activate_group_plan_archive(bigint, text, boolean) to authenticated;
