-- ─────────────────────────────────────────────────────────────
-- Attendance's settings (docs/CONTEXT.md, "Rate band"; ADR 0004, "Settings"; ADR 0010; issue #195).
--
-- 1. attendance_settings is a one-row table, like schedules_settings, holding the two Rate band
--    levels: `yellow_from` (the lower) and `green_from` (the upper), whole percentages from 0 to
--    100 in steps of 5, the lower strictly below the upper. They start at 75 and 90.
-- 2. Staff read it and only admins update it. Student accounts (Roll call takers included) never
--    see it. Nobody adds or removes the row.
-- 3. Changes are logged by the standard audit trigger (write_audit_log) under
--    `attendance_settings`, row id 1, so History shows who changed the levels and when.
-- ─────────────────────────────────────────────────────────────

-- 1.
create table public.attendance_settings (
  id          bigint primary key default 1 check (id = 1),
  yellow_from smallint not null default 75
    constraint attendance_settings_yellow_from_check check (yellow_from between 0 and 100 and yellow_from % 5 = 0),
  green_from  smallint not null default 90
    constraint attendance_settings_green_from_check check (green_from between 0 and 100 and green_from % 5 = 0),
  updated_at  timestamptz not null default now(),
  constraint attendance_settings_levels_check check (yellow_from < green_from)
);

comment on table public.attendance_settings is
  'Attendance''s settings, one row: the Rate band levels.';
comment on column public.attendance_settings.yellow_from is
  'Rate band: an Attendance rate at or above this (and below green_from) is yellow, below it red. Percent, steps of 5.';
comment on column public.attendance_settings.green_from is
  'Rate band: an Attendance rate at or above this is green. Percent, steps of 5.';

insert into public.attendance_settings (id) values (1) on conflict (id) do nothing;

create trigger attendance_settings_touch before update on public.attendance_settings
  for each row execute function public.touch_updated_at();

-- 2.
alter table public.attendance_settings enable row level security;

revoke all on public.attendance_settings from anon, authenticated;
grant select, update on public.attendance_settings to authenticated;

create policy "staff read" on public.attendance_settings
  for select to authenticated using ((select public.is_staff()));
create policy "admin update" on public.attendance_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 3.
create trigger write_audit_log
  after update on public.attendance_settings
  for each row execute function public.write_audit_log();
