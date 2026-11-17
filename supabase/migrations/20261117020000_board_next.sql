-- ─────────────────────────────────────────────────────────────
-- "Coming up next": for each active student, the first moment after p_at where
-- board_at() gives them a different block, and what that block is.
--
-- A student's resolved block can only change at the start or end of one of their plan
-- entries or exceptions, so we evaluate board_at() at each of those boundaries (today and
-- tomorrow, facility-local) and keep the earliest one that differs from the current block.
-- Students with no change before the end of tomorrow get no row.
-- ─────────────────────────────────────────────────────────────
create function public.board_next(p_at timestamptz default now())
returns table (
  student_id   bigint,
  change_at    timestamptz, -- when the student moves on
  location_id  bigint,
  title        text,
  source       text,        -- 'exception' | 'uni_plan' | 'group' | 'default'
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
    select s.timezone, (p_at at time zone s.timezone)::date as local_date
    from public.app_settings s
    where s.id
  ),
  days as (
    select st.timezone, d.day, extract(isodow from d.day)::smallint as dow,
           (st.local_date + 2) at time zone st.timezone as horizon
    from settings st
    cross join lateral (values (st.local_date), (st.local_date + 1)) as d(day)
  ),
  horizon as (select min(horizon) as until from days),
  boundaries as (
    -- Weekly entries: start and end, today and tomorrow. Group entries outside the active
    -- season and paused uni plans may add extra boundaries; they're harmless, since we only
    -- keep boundaries where the resolved block really changes.
    select (d.day + t.time) at time zone d.timezone as at
    from days d
    join (
      select weekday, start_time as time from public.student_schedule_entries
      union select weekday, end_time from public.student_schedule_entries
      union select weekday, start_time from public.group_schedule_entries
      union select weekday, end_time from public.group_schedule_entries
    ) t on t.weekday = d.dow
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
