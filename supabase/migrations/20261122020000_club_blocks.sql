-- ─────────────────────────────────────────────────────────────
-- Club blocks (see docs/CONTEXT.md, "Club plan" and "Resolution rule", and ADR 0001).
--
-- Club plan entries share group_schedule_entries with Group plan entries, so board_at() already
-- resolved them in rule 3. Now it reports them as source 'club' (Group entries keep 'group'),
-- with the Club's id in group_id. Groups and Clubs stay one tier: overlaps follow the existing
-- tie-break (earliest start, then name).
--
-- board_next() and board_week() build on board_at() and compare source and group_id, so they
-- produce Club blocks, and treat a change between Club blocks as a new block, unchanged.
-- Priority: exception > uni plan (at Uni) > group or club plan (active season) > Facility.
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
      s.timezone,
      s.holiday_mode,
      s.active_season_id,
      (p_at at time zone s.timezone) as local_ts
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

    -- 2. uni plan, always at the Uni location (paused by holiday mode / per-student pause)
    select e.student_id, u.id, e.title, 'uni_plan',
           null::bigint, 2,
           (l.local_date + e.start_time) at time zone l.timezone,
           (l.local_date + e.end_time)   at time zone l.timezone,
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

    -- 3. Group and Club plans of the active season (one tier)
    select gm.student_id, e.location_id, coalesce(e.title, g.name), g.kind::text,
           g.id, 3,
           (l.local_date + e.start_time) at time zone l.timezone,
           (l.local_date + e.end_time)   at time zone l.timezone,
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
