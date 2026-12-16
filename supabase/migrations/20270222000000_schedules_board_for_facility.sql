-- ─────────────────────────────────────────────────────────────
-- Service-role board read for a specific active Facility.
--
-- Used when Attendance stores a Roll call's Block snapshot via `blocksFrom: createAdminClient`
-- for Roll call takers (ADR 0008), because `board_at()` scopes to `current_facility_id()`
-- (which is null for `service_role`).
-- ─────────────────────────────────────────────────────────────

create function public.board_at_for_facility(p_facility_id bigint, p_at timestamptz default now())
returns table (
  student_id   bigint,
  location_id  bigint,
  title        text,
  source       text,
  group_id     bigint,
  starts_at    timestamptz,
  ends_at      timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with settings as (
    select
      f.id as facility_id,
      (
        s.holiday_mode
        or exists (
          select 1
          from public.holiday_periods hp
          where hp.facility_id = f.id
            and (p_at at time zone 'Europe/Berlin')::date between hp.first_day and hp.last_day
        )
      ) as holiday_mode,
      (p_at at time zone 'Europe/Berlin') as local_ts
    from public.facilities f
    join public.schedules_settings s on s.facility_id = f.id
    where f.id = p_facility_id
      and f.is_active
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
    select
      e.student_id,
      l.local_date + greatest(min(e.start_time)::interval - make_interval(mins => s.travel_minutes), interval '0') as to_from,
      l.local_date + min(e.start_time)::interval as to_until,
      l.local_date + max(e.end_time)::interval as back_from,
      l.local_date + least(max(e.end_time)::interval + make_interval(mins => s.travel_minutes), interval '24 hours') as back_until,
      l.local_ts
    from public.student_schedule_entries e
    join public.students s on s.id = e.student_id and s.facility_id = e.facility_id
    cross join local l
    where e.facility_id = l.facility_id
      and s.travel_minutes is not null
      and not l.holiday_mode
      and not s.outside_paused
      and e.weekday = l.local_dow
    group by e.student_id, s.travel_minutes, l.local_date, l.local_ts
  ),
  candidates as (
    -- 1. one-off exceptions
    select e.student_id, e.location_id, e.title, 'exception'::text as source,
           null::bigint as group_id, 1 as prio, e.starts_at, e.ends_at, ''::text as tiebreak
    from public.student_exceptions e
    cross join local l
    where e.facility_id = l.facility_id
      and p_at >= e.starts_at and p_at < e.ends_at

    union all

    -- 2. uni plan entries, always at the Facility's Uni location
    select e.student_id, u.id, e.title, 'uni_plan',
           null::bigint, 2,
           (l.local_date + e.start_time) at time zone 'Europe/Berlin',
           (l.local_date + e.end_time)   at time zone 'Europe/Berlin',
           ''
    from public.student_schedule_entries e
    join public.students s on s.id = e.student_id and s.facility_id = e.facility_id
    cross join local l
    join public.locations u on u.role = 'uni' and u.facility_id = l.facility_id
    where e.facility_id = l.facility_id
      and not l.holiday_mode
      and not s.outside_paused
      and e.weekday = l.local_dow
      and l.local_time >= e.start_time
      and l.local_time <  e.end_time

    union all

    -- 2. a gap in the Uni day
    select e.student_id, u.id, null::text, 'uni_plan',
           null::bigint, 2,
           (l.local_date + max(e.end_time)   filter (where e.end_time <= l.local_time)) at time zone 'Europe/Berlin',
           (l.local_date + min(e.start_time) filter (where e.start_time > l.local_time)) at time zone 'Europe/Berlin',
           ''
    from public.student_schedule_entries e
    join public.students s on s.id = e.student_id and s.facility_id = e.facility_id
    cross join local l
    join public.locations u on u.role = 'uni' and u.facility_id = l.facility_id
    where e.facility_id = l.facility_id
      and not l.holiday_mode
      and not s.outside_paused
      and e.weekday = l.local_dow
    group by e.student_id, u.id, l.local_date, l.local_time
    having bool_or(e.end_time <= l.local_time)
       and bool_or(e.start_time > l.local_time)
       and not bool_or(l.local_time >= e.start_time and l.local_time < e.end_time)

    union all

    -- 2. travel to Uni before the Uni day and back after it
    select t.student_id, u.id, null::text, 'travel_to_uni',
           null::bigint, 2,
           t.to_from at time zone 'Europe/Berlin', t.to_until at time zone 'Europe/Berlin', ''
    from travel t
    cross join local l
    join public.locations u on u.role = 'uni' and u.facility_id = l.facility_id
    where t.local_ts >= t.to_from and t.local_ts < t.to_until

    union all

    select t.student_id, u.id, null::text, 'travel_from_uni',
           null::bigint, 2,
           t.back_from at time zone 'Europe/Berlin', t.back_until at time zone 'Europe/Berlin', ''
    from travel t
    cross join local l
    join public.locations u on u.role = 'uni' and u.facility_id = l.facility_id
    where t.local_ts >= t.back_from and t.local_ts < t.back_until

    union all

    -- 3. Active Group and Club plans
    select gm.student_id, e.location_id, coalesce(e.title, g.name), g.kind::text,
           g.id, 3,
           (l.local_date + e.start_time) at time zone 'Europe/Berlin',
           (l.local_date + e.end_time)   at time zone 'Europe/Berlin',
           g.name
    from public.group_schedule_entries e
    join public.groups g         on g.id = e.group_id and g.facility_id = e.facility_id
    join public.group_members gm on gm.group_id = e.group_id and gm.facility_id = e.facility_id
    cross join local l
    where e.facility_id = l.facility_id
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
  join local l on l.facility_id = s.facility_id
  left join candidates c on c.student_id = s.id
  left join public.locations d on d.role = 'facility' and d.facility_id = s.facility_id
  where s.is_active
  order by s.id, c.prio nulls last, c.starts_at, c.tiebreak;
$$;

revoke execute on function public.board_at_for_facility(bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.board_at_for_facility(bigint, timestamptz) to service_role;
