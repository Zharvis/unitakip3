-- ─────────────────────────────────────────────────────────────
-- Travel blocks (see docs/CONTEXT.md, "Travel time" and "Resolution rule", rule 2).
--
-- A student with a Travel time is "To Uni" for that long before their Uni day and "From Uni" for
-- that long after it: [first start − travel, first start) and [last end, last end + travel), each
-- cut off at facility-local midnight. board_at() gains them as rule-2 candidates with their own
-- sources, travel_to_uni and travel_from_uni, at the Uni location and untitled. They rank and
-- pause with the Uni plan; an Exception wins for its own window only.
--
-- Travel edges are not entry edges, so board_next() and board_week() sample them too, so Coming
-- up next and the week calendar follow board_at().
-- ─────────────────────────────────────────────────────────────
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
  travel as (
    -- Today's travel windows of every student with a Travel time and an unpaused Uni day,
    -- as facility-local timestamps, cut off at the day's midnights.
    select e.student_id,
           greatest(l.local_date + min(e.start_time) - make_interval(mins => s.travel_minutes),
                    l.local_date::timestamp)                                         as to_from,
           l.local_date + min(e.start_time)                                          as to_until,
           l.local_date + max(e.end_time)                                            as back_from,
           least(l.local_date + max(e.end_time) + make_interval(mins => s.travel_minutes),
                 (l.local_date + 1)::timestamp)                                      as back_until,
           l.local_ts
    from public.student_schedule_entries e
    join public.students s on s.id = e.student_id
    cross join local l
    where not l.holiday_mode
      and not s.outside_paused
      and s.travel_minutes is not null
      and e.weekday = l.local_dow
    group by e.student_id, s.travel_minutes, l.local_date, l.local_ts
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
    -- Where travel starts and ends on each weekday, as an offset from midnight, cut off at the
    -- day's midnights (which then become boundaries too).
    select x.weekday, x.offset_from_midnight
    from (
      select e.weekday,
             min(e.start_time)::interval - make_interval(mins => s.travel_minutes) as to_uni,
             max(e.end_time)::interval   + make_interval(mins => s.travel_minutes) as from_uni
      from public.student_schedule_entries e
      join public.students s on s.id = e.student_id
      where s.travel_minutes is not null
      group by e.student_id, e.weekday, s.travel_minutes
    ) t
    cross join lateral (values
      (t.weekday, greatest(t.to_uni, interval '0')),
      (t.weekday, least(t.from_uni, interval '24 hours'))
    ) as x(weekday, offset_from_midnight)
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

revoke execute on function public.board_next(timestamptz) from public, anon;
grant execute on function public.board_next(timestamptz) to authenticated;

create or replace function public.board_week(p_at timestamptz default now())
returns table (
  student_id   bigint,
  starts_at    timestamptz,
  ends_at      timestamptz,
  location_id  bigint,
  title        text,
  source       text,        -- as in board_at()
  group_id     bigint       -- set when source = 'group' or 'club'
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
           d.day::timestamp at time zone 'Europe/Berlin' as day_start,
           (d.day + 1)::timestamp at time zone 'Europe/Berlin' as day_end
    from settings st
    cross join lateral (
      select (st.local_date - extract(isodow from st.local_date)::int + 1 + i) as day
      from generate_series(0, 6) i
    ) d
  ),
  travel_edges as (
    -- Where travel starts and ends on each weekday, as an offset from midnight, cut off at the
    -- day's midnights (which then become boundaries too).
    select x.weekday, x.offset_from_midnight
    from (
      select e.weekday,
             min(e.start_time)::interval - make_interval(mins => s.travel_minutes) as to_uni,
             max(e.end_time)::interval   + make_interval(mins => s.travel_minutes) as from_uni
      from public.student_schedule_entries e
      join public.students s on s.id = e.student_id
      where s.travel_minutes is not null
      group by e.student_id, e.weekday, s.travel_minutes
    ) t
    cross join lateral (values
      (t.weekday, greatest(t.to_uni, interval '0')),
      (t.weekday, least(t.from_uni, interval '24 hours'))
    ) as x(weekday, offset_from_midnight)
  ),
  wall_clock as (
    -- Every local midnight, and the start and end of every weekly entry on its weekday. Group
    -- entries outside the active season and paused uni plans add extra boundaries; they're
    -- harmless, since samples that give the same block are merged.
    select d.day::timestamp as local_ts from days d
    union
    select d.day + t.time
    from days d
    join (
      select weekday, start_time as time from public.student_schedule_entries
      union select weekday, end_time from public.student_schedule_entries
      union select weekday, start_time from public.group_schedule_entries
      union select weekday, end_time from public.group_schedule_entries
    ) t on t.weekday = d.dow
    union
    -- Travel edges on their weekday.
    select d.day + t.offset_from_midnight
    from days d
    join travel_edges t on t.weekday = d.dow
  ),
  boundaries as (
    -- Every instant showing one of those wall-clock times (DST shifts are at most an hour).
    select i.at
    from wall_clock w
    cross join lateral (
      select (w.local_ts at time zone 'Europe/Berlin') + k * interval '30 minutes' as at
      from generate_series(-2, 2) k
    ) i
    where (i.at at time zone 'Europe/Berlin') = w.local_ts
    union
    -- Every change of the UTC offset (found to the quarter hour, as offsets change on one).
    select q.at
    from (select min(day_start) as week_start, max(day_end) as week_end from days) w
    cross join generate_series(w.week_start, w.week_end, interval '15 minutes') q(at)
    where (q.at at time zone 'Europe/Berlin') - ((q.at - interval '15 minutes') at time zone 'Europe/Berlin')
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
