-- ─────────────────────────────────────────────────────────────
-- Schedules' settings in Schedules' own table (ADR 0004, "Settings").
--
-- The Active season, Holiday mode and "Uni plans expected from" belong to Schedules but sat on
-- the facility settings row (app_settings), which ADR 0004 keeps for the Core. They move to
-- schedules_settings, a one-row table with typed columns:
--
-- 1. schedules_settings is created and filled with app_settings' current values.
-- 2. Access is today's: staff and Student accounts (linked to an active Student) read it, only
--    admins update it. Nobody adds or removes the row.
-- 3. Changes are logged by the standard audit trigger (write_audit_log) under
--    `schedules_settings`, row id 1, so History keeps showing them. Entries logged under
--    `app_settings` before the move stay as they are.
-- 4. holiday_at() and board_at() read it; board_next() and board_week() go through board_at().
--    "Uni plans expected from" is read by the app only (the rollover flag).
-- 5. The three columns, and the settings audit trigger that watched them, leave app_settings.
--    app_settings stays as the Core's settings row, with no Core settings yet.
-- ─────────────────────────────────────────────────────────────

-- 1. The table, with the current values.
create table public.schedules_settings (
  id                      bigint primary key default 1 check (id = 1),
  active_season_id        bigint references public.seasons (id) on delete set null,
  holiday_mode            boolean not null default false,
  uni_plans_expected_from date,
  updated_at              timestamptz not null default now()
);

comment on table public.schedules_settings is
  'Schedules'' settings, one row: the Active season, Holiday mode and "Uni plans expected from".';
comment on column public.schedules_settings.uni_plans_expected_from is
  'Uni plans last changed before this day (facility time), or never, are out of date; null: none are.';

insert into public.schedules_settings (id, active_season_id, holiday_mode, uni_plans_expected_from)
select 1, s.active_season_id, s.holiday_mode, s.uni_plans_expected_from
from public.app_settings s
where s.id;

-- The initial migration always created the app_settings row; keep the one row guaranteed anyway.
insert into public.schedules_settings (id) values (1) on conflict (id) do nothing;

create trigger schedules_settings_touch before update on public.schedules_settings
  for each row execute function public.touch_updated_at();

-- 2. Access, as app_settings had it.
alter table public.schedules_settings enable row level security;

revoke all on public.schedules_settings from anon, authenticated;
grant select, update on public.schedules_settings to authenticated;

create policy "staff read" on public.schedules_settings
  for select to authenticated using ((select public.is_staff()));
create policy "student read" on public.schedules_settings
  for select to authenticated using ((select public.current_student_id()) is not null);
create policy "admin update" on public.schedules_settings
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 3. History. Clearing the Active season because its Season was deleted (on delete set null) is
--    logged too, credited to whoever deleted the Season.
create trigger write_audit_log
  after update on public.schedules_settings
  for each row execute function public.write_audit_log();

-- 4. The resolution rule reads the new table. Both functions are as in
--    20261127050000_holiday_periods.sql, with schedules_settings in place of app_settings.
create or replace function public.holiday_at(p_at timestamptz default now())
returns table (
  manual       boolean,
  period_id    bigint,
  period_name  text,
  first_day    date,
  last_day     date
)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.holiday_mode, p.id, p.name, p.first_day, p.last_day
  from public.schedules_settings s
  left join lateral (
    select hp.id, hp.name, hp.first_day, hp.last_day
    from public.holiday_periods hp
    where (p_at at time zone 'Europe/Berlin')::date between hp.first_day and hp.last_day
    order by hp.first_day, hp.id
    limit 1
  ) p on true;
$$;

create or replace function public.board_at(p_at timestamptz default now())
returns table (
  student_id   bigint,
  location_id  bigint,
  title        text,
  source       text,        -- 'exception' | 'uni_plan' | 'travel_to_uni' | 'travel_from_uni'
                            -- | 'group' | 'club' | 'default'
  group_id     bigint,      -- the Group's or Club's id, set when source = 'group' or 'club'
  starts_at    timestamptz, -- start of the current block (null for default)
  ends_at      timestamptz  -- end of the current block (null for default)
)
language sql
stable
security invoker
set search_path = ''
as $$
  with settings as (
    select
      (h.manual or h.period_id is not null) as holiday_mode,
      s.active_season_id,
      (p_at at time zone 'Europe/Berlin') as local_ts
    from public.schedules_settings s
    cross join public.holiday_at(p_at) h
  ),
  local as (
    select
      st.*,
      st.local_ts::date as local_date,
      st.local_ts::time as local_time,
      extract(isodow from st.local_ts)::smallint as local_dow
    from settings st
  ),
  travel as (
    -- Today's travel windows of every student with an unpaused Uni day, as facility-local
    -- timestamps.
    select w.student_id,
           l.local_date + w.to_uni_from    as to_from,
           l.local_date + w.uni_day_from   as to_until,
           l.local_date + w.uni_day_until  as back_from,
           l.local_date + w.from_uni_until as back_until,
           l.local_ts
    from public.travel_windows() w
    join public.students s on s.id = w.student_id
    cross join local l
    where not l.holiday_mode
      and not s.outside_paused
      and w.weekday = l.local_dow
  ),
  candidates as (
    -- 1. one-off exceptions
    select e.student_id, e.location_id, e.title, 'exception'::text as source,
           null::bigint as group_id, 1 as prio, e.starts_at, e.ends_at, ''::text as tiebreak
    from public.student_exceptions e
    where p_at >= e.starts_at and p_at < e.ends_at

    union all

    -- 2. uni plan entries, always at the Uni location (paused by holiday mode / per-student pause)
    select e.student_id, u.id, e.title, 'uni_plan',
           null::bigint, 2,
           (l.local_date + e.start_time) at time zone 'Europe/Berlin',
           (l.local_date + e.end_time)   at time zone 'Europe/Berlin',
           ''
    from public.student_schedule_entries e
    join public.students s on s.id = e.student_id
    join public.locations u on u.role = 'uni'
    cross join local l
    where not l.holiday_mode
      and not s.outside_paused
      and e.weekday = l.local_dow
      and l.local_time >= e.start_time
      and l.local_time <  e.end_time

    union all

    -- 2. a gap in the Uni day: inside the day's first start and last end, but outside every
    --    entry. Untitled, from the end of the entry before it to the start of the one after it.
    select e.student_id, u.id, null::text, 'uni_plan',
           null::bigint, 2,
           (l.local_date + max(e.end_time)   filter (where e.end_time <= l.local_time)) at time zone 'Europe/Berlin',
           (l.local_date + min(e.start_time) filter (where e.start_time > l.local_time)) at time zone 'Europe/Berlin',
           ''
    from public.student_schedule_entries e
    join public.students s on s.id = e.student_id
    join public.locations u on u.role = 'uni'
    cross join local l
    where not l.holiday_mode
      and not s.outside_paused
      and e.weekday = l.local_dow
    group by e.student_id, u.id, l.local_date, l.local_time
    having bool_or(e.end_time <= l.local_time)
       and bool_or(e.start_time > l.local_time)
       and not bool_or(l.local_time >= e.start_time and l.local_time < e.end_time)

    union all

    -- 2. travel to Uni before the Uni day and back after it, at the Uni location
    select t.student_id, u.id, null::text, 'travel_to_uni',
           null::bigint, 2,
           t.to_from at time zone 'Europe/Berlin', t.to_until at time zone 'Europe/Berlin', ''
    from travel t
    join public.locations u on u.role = 'uni'
    where t.local_ts >= t.to_from and t.local_ts < t.to_until

    union all

    select t.student_id, u.id, null::text, 'travel_from_uni',
           null::bigint, 2,
           t.back_from at time zone 'Europe/Berlin', t.back_until at time zone 'Europe/Berlin', ''
    from travel t
    join public.locations u on u.role = 'uni'
    where t.local_ts >= t.back_from and t.local_ts < t.back_until

    union all

    -- 3. Group and Club plans of the active season (one tier)
    select gm.student_id, e.location_id, coalesce(e.title, g.name), g.kind::text,
           g.id, 3,
           (l.local_date + e.start_time) at time zone 'Europe/Berlin',
           (l.local_date + e.end_time)   at time zone 'Europe/Berlin',
           g.name
    from public.group_schedule_entries e
    join public.groups g          on g.id = e.group_id
    join public.group_members gm  on gm.group_id = e.group_id
    cross join local l
    where e.season_id = l.active_season_id
      and e.weekday = l.local_dow
      and l.local_time >= e.start_time
      and l.local_time <  e.end_time
  )
  select distinct on (s.id)
    s.id,
    coalesce(c.location_id, d.id),
    c.title,
    coalesce(c.source, 'default'),
    c.group_id,
    c.starts_at,
    c.ends_at
  from public.students s
  left join candidates c on c.student_id = s.id
  left join public.locations d on d.role = 'facility'
  where s.is_active
  order by s.id, c.prio nulls last, c.starts_at, c.tiebreak;
$$;

-- 5. app_settings keeps only the Core's settings (none yet).
drop trigger write_settings_audit on public.app_settings;
drop function public.write_settings_audit();
alter table public.app_settings
  drop column active_season_id,
  drop column holiday_mode,
  drop column uni_plans_expected_from;
