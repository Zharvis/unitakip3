-- ─────────────────────────────────────────────────────────────
-- Holiday periods (see docs/CONTEXT.md, "Holiday period", "Holiday mode" and "Resolution rule",
-- rule 2; docs/adr/0002-holiday-mode-is-time-dependent.md).
--
-- Admins enter date ranges (first day, last day, optional name). Holiday mode is in effect at T
-- while the manual switch is on, or when T falls inside a period: from facility midnight at the
-- start of its first day to facility midnight after its last day. holiday_at() is that one
-- definition; board_at() uses it at the instant it resolves, so board_next() and board_week()
-- (which sample board_at()) follow it too. board_next() samples the period edges; board_week()
-- already samples every local midnight, which is where every edge falls.
--
-- Periods may overlap. They are written by admins and read by staff and Student accounts, and
-- every change is audited like the plan entries (History lists them under Settings).
-- ─────────────────────────────────────────────────────────────
create table public.holiday_periods (
  id          bigint primary key generated always as identity,
  first_day   date not null,
  last_day    date not null,
  name        text check (name is null or btrim(name) <> ''),
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  constraint holiday_periods_ends_after_start check (last_day >= first_day)
);
create index holiday_periods_days_idx on public.holiday_periods (first_day, last_day);

alter table public.holiday_periods enable row level security;

revoke all on public.holiday_periods from anon, authenticated;
grant select, insert, update, delete on public.holiday_periods to authenticated;

create policy "staff read" on public.holiday_periods
  for select to authenticated using ((select public.is_staff()));
create policy "student read" on public.holiday_periods
  for select to authenticated using ((select public.current_student_id()) is not null);
create policy "admin write" on public.holiday_periods
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create trigger set_authorship
  before insert or update on public.holiday_periods
  for each row execute function public.set_authorship();
create trigger write_audit_log
  after insert or update or delete on public.holiday_periods
  for each row execute function public.write_audit_log();

-- Whether Holiday mode is in effect at p_at and why: always one row (for a caller who can read
-- the settings), with the manual switch and the period p_at falls in, if any. Of overlapping
-- periods, the one that started first (then the lowest id) is named.
create function public.holiday_at(p_at timestamptz default now())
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
  from public.app_settings s
  left join lateral (
    select hp.id, hp.name, hp.first_day, hp.last_day
    from public.holiday_periods hp
    where (p_at at time zone 'Europe/Berlin')::date between hp.first_day and hp.last_day
    order by hp.first_day, hp.id
    limit 1
  ) p on true
  where s.id;
$$;

revoke execute on function public.holiday_at(timestamptz) from public, anon;
grant execute on function public.holiday_at(timestamptz) to authenticated;

-- board_at(): as in 20261125000000_travel_blocks.sql, with "Holiday mode is on" read from
-- holiday_at(p_at) instead of the bare switch.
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
    from public.app_settings s
    cross join public.holiday_at(p_at) h
    where s.id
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

-- board_next(): as in 20261125000000_travel_blocks.sql, plus the period edges (facility
-- midnight at the start of a first day and after a last day) as boundaries.
create or replace function public.board_next(p_at timestamptz default now())
returns table (
  student_id   bigint,
  change_at    timestamptz, -- when the student moves on
  location_id  bigint,
  title        text,
  source       text,        -- as in board_at()
  group_id     bigint,
  starts_at    timestamptz, -- start of the next block (null for default)
  ends_at      timestamptz  -- end of the next block (null for default)
)
language sql
stable
security invoker
set search_path = ''
as $$
  with settings as (
    select (p_at at time zone 'Europe/Berlin')::date as local_date
  ),
  days as (
    select d.day, extract(isodow from d.day)::smallint as dow,
           (st.local_date + 2) at time zone 'Europe/Berlin' as horizon
    from settings st
    cross join lateral (values (st.local_date), (st.local_date + 1)) as d(day)
  ),
  horizon as (select min(horizon) as until from days),
  travel_edges as (
    -- Where travel starts and ends on each weekday, as an offset from midnight.
    select w.weekday, x.offset_from_midnight
    from public.travel_windows() w
    cross join lateral (values (w.to_uni_from), (w.from_uni_until)) as x(offset_from_midnight)
  ),
  boundaries as (
    -- Weekly entries: start and end, today and tomorrow. Group entries outside the active
    -- season and paused uni plans may add extra boundaries; they're harmless, since we only
    -- keep boundaries where the resolved block really changes.
    select (d.day + t.time) at time zone 'Europe/Berlin' as at
    from days d
    join (
      select weekday, start_time as time from public.student_schedule_entries
      union select weekday, end_time from public.student_schedule_entries
      union select weekday, start_time from public.group_schedule_entries
      union select weekday, end_time from public.group_schedule_entries
    ) t on t.weekday = d.dow
    union
    -- Travel edges, today and tomorrow (an edge at midnight may fall on the day after).
    select (d.day + t.offset_from_midnight) at time zone 'Europe/Berlin'
    from days d
    join travel_edges t on t.weekday = d.dow
    union
    -- Holiday period edges: facility midnight at the start of the first day and after the last.
    select p.first_day::timestamp at time zone 'Europe/Berlin' from public.holiday_periods p
    union
    select (p.last_day + 1)::timestamp at time zone 'Europe/Berlin' from public.holiday_periods p
    union
    select e.starts_at from public.student_exceptions e
    union
    select e.ends_at from public.student_exceptions e
  ),
  upcoming as (
    select b.at from boundaries b, horizon h
    where b.at > p_at and b.at < h.until
  ),
  cur as (select * from public.board_at(p_at)),
  future as (
    select u.at, f.* from upcoming u cross join lateral public.board_at(u.at) f
  )
  select distinct on (f.student_id)
    f.student_id, f.at, f.location_id, f.title, f.source, f.group_id, f.starts_at, f.ends_at
  from future f
  join cur c on c.student_id = f.student_id
  where (f.location_id, f.title, f.source, f.group_id)
        is distinct from (c.location_id, c.title, c.source, c.group_id)
  order by f.student_id, f.at;
$$;
