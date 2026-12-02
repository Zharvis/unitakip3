-- ─────────────────────────────────────────────────────────────
-- Rename and permanently delete Group/Club Archived plans (ADR 0007, Ticket #171).
--
-- 1. Grant Staff (`is_staff()`) UPDATE and DELETE on `group_plan_archives` via RLS (denying
--    Student accounts, pending users, and anon). Immutable metadata (`group_id`, `archived_at`,
--    `created_by`) remains locked by `set_group_plan_archive_authorship()`, and
--    `group_plan_archive_entries` remains strictly immutable (SELECT-only for Staff).
-- 2. Custom audit triggers on `group_plan_archives`:
--    - UPDATE: writes one `audit_log` entry when `name` changes (skipping no-ops and bookkeeping
--      updates), carrying before/after `name`, `group_id`, `group_kind`, `group_name`,
--      `archived_at`, `entry_count`, and `event = 'renamed'`.
--    - DELETE: captures `entry_count` in a BEFORE DELETE trigger before `ON DELETE CASCADE`
--      removes `group_plan_archive_entries`, and skips per-archive delete logging when the parent
--      Group/Club itself is being cascade-deleted (via `audit.deleting_groups`).
-- ─────────────────────────────────────────────────────────────

grant update, delete on public.group_plan_archives to authenticated;

create policy "staff update" on public.group_plan_archives
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

create policy "staff delete" on public.group_plan_archives
  for delete to authenticated
  using ((select public.is_staff()));

create function public.remember_deleting_group_plan_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleting_groups jsonb;
  v_counts          jsonb;
  v_entry_count     integer;
begin
  v_deleting_groups := coalesce(nullif(current_setting('audit.deleting_groups', true), '')::jsonb, '{}'::jsonb);
  if v_deleting_groups ? old.group_id::text then
    return old;
  end if;

  select count(*)::int into v_entry_count
  from public.group_plan_archive_entries
  where archive_id = old.id;

  v_counts := coalesce(nullif(current_setting('audit.deleting_group_plan_archive_counts', true), '')::jsonb, '{}'::jsonb);
  perform set_config(
    'audit.deleting_group_plan_archive_counts',
    (v_counts || jsonb_build_object(old.id::text, v_entry_count))::text,
    true
  );
  return old;
end;
$$;
revoke execute on function public.remember_deleting_group_plan_archive() from public, anon, authenticated;

create trigger remember_deleting_group_plan_archive
  before delete on public.group_plan_archives
  for each row execute function public.remember_deleting_group_plan_archive();

create function public.write_group_plan_archive_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor           uuid := auth.uid();
  v_actor_email     text;
  v_group_kind      public.group_kind;
  v_group_name      text;
  v_entry_count     integer;
  v_deleting_groups jsonb;
  v_counts          jsonb;
  v_old             jsonb;
  v_new             jsonb;
begin
  if tg_op = 'UPDATE' then
    -- Only log meaningful name changes; skip no-ops and bookkeeping updates.
    if old.name is not distinct from new.name then
      return null;
    end if;

    select g.kind, g.name into v_group_kind, v_group_name
    from public.groups g
    where g.id = new.group_id;

    select count(*)::int into v_entry_count
    from public.group_plan_archive_entries
    where archive_id = new.id;

    select p.email into v_actor_email
    from public.profiles p
    where p.id = v_actor;

    v_old := jsonb_build_object(
      'id', old.id,
      'group_id', old.group_id,
      'group_kind', v_group_kind,
      'group_name', v_group_name,
      'name', old.name,
      'archived_at', old.archived_at,
      'entry_count', v_entry_count,
      'event', 'renamed'
    );
    v_new := jsonb_build_object(
      'id', new.id,
      'group_id', new.group_id,
      'group_kind', v_group_kind,
      'group_name', v_group_name,
      'name', new.name,
      'archived_at', new.archived_at,
      'entry_count', v_entry_count,
      'event', 'renamed'
    );

    insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
    values ('group_plan_archives', new.id, 'update', v_actor, v_actor_email, v_old, v_new);
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_deleting_groups := coalesce(nullif(current_setting('audit.deleting_groups', true), '')::jsonb, '{}'::jsonb);
    if v_deleting_groups ? old.group_id::text then
      return null;
    end if;

    v_counts := coalesce(nullif(current_setting('audit.deleting_group_plan_archive_counts', true), '')::jsonb, '{}'::jsonb);
    v_entry_count := coalesce((v_counts ->> old.id::text)::int, 0);
    if v_counts ? old.id::text then
      perform set_config('audit.deleting_group_plan_archive_counts', (v_counts - old.id::text)::text, true);
    end if;

    select g.kind, g.name into v_group_kind, v_group_name
    from public.groups g
    where g.id = old.group_id;

    select p.email into v_actor_email
    from public.profiles p
    where p.id = v_actor;

    v_old := jsonb_build_object(
      'id', old.id,
      'group_id', old.group_id,
      'group_kind', v_group_kind,
      'group_name', v_group_name,
      'name', old.name,
      'archived_at', old.archived_at,
      'entry_count', v_entry_count
    );

    insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
    values ('group_plan_archives', old.id, 'delete', v_actor, v_actor_email, v_old, null);
    return null;
  end if;

  return null;
end;
$$;
revoke execute on function public.write_group_plan_archive_audit() from public, anon, authenticated;

create trigger write_group_plan_archive_audit
  after update or delete on public.group_plan_archives
  for each row execute function public.write_group_plan_archive_audit();
