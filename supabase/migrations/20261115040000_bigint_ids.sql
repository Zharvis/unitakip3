-- Short, readable ids: every app table switches from uuid to bigint identity primary keys,
-- so routes read /students/42 instead of /students/<uuid>.
-- profiles keeps its uuid: it mirrors auth.users.
--
-- There is no production data yet, so the affected tables are dropped and recreated.
-- This wipes students, groups, seasons, locations and all plans; run `supabase db reset`
-- to reload the seed.

-- ─────────────────────────────────────────────────────────────
-- Tear down
-- ─────────────────────────────────────────────────────────────
drop function public.board_at(timestamptz);

alter table public.app_settings drop column active_season_id;

drop table public.student_exceptions;
drop table public.group_schedule_entries;
drop table public.student_schedule_entries;
drop table public.group_members;
drop table public.groups;
drop table public.students;
drop table public.seasons;
drop table public.locations;

-- ─────────────────────────────────────────────────────────────
-- Master data
-- ─────────────────────────────────────────────────────────────
create table public.locations (
  id          bigint primary key generated always as identity,
  name        text not null unique check (length(trim(name)) > 0),
  kind        public.location_kind not null,
  address     text,
  color       text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  role        public.location_role unique,  -- set for the two system locations
  created_at  timestamptz not null default now()
);

-- System locations (see docs/CONTEXT.md).
insert into public.locations (name, kind, color, role) values
  ('Facility', 'internal', '#64748b', 'facility'),
  ('Uni',      'external', '#2563eb', 'uni');

create trigger locations_protect before update or delete on public.locations
  for each row execute function public.protect_system_locations();

create table public.seasons (
  id          bigint primary key generated always as identity,
  name        text not null unique check (length(trim(name)) > 0),
  sort_order  smallint not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.app_settings
  add column active_season_id bigint references public.seasons (id) on delete set null;

create table public.students (
  id              bigint primary key generated always as identity,
  first_name      text not null check (length(trim(first_name)) > 0),
  last_name       text not null check (length(trim(last_name)) > 0),
  notes           text,
  is_active       boolean not null default true,  -- inactive students are hidden from the board
  outside_paused  boolean not null default false, -- per-student manual pause of the uni plan
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create trigger students_touch before update on public.students
  for each row execute function public.touch_updated_at();

create table public.groups (
  id           bigint primary key generated always as identity,
  name         text not null unique check (length(trim(name)) > 0),
  description  text,
  color        text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  created_at   timestamptz not null default now()
);

create table public.group_members (
  group_id    bigint not null references public.groups (id) on delete cascade,
  student_id  bigint not null references public.students (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (group_id, student_id)
);
create index group_members_student_idx on public.group_members (student_id);

-- ─────────────────────────────────────────────────────────────
-- Schedules
-- weekday: ISO 1 = Monday … 7 = Sunday. Times are local facility time.
-- ─────────────────────────────────────────────────────────────
create table public.student_schedule_entries (
  id           bigint primary key generated always as identity,
  student_id   bigint not null references public.students (id) on delete cascade,
  weekday      smallint not null check (weekday between 1 and 7),
  start_time   time not null,
  end_time     time not null,
  title        text,                           -- e.g. a course name
  created_at   timestamptz not null default now(),
  check (start_time < end_time)
);
create index student_schedule_entries_lookup_idx
  on public.student_schedule_entries (weekday, student_id);

create table public.group_schedule_entries (
  id           bigint primary key generated always as identity,
  group_id     bigint not null references public.groups (id) on delete cascade,
  season_id    bigint not null references public.seasons (id) on delete cascade,
  weekday      smallint not null check (weekday between 1 and 7),
  start_time   time not null,
  end_time     time not null,
  location_id  bigint not null references public.locations (id) on delete restrict,
  title        text,
  created_at   timestamptz not null default now(),
  check (start_time < end_time)
);
create index group_schedule_entries_lookup_idx
  on public.group_schedule_entries (season_id, weekday, group_id);

create table public.student_exceptions (
  id           bigint primary key generated always as identity,
  student_id   bigint not null references public.students (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  location_id  bigint not null references public.locations (id) on delete restrict,
  title        text not null check (length(trim(title)) > 0),  -- e.g. "Doctor"
  note         text,
  created_at   timestamptz not null default now(),
  check (starts_at < ends_at)
);
create index student_exceptions_lookup_idx
  on public.student_exceptions (student_id, starts_at, ends_at);

-- ─────────────────────────────────────────────────────────────
-- Board resolution
-- Priority: exception > uni plan (at Uni) > group plan (active season) > Facility.
-- ─────────────────────────────────────────────────────────────
create function public.board_at(p_at timestamptz default now())
returns table (
  student_id   bigint,
  location_id  bigint,
  title        text,
  source       text,        -- 'exception' | 'uni_plan' | 'group' | 'default'
  group_id     bigint,      -- set when source = 'group'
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

-- ─────────────────────────────────────────────────────────────
-- Row level security (same rules as before)
-- ─────────────────────────────────────────────────────────────
alter table public.locations                enable row level security;
alter table public.seasons                  enable row level security;
alter table public.students                 enable row level security;
alter table public.groups                   enable row level security;
alter table public.group_members            enable row level security;
alter table public.student_schedule_entries enable row level security;
alter table public.group_schedule_entries   enable row level security;
alter table public.student_exceptions       enable row level security;

create policy "staff read" on public.locations                for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.seasons                  for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.students                 for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.groups                   for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.group_members            for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.student_schedule_entries for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.group_schedule_entries   for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.student_exceptions       for select to authenticated using ((select public.is_staff()));

create policy "admin write" on public.locations for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin write" on public.seasons   for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin write" on public.groups    for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "admin insert" on public.students for insert to authenticated with check ((select public.is_admin()));
create policy "admin delete" on public.students for delete to authenticated using ((select public.is_admin()));
create policy "staff update" on public.students for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

create policy "staff write" on public.group_members            for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff write" on public.student_schedule_entries for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff write" on public.group_schedule_entries   for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff write" on public.student_exceptions       for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

-- ─────────────────────────────────────────────────────────────
-- Grants
-- ─────────────────────────────────────────────────────────────
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

revoke execute on function public.board_at(timestamptz) from public, anon;
grant execute on function public.board_at(timestamptz) to authenticated;
