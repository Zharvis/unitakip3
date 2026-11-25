-- ─────────────────────────────────────────────────────────────
-- Audit: Core Announcements in audit_log (#126, ADR 0006).
--
-- Creating, editing, and removing an Announcement (including ON DELETE CASCADE when a Group or
-- Club is deleted) each append one entry to public.audit_log under table_name = 'announcements'.
-- Bookkeeping-only updates (updated_at / updated_by) write nothing, and expiring past show_until
-- never deletes rows or writes any audit_log entry.
--
-- For Group/Club Announcements (audience_type = 'group'), snapshots carry group_kind and
-- group_name so History keeps reading accurately as a Group or Club Announcement even after that
-- Group or Club is deleted. Because Postgres removes the parent public.groups row before firing
-- ON DELETE CASCADE on public.announcements, a BEFORE DELETE trigger on public.groups captures the
-- deleting Group/Club's kind and name in a transaction-local setting for the cascade trigger.
-- ─────────────────────────────────────────────────────────────

create function audit.announcement_data(
  p_announcement public.announcements,
  p_group_kind   text default null,
  p_group_name   text default null
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'title', p_announcement.title,
    'body', p_announcement.body,
    'audience_type', p_announcement.audience_type::text,
    'group_id', p_announcement.group_id,
    'show_until', p_announcement.show_until
  ) || case
    when p_announcement.group_id is not null then
      jsonb_build_object('group_kind', p_group_kind, 'group_name', p_group_name)
    else '{}'::jsonb
  end
$$;

revoke execute on function audit.announcement_data(public.announcements, text, text)
  from public, anon, authenticated;

-- Capture a Group or Club's kind and current name before Postgres removes the row and cascades
-- DELETE to child Announcements (handles both single- and multi-row deletes, and recent renames).
create function audit.remember_deleting_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing jsonb;
begin
  v_existing := coalesce(nullif(current_setting('audit.deleting_groups', true), '')::jsonb, '{}'::jsonb);
  perform set_config(
    'audit.deleting_groups',
    (v_existing || jsonb_build_object(
      old.id::text,
      jsonb_build_object('kind', old.kind::text, 'name', old.name)
    ))::text,
    true
  );
  return old;
end;
$$;

revoke execute on function audit.remember_deleting_group() from public, anon, authenticated;

create trigger remember_deleting_group
  before delete on public.groups
  for each row execute function audit.remember_deleting_group();

create function public.write_announcement_audit()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor      uuid := auth.uid();
  v_email      text := (select p.email from public.profiles p where p.id = v_actor);
  v_group_id   bigint;
  v_group_kind text;
  v_group_name text;
  v_deleting   jsonb;
  v_old        jsonb;
  v_new        jsonb;
begin
  -- Skip updates that changed none of the Announcement's user-facing fields (e.g. bookkeeping-only).
  if tg_op = 'UPDATE'
     and (old.title, old.body, old.audience_type, old.group_id, old.show_until)
         is not distinct from
         (new.title, new.body, new.audience_type, new.group_id, new.show_until) then
    return null;
  end if;

  v_group_id := case when tg_op = 'DELETE' then old.group_id else new.group_id end;

  if v_group_id is not null then
    select g.kind::text, g.name
      into v_group_kind, v_group_name
      from public.groups g
     where g.id = v_group_id;

    -- During ON DELETE CASCADE from public.groups, the parent row is already gone: read the
    -- pre-delete snapshot captured by audit.remember_deleting_group(), with audit_log fallbacks.
    if v_group_kind is null then
      v_deleting := coalesce(nullif(current_setting('audit.deleting_groups', true), '')::jsonb, '{}'::jsonb)
        -> (v_group_id::text);
      if v_deleting is not null then
        v_group_kind := v_deleting ->> 'kind';
        v_group_name := v_deleting ->> 'name';
      end if;
    end if;

    if v_group_kind is null then
      select a.old_data ->> 'kind', a.old_data ->> 'name'
        into v_group_kind, v_group_name
        from public.audit_log a
       where a.table_name = 'groups'
         and a.row_id = v_group_id
         and a.action = 'delete'
       order by a.id desc
       limit 1;
    end if;

    if v_group_kind is null and tg_op = 'DELETE' then
      select a.new_data ->> 'group_kind', a.new_data ->> 'group_name'
        into v_group_kind, v_group_name
        from public.audit_log a
       where a.table_name = 'announcements'
         and a.row_id = old.id
         and a.new_data is not null
       order by a.id desc
       limit 1;
    end if;
  end if;

  if tg_op in ('UPDATE', 'DELETE') then
    v_old := audit.announcement_data(old, v_group_kind, v_group_name);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := audit.announcement_data(new, v_group_kind, v_group_name);
  end if;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    'announcements',
    case when tg_op = 'DELETE' then old.id else new.id end,
    lower(tg_op),
    v_actor,
    v_email,
    v_old,
    v_new
  );
  return null;
end;
$$;

revoke execute on function public.write_announcement_audit() from public, anon, authenticated;

create trigger write_announcement_audit
  after insert or update or delete on public.announcements
  for each row execute function public.write_announcement_audit();
