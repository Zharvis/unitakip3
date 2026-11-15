-- Uni plan: the student's weekly plan is now their university timetable.
-- Its entries carry no location: during an entry the student is at the Uni location.
-- Two fixed system locations exist: Facility (the fallback) and Uni.
-- See docs/CONTEXT.md.

-- ─────────────────────────────────────────────────────────────
-- System location roles
-- ─────────────────────────────────────────────────────────────
create type public.location_role as enum ('facility', 'uni');

alter table public.locations add column role public.location_role unique;

update public.locations set role = 'facility' where is_default;

insert into public.locations (name, kind, color, role)
select 'Facility', 'internal', '#64748b', 'facility'
where not exists (select 1 from public.locations where role = 'facility')
on conflict (name) do update set role = excluded.role;

insert into public.locations (name, kind, color, role)
select 'Uni', 'external', '#2563eb', 'uni'
where not exists (select 1 from public.locations where role = 'uni')
on conflict (name) do update set role = excluded.role;

drop index public.locations_single_default;
alter table public.locations drop column is_default;

-- System locations can be renamed and recoloured, but not deleted or re-assigned.
create function public.protect_system_locations()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.role is not null then
      raise exception 'The % location is a system location and can''t be deleted.', old.name;
    end if;
    return old;
  end if;
  if new.role is distinct from old.role then
    raise exception 'System location roles can''t be changed.';
  end if;
  return new;
end;
$$;

create trigger locations_protect before update or delete on public.locations
  for each row execute function public.protect_system_locations();

-- ─────────────────────────────────────────────────────────────
-- Uni plan entries: no per-entry location
-- ─────────────────────────────────────────────────────────────
alter table public.student_schedule_entries drop column location_id;

-- ─────────────────────────────────────────────────────────────
-- Board resolution
-- Priority: exception > uni plan (at Uni) > group plan (active season) > Facility.
-- ─────────────────────────────────────────────────────────────
create or replace function public.board_at(p_at timestamptz default now())
returns table (
  student_id   uuid,
  location_id  uuid,
  title        text,
  source       text,        -- 'exception' | 'uni_plan' | 'group' | 'default'
  group_id     uuid,        -- set when source = 'group'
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
           null::uuid as group_id, 1 as prio, e.starts_at, e.ends_at, ''::text as tiebreak
    from public.student_exceptions e
    where p_at >= e.starts_at and p_at < e.ends_at

    union all

    -- 2. uni plan, always at the Uni location (paused by holiday mode / per-student pause)
    select e.student_id, u.id, e.title, 'uni_plan',
           null::uuid, 2,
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

    -- 3. group plans of the active season
    select gm.student_id, e.location_id, coalesce(e.title, g.name), 'group',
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
