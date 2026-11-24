-- ─────────────────────────────────────────────────────────────
-- Semester rollover (see docs/CONTEXT.md, "Out of date"): the date from which new Uni plans are
-- expected. A Uni plan that last changed before the start of that day in facility time, or
-- never, is out of date: staff see it flagged and the student is asked on My week to send a new
-- one. Null flags nobody. It is a flag only: the resolution rule (board_at, board_next,
-- board_week) doesn't read it.
--
-- The existing policies apply: admins update app_settings, staff and Student accounts read it.
-- Setting and clearing the date go into History with the other settings, so the settings audit
-- snapshots gain the column.
-- ─────────────────────────────────────────────────────────────
alter table public.app_settings add column uni_plans_expected_from date;

comment on column public.app_settings.uni_plans_expected_from is
  'Uni plans last changed before this day (facility time), or never, are out of date; null: none are.';

create or replace function public.write_settings_audit()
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
    jsonb_build_object('holiday_mode', old.holiday_mode, 'active_season_id', old.active_season_id,
                       'uni_plans_expected_from', old.uni_plans_expected_from),
    jsonb_build_object('holiday_mode', new.holiday_mode, 'active_season_id', new.active_season_id,
                       'uni_plans_expected_from', new.uni_plans_expected_from)
  );
  return null;
end;
$$;

revoke execute on function public.write_settings_audit() from public, anon, authenticated;

drop trigger write_settings_audit on public.app_settings;
create trigger write_settings_audit
  after update on public.app_settings
  for each row
  when (old.holiday_mode is distinct from new.holiday_mode
        or old.active_season_id is distinct from new.active_season_id
        or old.uni_plans_expected_from is distinct from new.uni_plans_expected_from)
  execute function public.write_settings_audit();
