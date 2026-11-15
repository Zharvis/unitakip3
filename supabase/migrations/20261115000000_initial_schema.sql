-- unitakip — initial schema
-- Domain + resolution rule: see docs/CONTEXT.md

-- ─────────────────────────────────────────────────────────────
-- Types
-- ─────────────────────────────────────────────────────────────
create type public.app_role as enum ('teacher', 'admin');
create type public.location_kind as enum ('internal', 'external');

-- ─────────────────────────────────────────────────────────────
-- Staff profiles (1:1 with auth.users)
-- ─────────────────────────────────────────────────────────────
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '',
  role        public.app_role not null default 'teacher',
  created_at  timestamptz not null default now()
);

-- Create a profile automatically for every new auth user.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Role helpers (security definer so they can be used inside RLS policies
-- without recursing into profiles' own policies).
create function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()));
$$;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

-- ─────────────────────────────────────────────────────────────
-- Master data
-- ─────────────────────────────────────────────────────────────
create table public.locations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(trim(name)) > 0),
  kind        public.location_kind not null,
  address     text,
  color       text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  is_default  boolean not null default false,
  created_at  timestamptz not null default now()
);
-- At most one default location (the facility).
create unique index locations_single_default on public.locations (is_default) where is_default;

create table public.seasons (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(trim(name)) > 0),
  sort_order  smallint not null default 0,
  created_at  timestamptz not null default now()
);

create table public.students (
  id              uuid primary key default gen_random_uuid(),
  first_name      text not null check (length(trim(first_name)) > 0),
  last_name       text not null check (length(trim(last_name)) > 0),
  class_label     text,                       -- e.g. "9b", free text
  notes           text,
  is_active       boolean not null default true,  -- inactive students are hidden from the board
  outside_paused  boolean not null default false, -- per-student manual pause of the student plan
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table public.groups (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique check (length(trim(name)) > 0),
  description  text,
  color        text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  created_at   timestamptz not null default now()
);

create table public.group_members (
  group_id    uuid not null references public.groups (id) on delete cascade,
  student_id  uuid not null references public.students (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (group_id, student_id)
);
create index group_members_student_idx on public.group_members (student_id);

-- ─────────────────────────────────────────────────────────────
-- Global settings (singleton row)
-- ─────────────────────────────────────────────────────────────
create table public.app_settings (
  id                boolean primary key default true check (id),
  active_season_id  uuid references public.seasons (id) on delete set null,
  holiday_mode      boolean not null default false,
  timezone          text not null default 'Europe/Berlin'
                    check (now() at time zone timezone is not null), -- rejects invalid tz names
  updated_at        timestamptz not null default now()
);
insert into public.app_settings (id) values (true);

-- ─────────────────────────────────────────────────────────────
-- Schedules
-- weekday: ISO 1 = Monday … 7 = Sunday. Times are local facility time.
-- ─────────────────────────────────────────────────────────────
create table public.student_schedule_entries (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.students (id) on delete cascade,
  weekday      smallint not null check (weekday between 1 and 7),
  start_time   time not null,
  end_time     time not null,
  location_id  uuid not null references public.locations (id) on delete restrict,
  title        text,                           -- e.g. "School", "Internship"
  created_at   timestamptz not null default now(),
  check (start_time < end_time)
);
create index student_schedule_entries_lookup_idx
  on public.student_schedule_entries (weekday, student_id);

create table public.group_schedule_entries (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  season_id    uuid not null references public.seasons (id) on delete cascade,
  weekday      smallint not null check (weekday between 1 and 7),
  start_time   time not null,
  end_time     time not null,
  location_id  uuid not null references public.locations (id) on delete restrict,
  title        text,
  created_at   timestamptz not null default now(),
  check (start_time < end_time)
);
create index group_schedule_entries_lookup_idx
  on public.group_schedule_entries (season_id, weekday, group_id);

create table public.student_exceptions (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references public.students (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  location_id  uuid not null references public.locations (id) on delete restrict,
  title        text not null check (length(trim(title)) > 0),  -- e.g. "Doctor"
  note         text,
  created_at   timestamptz not null default now(),
  check (starts_at < ends_at)
);
create index student_exceptions_lookup_idx
  on public.student_exceptions (student_id, starts_at, ends_at);

-- updated_at maintenance
create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger students_touch before update on public.students
  for each row execute function public.touch_updated_at();
create trigger app_settings_touch before update on public.app_settings
  for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- Board resolution: where should every active student be at p_at?
-- Priority: exception > student plan > group plan (active season) > default location.
-- ─────────────────────────────────────────────────────────────
create function public.board_at(p_at timestamptz default now())
returns table (
  student_id   uuid,
  location_id  uuid,
  title        text,
  source       text,        -- 'exception' | 'student_plan' | 'group' | 'default'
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

    -- 2. individual weekly plan (paused by holiday mode / per-student pause)
    select e.student_id, e.location_id, e.title, 'student_plan',
           null::uuid, 2,
           (l.local_date + e.start_time) at time zone l.timezone,
           (l.local_date + e.end_time)   at time zone l.timezone,
           ''
    from public.student_schedule_entries e
    join public.students s on s.id = e.student_id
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
  left join public.locations d on d.is_default
  where s.is_active
  order by s.id, c.prio nulls last, c.starts_at, c.tiebreak;
$$;

-- ─────────────────────────────────────────────────────────────
-- Row level security
-- ─────────────────────────────────────────────────────────────
alter table public.profiles                 enable row level security;
alter table public.locations                enable row level security;
alter table public.seasons                  enable row level security;
alter table public.students                 enable row level security;
alter table public.groups                   enable row level security;
alter table public.group_members            enable row level security;
alter table public.app_settings             enable row level security;
alter table public.student_schedule_entries enable row level security;
alter table public.group_schedule_entries   enable row level security;
alter table public.student_exceptions       enable row level security;

-- Read: every staff member can read everything.
create policy "staff read" on public.profiles                 for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.locations                for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.seasons                  for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.students                 for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.groups                   for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.group_members            for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.app_settings             for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.student_schedule_entries for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.group_schedule_entries   for select to authenticated using ((select public.is_staff()));
create policy "staff read" on public.student_exceptions       for select to authenticated using ((select public.is_staff()));

-- Admin-only master data.
create policy "admin write" on public.locations    for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin write" on public.seasons      for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin write" on public.groups       for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin update" on public.app_settings for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin update" on public.profiles    for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Students: admins create/delete; all staff may update (e.g. the pause switch).
create policy "admin insert" on public.students for insert to authenticated with check ((select public.is_admin()));
create policy "admin delete" on public.students for delete to authenticated using ((select public.is_admin()));
create policy "staff update" on public.students for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

-- Schedule data: all staff.
create policy "staff write" on public.group_members            for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff write" on public.student_schedule_entries for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff write" on public.group_schedule_entries   for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff write" on public.student_exceptions       for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

-- ─────────────────────────────────────────────────────────────
-- Grants (explicit; nothing is exposed to anon)
-- ─────────────────────────────────────────────────────────────
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

revoke execute on function public.board_at(timestamptz) from public, anon;
grant execute on function public.board_at(timestamptz) to authenticated;
revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_admin() to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
