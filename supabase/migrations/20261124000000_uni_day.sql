-- ─────────────────────────────────────────────────────────────
-- The Uni day (see docs/CONTEXT.md, "Uni day" and "Resolution rule", rule 2).
--
-- On each weekday, the stretch from a student's first Uni plan entry start to their last entry
-- end counts as Uni, gaps included. board_at() gains the gap as a rule-2 candidate: source
-- uni_plan, no title, block times from the end of one entry to the start of the next. It ranks
-- and pauses like the entries themselves.
--
-- board_next() and board_week() are unchanged: a gap starts and ends on entry boundaries, which
-- they already sample, so Coming up next and the week calendar follow board_at().
-- ─────────────────────────────────────────────────────────────
create or replace function public.board_at(p_at timestamptz default now())
returns table (
  student_id   bigint,
  location_id  bigint,
  title        text,
  source       text,        -- 'exception' | 'uni_plan' | 'group' | 'club' | 'default'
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
      s.holiday_mode,
      s.active_season_id,
      (p_at at time zone 'Europe/Berlin') as local_ts
    from public.app_settings s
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
