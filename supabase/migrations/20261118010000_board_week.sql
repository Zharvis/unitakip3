-- ─────────────────────────────────────────────────────────────
-- board_week(): the resolution rule over the facility-local week (Monday to Sunday) that
-- contains p_at, as a calendar of blocks for each active student (see docs/CONTEXT.md, "My week").
--
-- It doesn't reimplement the rule. A student's resolved block can only change at the start or
-- end of a plan entry or exception, or when the clocks change, so we evaluate board_at() at each
-- of those moments in the week (and at every local midnight, so no block spans two days), then
-- merge consecutive samples that give the same block. Each block runs from its first sample to
-- the next sample that differs (or the end of the day).
--
-- Weekly entries are in wall-clock time, and around a DST change a wall-clock time can happen
-- twice (clocks go back) or never (clocks go forward). So each wall-clock boundary becomes every
-- instant that shows that time, and every change of the UTC offset is a boundary too.
--
-- Like board_at(), it's security invoker: RLS scopes it to the rows the caller can read, so a
-- Student account gets only its own blocks.
-- ─────────────────────────────────────────────────────────────
create function public.board_week(p_at timestamptz default now())
returns table (
  student_id   bigint,
  starts_at    timestamptz,
  ends_at      timestamptz,
  location_id  bigint,
  title        text,
  source       text,        -- 'exception' | 'uni_plan' | 'group' | 'default'
  group_id     bigint       -- set when source = 'group'
)
language sql
stable
security invoker
set search_path = ''
as $$
  with settings as (
    select s.timezone, (p_at at time zone s.timezone)::date as local_date
    from public.app_settings s
    where s.id
  ),
  days as (
    select st.timezone, d.day, extract(isodow from d.day)::smallint as dow,
           d.day::timestamp at time zone st.timezone as day_start,
           (d.day + 1)::timestamp at time zone st.timezone as day_end
    from settings st
    cross join lateral (
      select (st.local_date - extract(isodow from st.local_date)::int + 1 + i) as day
      from generate_series(0, 6) i
    ) d
  ),
  wall_clock as (
    -- Every local midnight, and the start and end of every weekly entry on its weekday. Group
    -- entries outside the active season and paused uni plans add extra boundaries; they're
    -- harmless, since samples that give the same block are merged.
    select d.timezone, d.day::timestamp as local_ts from days d
    union
    select d.timezone, d.day + t.time
    from days d
    join (
      select weekday, start_time as time from public.student_schedule_entries
      union select weekday, end_time from public.student_schedule_entries
      union select weekday, start_time from public.group_schedule_entries
      union select weekday, end_time from public.group_schedule_entries
    ) t on t.weekday = d.dow
  ),
  boundaries as (
    -- Every instant showing one of those wall-clock times (DST shifts are at most an hour).
    select i.at
    from wall_clock w
    cross join lateral (
      select (w.local_ts at time zone w.timezone) + k * interval '30 minutes' as at
      from generate_series(-2, 2) k
    ) i
    where (i.at at time zone w.timezone) = w.local_ts
    union
    -- Every change of the UTC offset (found to the quarter hour, as offsets change on one).
    select q.at
    from (select min(day_start) as week_start, max(day_end) as week_end, min(timezone) as timezone from days) w
    cross join generate_series(w.week_start, w.week_end, interval '15 minutes') q(at)
    where (q.at at time zone w.timezone) - ((q.at - interval '15 minutes') at time zone w.timezone)
          <> interval '15 minutes'
    union
    select e.starts_at from public.student_exceptions e
    union
    select e.ends_at from public.student_exceptions e
  ),
  samples as (
    select b.at, d.day, d.day_end, r.*
    from boundaries b
    join days d on b.at >= d.day_start and b.at < d.day_end
    cross join lateral public.board_at(b.at) r
  ),
  changes as (
    -- A sample starts a new block when it differs from the one before it that day. The block's
    -- entry window (board_at's starts_at) is part of the key, so two back-to-back entries with
    -- the same title stay two blocks.
    select s.*,
           (s.location_id, s.title, s.source, s.group_id, s.starts_at)
             is distinct from lag((s.location_id, s.title, s.source, s.group_id, s.starts_at))
               over (partition by s.student_id, s.day order by s.at)
           as is_new
    from samples s
  ),
  starts as (
    select c.*, lead(c.at, 1, c.day_end) over (partition by c.student_id, c.day order by c.at) as until
    from changes c
    where c.is_new
  )
  select st.student_id, st.at, st.until, st.location_id, st.title, st.source, st.group_id
  from starts st
  order by st.student_id, st.at;
$$;

revoke execute on function public.board_week(timestamptz) from public, anon;
grant execute on function public.board_week(timestamptz) to authenticated;
