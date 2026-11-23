-- ─────────────────────────────────────────────────────────────
-- Audit: turning Holiday mode on or off and switching the Active season go into audit_log, so
-- History shows who changed them, when, and from what to what (see docs/CONTEXT.md,
-- "Authorship").
--
-- app_settings is a singleton whose primary key is `true`, not a bigint, so its entries use
-- row_id 1. The snapshots hold just the two settings that move students on the board; an update
-- that changes neither (e.g. only updated_at) writes no entry.
--
-- Clearing the Active season because its Season was deleted (on delete set null) is logged
-- too, attributed to whoever deleted the Season.
-- ─────────────────────────────────────────────────────────────
create function public.write_settings_audit()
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
    'app_settings',
    1,
    'update',
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    jsonb_build_object('holiday_mode', old.holiday_mode, 'active_season_id', old.active_season_id),
    jsonb_build_object('holiday_mode', new.holiday_mode, 'active_season_id', new.active_season_id)
  );
  return null;
end;
$$;

revoke execute on function public.write_settings_audit() from public, anon, authenticated;

create trigger write_settings_audit
  after update on public.app_settings
  for each row
  when (old.holiday_mode is distinct from new.holiday_mode
        or old.active_season_id is distinct from new.active_season_id)
  execute function public.write_settings_audit();
