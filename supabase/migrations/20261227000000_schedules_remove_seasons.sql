-- ─────────────────────────────────────────────────────────────
-- Remove facility-wide Seasons and introduce per-Group/Club Archived plans (ADR 0007).
--
-- 1. Create `group_plan_archives` and `group_plan_archive_entries` with RLS (Staff read; no
--    Student account or anon access) and dedicated authorship/immutability trigger.
-- 2. Replace `group_schedule_entries`'s audit trigger with one supporting transaction-local bulk
--    audit suppression (`schedules.suppress_group_plan_audit = 'on'`).
-- 3. Preserve active-season entries in `group_schedule_entries` as active plans, migrate any
--    non-empty inactive-season plans into `group_plan_archives` / `group_plan_archive_entries`
--    named after their former Season, and delete the migrated inactive-season rows without
--    flooding `audit_log`.
-- 4. Update `board_at`, `board_next`, and `board_week` to resolve active Group and Club plans
--    directly with no Season dependency (Archived plans never affect board resolution).
-- 5. Drop `season_id` from `group_schedule_entries` (replacing its lookup index), drop
--    `active_season_id` from `schedules_settings`, drop `copy_group_plan` and `move_season`, and
--    drop `seasons`.
-- ─────────────────────────────────────────────────────────────

-- 1. Archived plans and their immutable entry snapshots.
create table public.group_plan_archives (
  id          bigint primary key generated always as identity,
  group_id    bigint not null references public.groups (id) on delete cascade,
  name        text check (name is null or (btrim(name) <> '' and name = btrim(name) and char_length(name) <= 120)),
  archived_at timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

comment on table public.group_plan_archives is
  'Immutable saved snapshots of a Group or Club weekly plan (ADR 0007).';

create index group_plan_archives_group_idx
  on public.group_plan_archives (group_id, archived_at desc, id desc);

create table public.group_plan_archive_entries (
  id          bigint primary key generated always as identity,
  archive_id  bigint not null references public.group_plan_archives (id) on delete cascade,
  weekday     smallint not null check (weekday between 1 and 7),
  start_time  time not null,
  end_time    time not null,
  location_id bigint not null references public.locations (id) on delete restrict,
  title       text,
  check (start_time < end_time)
);

comment on table public.group_plan_archive_entries is
  'Read-only Plan entries belonging to a Group or Club Archived plan.';

create index group_plan_archive_entries_archive_idx
  on public.group_plan_archive_entries (archive_id, weekday, start_time);

-- Dedicated authorship + immutability trigger (`set_authorship()` expects `created_at`).
create function public.set_group_plan_archive_authorship()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.archived_at := coalesce(new.archived_at, now());
  else
    if new.group_id is distinct from old.group_id
       or new.archived_at is distinct from old.archived_at then
      raise exception 'Archived plan metadata cannot be changed.'
        using errcode = 'check_violation';
    end if;
    -- Preserve original author on normal updates; allow ON DELETE SET NULL from profiles when
    -- auth.uid() is null.
    if auth.uid() is not null then
      new.created_by := old.created_by;
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.set_group_plan_archive_authorship() from public, anon, authenticated;

create trigger set_group_plan_archive_authorship
  before insert or update on public.group_plan_archives
  for each row execute function public.set_group_plan_archive_authorship();

alter table public.group_plan_archives enable row level security;
revoke all on public.group_plan_archives from anon, authenticated;
grant select on public.group_plan_archives to authenticated;
create policy "staff read" on public.group_plan_archives
  for select to authenticated using ((select public.is_staff()));

alter table public.group_plan_archive_entries enable row level security;
revoke all on public.group_plan_archive_entries from anon, authenticated;
grant select on public.group_plan_archive_entries to authenticated;
create policy "staff read" on public.group_plan_archive_entries
  for select to authenticated using ((select public.is_staff()));

-- 2. Group plan entry audit trigger with transaction-local bulk suppression.
create function public.write_group_plan_entry_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_old   jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new   jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if current_setting('schedules.suppress_group_plan_audit', true) = 'on' then
    return null;
  end if;

  -- Skip updates that changed nothing but the bookkeeping columns.
  if tg_op = 'UPDATE'
     and (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
    return null;
  end if;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    tg_table_name,
    (coalesce(v_new, v_old) ->> 'id')::bigint,
    lower(tg_op),
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    v_old,
    v_new
  );
  return null;
end;
$$;
revoke execute on function public.write_group_plan_entry_audit() from public, anon, authenticated;

drop trigger write_audit_log on public.group_schedule_entries;
create trigger write_audit_log
  after insert or update or delete on public.group_schedule_entries
  for each row execute function public.write_group_plan_entry_audit();

-- 3. Lossless data migration from Seasons to active plans + per-Group/Club Archived plans.
do $$
declare
  v_active_season_id bigint;
  v_plan             record;
  v_archive_id       bigint;
begin
  select s.active_season_id into v_active_season_id
  from public.schedules_settings s
  where s.id = 1;

  perform set_config('schedules.suppress_group_plan_audit', 'on', true);

  for v_plan in
    select distinct e.group_id, e.season_id, s.name as season_name, s.sort_order
    from public.group_schedule_entries e
    join public.seasons s on s.id = e.season_id
    where e.season_id is distinct from v_active_season_id
    order by s.sort_order, e.season_id, e.group_id
  loop
    insert into public.group_plan_archives (group_id, name)
    values (v_plan.group_id, nullif(btrim(left(btrim(v_plan.season_name), 120)), ''))
    returning id into v_archive_id;

    insert into public.group_plan_archive_entries
      (archive_id, weekday, start_time, end_time, location_id, title)
    select v_archive_id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
    from public.group_schedule_entries e
    where e.group_id = v_plan.group_id and e.season_id = v_plan.season_id
    order by e.weekday, e.start_time, e.id;
  end loop;

  delete from public.group_schedule_entries
  where season_id is distinct from v_active_season_id;

  perform set_config('schedules.suppress_group_plan_audit', '', true);
end;
$$;

-- 4. Update board resolution functions to read active Group/Club plans directly (no Seasons).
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
      (p_at at time zone 'Europe/Berlin') as local_ts
    from public.holiday_at(p_at) h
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

    -- 3. Active Group and Club plans (one tier)
    select gm.student_id, e.location_id, coalesce(e.title, g.name), g.kind::text,
           g.id, 3,
           (l.local_date + e.start_time) at time zone 'Europe/Berlin',
           (l.local_date + e.end_time)   at time zone 'Europe/Berlin',
           g.name
    from public.group_schedule_entries e
    join public.groups g          on g.id = e.group_id
    join public.group_members gm  on gm.group_id = e.group_id
    cross join local l
    where e.weekday = l.local_dow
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
    -- Where travel starts and ends on each weekday, as an offset from midnight.
    select w.weekday, x.offset_from_midnight
    from public.travel_windows() w
    cross join lateral (values (w.to_uni_from), (w.from_uni_until)) as x(offset_from_midnight)
  ),
  boundaries as (
    -- Weekly entries: start and end, today and tomorrow. Paused uni plans may add extra
    -- boundaries; they're harmless, since we only keep boundaries where the resolved block really
    -- changes. Archived plans are never consulted.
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
    -- Where travel starts and ends on each weekday, as an offset from midnight.
    select w.weekday, x.offset_from_midnight
    from public.travel_windows() w
    cross join lateral (values (w.to_uni_from), (w.from_uni_until)) as x(offset_from_midnight)
  ),
  wall_clock as (
    -- Every local midnight, and the start and end of every weekly entry on its weekday. Paused
    -- uni plans add extra boundaries; they're harmless, since samples that give the same block
    -- are merged. Archived plans are never consulted.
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

-- 5. Drop Season columns, RPCs, and table.
drop index public.group_schedule_entries_lookup_idx;
alter table public.group_schedule_entries drop column season_id;
create index group_schedule_entries_lookup_idx
  on public.group_schedule_entries (weekday, group_id);

alter table public.schedules_settings drop column active_season_id;
comment on table public.schedules_settings is
  'Schedules'' settings, one row: Holiday mode and "Uni plans expected from".';

drop function public.copy_group_plan(bigint, bigint, bigint);
drop function public.move_season(bigint, boolean);
drop table public.seasons;
