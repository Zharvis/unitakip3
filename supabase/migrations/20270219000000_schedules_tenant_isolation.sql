-- ─────────────────────────────────────────────────────────────
-- Schedules Module tenant isolation (#302, parent spec #299, ADR 0017):
--
-- 1. Add non-null facility_id (backfilled to the initial Facility) to all 11 Schedules tables:
--    schedules_settings, locations, holiday_periods, student_schedule_entries,
--    group_schedule_entries, student_exceptions, uni_plan_submissions,
--    uni_plan_submission_entries, group_plan_archives, group_plan_archive_entries,
--    student_uni_plan_changes.
-- 2. Convert schedules_settings from an id = 1 singleton to one row per Facility (PK facility_id).
-- 3. Scope Location name uniqueness and the two protected system-location roles ('facility',
--    'uni') per facility_id.
-- 4. Enforce same-Facility composite foreign keys and facility_id immutability triggers.
-- 5. Scope every Schedules RLS policy and RPC strictly to current_facility_id(), deny
--    system_admin, and block inactive-Facility users.
-- 6. Add internal helper public.schedules_seed_facility(p_facility_id bigint) for #307.
-- ─────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────────────
-- 1. schedules_settings: convert singleton to one row per Facility
-- ─────────────────────────────────────────────────────────────
alter table public.schedules_settings
  add column facility_id bigint references public.facilities (id) on delete cascade;

update public.schedules_settings
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.schedules_settings
  drop constraint schedules_settings_pkey,
  drop constraint schedules_settings_id_check,
  drop column id,
  alter column facility_id set not null,
  add constraint schedules_settings_pkey primary key (facility_id);

comment on table public.schedules_settings is
  'Schedules'' settings, one row per Facility: Holiday mode and "Uni plans expected from".';

insert into public.schedules_settings (facility_id)
select id from public.facilities
on conflict (facility_id) do nothing;

create trigger schedules_settings_prevent_facility_id_update
  before update of facility_id on public.schedules_settings
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.schedules_settings
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student read" on public.schedules_settings
  using ((select public.current_student_id()) is not null and facility_id = (select public.current_facility_id()));

alter policy "admin update" on public.schedules_settings
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 2. locations: facility_id, per-Facility name & system-role uniqueness, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.locations
  add column facility_id bigint references public.facilities (id) on delete cascade;

update public.locations
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.locations
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint locations_name_key,
  drop constraint locations_role_key,
  add constraint locations_facility_name_key unique (facility_id, name),
  add constraint locations_facility_role_key unique (facility_id, role),
  add constraint locations_id_facility_key unique (id, facility_id);

create index locations_facility_idx on public.locations (facility_id);

-- System locations can be renamed and recoloured, never deleted while their Facility exists,
-- nor reassigned to a different role.
create or replace function public.protect_system_locations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- Allow ON DELETE CASCADE when the parent Facility itself is being deleted.
    if old.role is not null and exists (select 1 from public.facilities f where f.id = old.facility_id) then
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

revoke execute on function public.protect_system_locations() from public, anon, authenticated;

create trigger locations_prevent_facility_id_update
  before update of facility_id on public.locations
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.locations
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student read" on public.locations
  using ((select public.current_student_id()) is not null and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.locations
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 3. schedules_seed_facility(p_facility_id): idempotent per-Facility seeding (#307)
-- ─────────────────────────────────────────────────────────────
create function public.schedules_seed_facility(p_facility_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null then
    raise exception 'p_facility_id is required.' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.schedules_settings (facility_id, holiday_mode, uni_plans_expected_from)
  values (p_facility_id, false, null)
  on conflict (facility_id) do nothing;

  insert into public.locations (facility_id, name, color, role)
  select p_facility_id, v.name, v.color, v.role
  from (values
    ('Facility'::text, '#64748b'::text, 'facility'::public.location_role),
    ('Uni'::text,      '#2563eb'::text, 'uni'::public.location_role)
  ) as v(name, color, role)
  where not exists (
    select 1 from public.locations l
    where l.facility_id = p_facility_id and l.role = v.role
  )
  on conflict on constraint locations_facility_role_key do nothing;
end;
$$;

revoke execute on function public.schedules_seed_facility(bigint) from public, anon, authenticated;
grant execute on function public.schedules_seed_facility(bigint) to service_role;

-- Ensure any pre-existing Facilities have their default Schedules settings and system locations.
do $$
declare
  v_facility_id bigint;
begin
  for v_facility_id in select id from public.facilities order by id loop
    perform public.schedules_seed_facility(v_facility_id);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 4. holiday_periods: facility_id, index, immutability, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.holiday_periods
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.holiday_periods
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.holiday_periods
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id();

drop index public.holiday_periods_days_idx;
create index holiday_periods_facility_days_idx
  on public.holiday_periods (facility_id, first_day, last_day);

create trigger holiday_periods_prevent_facility_id_update
  before update of facility_id on public.holiday_periods
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.holiday_periods
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student read" on public.holiday_periods
  using ((select public.current_student_id()) is not null and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.holiday_periods
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 5. student_schedule_entries: facility_id, same-Facility FK, triggers, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.student_schedule_entries
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.student_schedule_entries e
set facility_id = s.facility_id
from public.students s
where s.id = e.student_id
  and e.facility_id is null;

alter table public.student_schedule_entries
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint student_schedule_entries_student_id_fkey,
  add constraint student_schedule_entries_student_facility_fkey
    foreign key (student_id, facility_id)
    references public.students (id, facility_id) on delete cascade;

drop index public.student_schedule_entries_lookup_idx;
create index student_schedule_entries_facility_lookup_idx
  on public.student_schedule_entries (facility_id, weekday, student_id);
create index student_schedule_entries_student_idx
  on public.student_schedule_entries (student_id);

create function public.set_student_schedule_entry_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select s.facility_id into new.facility_id
    from public.students s
    where s.id = new.student_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_student_schedule_entry_facility() from public, anon, authenticated;

create trigger set_student_schedule_entry_facility
  before insert on public.student_schedule_entries
  for each row execute function public.set_student_schedule_entry_facility();

create trigger student_schedule_entries_prevent_facility_id_update
  before update of facility_id on public.student_schedule_entries
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.student_schedule_entries
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student own read" on public.student_schedule_entries
  using (
    student_id = (select public.current_student_id())
    and facility_id = (select public.current_facility_id())
  );

alter policy "staff write" on public.student_schedule_entries
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 6. group_schedule_entries: facility_id, same-Facility FKs, triggers, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.group_schedule_entries
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.group_schedule_entries e
set facility_id = g.facility_id
from public.groups g
where g.id = e.group_id
  and e.facility_id is null;

alter table public.group_schedule_entries
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint group_schedule_entries_group_id_fkey,
  add constraint group_schedule_entries_group_facility_fkey
    foreign key (group_id, facility_id)
    references public.groups (id, facility_id) on delete cascade,
  drop constraint group_schedule_entries_location_id_fkey,
  add constraint group_schedule_entries_location_facility_fkey
    foreign key (location_id, facility_id)
    references public.locations (id, facility_id) on delete restrict;

drop index public.group_schedule_entries_lookup_idx;
create index group_schedule_entries_facility_lookup_idx
  on public.group_schedule_entries (facility_id, weekday, group_id);
create index group_schedule_entries_group_idx
  on public.group_schedule_entries (group_id);

create function public.set_group_schedule_entry_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select g.facility_id into new.facility_id
    from public.groups g
    where g.id = new.group_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_group_schedule_entry_facility() from public, anon, authenticated;

create trigger set_group_schedule_entry_facility
  before insert on public.group_schedule_entries
  for each row execute function public.set_group_schedule_entry_facility();

create trigger group_schedule_entries_prevent_facility_id_update
  before update of facility_id on public.group_schedule_entries
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.group_schedule_entries
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student own read" on public.group_schedule_entries
  using (
    facility_id = (select public.current_facility_id())
    and exists (
      select 1 from public.group_members gm
      where gm.group_id = group_schedule_entries.group_id
        and gm.facility_id = group_schedule_entries.facility_id
        and gm.student_id = (select public.current_student_id())
    )
  );

alter policy "staff write" on public.group_schedule_entries
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 7. student_exceptions: facility_id, same-Facility FKs, triggers, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.student_exceptions
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.student_exceptions e
set facility_id = s.facility_id
from public.students s
where s.id = e.student_id
  and e.facility_id is null;

alter table public.student_exceptions
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint student_exceptions_student_id_fkey,
  add constraint student_exceptions_student_facility_fkey
    foreign key (student_id, facility_id)
    references public.students (id, facility_id) on delete cascade,
  drop constraint student_exceptions_location_id_fkey,
  add constraint student_exceptions_location_facility_fkey
    foreign key (location_id, facility_id)
    references public.locations (id, facility_id) on delete restrict;

drop index public.student_exceptions_lookup_idx;
create index student_exceptions_facility_lookup_idx
  on public.student_exceptions (facility_id, student_id, starts_at, ends_at);
create index student_exceptions_facility_period_idx
  on public.student_exceptions (facility_id, starts_at, ends_at);

create function public.set_student_exception_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select s.facility_id into new.facility_id
    from public.students s
    where s.id = new.student_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_student_exception_facility() from public, anon, authenticated;

create trigger set_student_exception_facility
  before insert on public.student_exceptions
  for each row execute function public.set_student_exception_facility();

create trigger student_exceptions_prevent_facility_id_update
  before update of facility_id on public.student_exceptions
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.student_exceptions
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student own read" on public.student_exceptions
  using (
    student_id = (select public.current_student_id())
    and facility_id = (select public.current_facility_id())
  );

alter policy "staff write" on public.student_exceptions
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 8. uni_plan_submissions & uni_plan_submission_entries: facility_id, same-Facility FKs, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.uni_plan_submissions
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.uni_plan_submissions sub
set facility_id = s.facility_id
from public.students s
where s.id = sub.student_id
  and sub.facility_id is null;

alter table public.uni_plan_submissions
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint uni_plan_submissions_id_facility_key unique (id, facility_id),
  drop constraint uni_plan_submissions_student_id_fkey,
  add constraint uni_plan_submissions_student_facility_fkey
    foreign key (student_id, facility_id)
    references public.students (id, facility_id) on delete cascade;

create index uni_plan_submissions_facility_status_idx
  on public.uni_plan_submissions (facility_id, status, submitted_at, id);

create function public.set_uni_plan_submission_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select s.facility_id into new.facility_id
    from public.students s
    where s.id = new.student_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_uni_plan_submission_facility() from public, anon, authenticated;

create trigger set_uni_plan_submission_facility
  before insert on public.uni_plan_submissions
  for each row execute function public.set_uni_plan_submission_facility();

create trigger uni_plan_submissions_prevent_facility_id_update
  before update of facility_id on public.uni_plan_submissions
  for each row execute function public.prevent_facility_id_update();

create or replace function public.settle_uni_plan_submission_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.settle_notifications('schedules', 'uni-plan-submission:' || old.id, old.facility_id);
  return null;
end;
$$;

alter policy "staff read" on public.uni_plan_submissions
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student own read" on public.uni_plan_submissions
  using (
    student_id = (select public.current_student_id())
    and facility_id = (select public.current_facility_id())
  );

alter table public.uni_plan_submission_entries
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.uni_plan_submission_entries e
set facility_id = sub.facility_id
from public.uni_plan_submissions sub
where sub.id = e.submission_id
  and e.facility_id is null;

alter table public.uni_plan_submission_entries
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint uni_plan_submission_entries_submission_id_fkey,
  add constraint uni_plan_submission_entries_submission_facility_fkey
    foreign key (submission_id, facility_id)
    references public.uni_plan_submissions (id, facility_id) on delete cascade;

create index uni_plan_submission_entries_facility_idx
  on public.uni_plan_submission_entries (facility_id);

create function public.set_uni_plan_submission_entry_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select s.facility_id into new.facility_id
    from public.uni_plan_submissions s
    where s.id = new.submission_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_uni_plan_submission_entry_facility() from public, anon, authenticated;

create trigger set_uni_plan_submission_entry_facility
  before insert on public.uni_plan_submission_entries
  for each row execute function public.set_uni_plan_submission_entry_facility();

create trigger uni_plan_submission_entries_prevent_facility_id_update
  before update of facility_id on public.uni_plan_submission_entries
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.uni_plan_submission_entries
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student own read" on public.uni_plan_submission_entries
  using (
    facility_id = (select public.current_facility_id())
    and exists (
      select 1 from public.uni_plan_submissions s
      where s.id = uni_plan_submission_entries.submission_id
        and s.facility_id = uni_plan_submission_entries.facility_id
        and s.student_id = (select public.current_student_id())
    )
  );

-- ─────────────────────────────────────────────────────────────
-- 9. group_plan_archives & group_plan_archive_entries: facility_id, same-Facility FKs, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.group_plan_archives
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.group_plan_archives a
set facility_id = g.facility_id
from public.groups g
where g.id = a.group_id
  and a.facility_id is null;

alter table public.group_plan_archives
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint group_plan_archives_id_facility_key unique (id, facility_id),
  drop constraint group_plan_archives_group_id_fkey,
  add constraint group_plan_archives_group_facility_fkey
    foreign key (group_id, facility_id)
    references public.groups (id, facility_id) on delete cascade;

create index group_plan_archives_facility_idx
  on public.group_plan_archives (facility_id);

create function public.set_group_plan_archive_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select g.facility_id into new.facility_id
    from public.groups g
    where g.id = new.group_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_group_plan_archive_facility() from public, anon, authenticated;

create trigger set_group_plan_archive_facility
  before insert on public.group_plan_archives
  for each row execute function public.set_group_plan_archive_facility();

create trigger group_plan_archives_prevent_facility_id_update
  before update of facility_id on public.group_plan_archives
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.group_plan_archives
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "staff update" on public.group_plan_archives
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "staff delete" on public.group_plan_archives
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter table public.group_plan_archive_entries
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.group_plan_archive_entries e
set facility_id = a.facility_id
from public.group_plan_archives a
where a.id = e.archive_id
  and e.facility_id is null;

alter table public.group_plan_archive_entries
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint group_plan_archive_entries_archive_id_fkey,
  add constraint group_plan_archive_entries_archive_facility_fkey
    foreign key (archive_id, facility_id)
    references public.group_plan_archives (id, facility_id) on delete cascade,
  drop constraint group_plan_archive_entries_location_id_fkey,
  add constraint group_plan_archive_entries_location_facility_fkey
    foreign key (location_id, facility_id)
    references public.locations (id, facility_id) on delete restrict;

create index group_plan_archive_entries_facility_idx
  on public.group_plan_archive_entries (facility_id);

create function public.set_group_plan_archive_entry_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select a.facility_id into new.facility_id
    from public.group_plan_archives a
    where a.id = new.archive_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_group_plan_archive_entry_facility() from public, anon, authenticated;

create trigger set_group_plan_archive_entry_facility
  before insert on public.group_plan_archive_entries
  for each row execute function public.set_group_plan_archive_entry_facility();

create trigger group_plan_archive_entries_prevent_facility_id_update
  before update of facility_id on public.group_plan_archive_entries
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.group_plan_archive_entries
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 10. student_uni_plan_changes: facility_id, same-Facility FK, trigger
-- ─────────────────────────────────────────────────────────────
alter table public.student_uni_plan_changes
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.student_uni_plan_changes c
set facility_id = s.facility_id
from public.students s
where s.id = c.student_id
  and c.facility_id is null;

alter table public.student_uni_plan_changes
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint student_uni_plan_changes_student_id_fkey,
  add constraint student_uni_plan_changes_student_facility_fkey
    foreign key (student_id, facility_id)
    references public.students (id, facility_id) on delete cascade;

create index student_uni_plan_changes_facility_idx
  on public.student_uni_plan_changes (facility_id);

create function public.set_student_uni_plan_change_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select s.facility_id into new.facility_id
    from public.students s
    where s.id = new.student_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_student_uni_plan_change_facility() from public, anon, authenticated;

create trigger set_student_uni_plan_change_facility
  before insert on public.student_uni_plan_changes
  for each row execute function public.set_student_uni_plan_change_facility();

create trigger student_uni_plan_changes_prevent_facility_id_update
  before update of facility_id on public.student_uni_plan_changes
  for each row execute function public.prevent_facility_id_update();

create or replace function public.record_uni_plan_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student     bigint;
  v_facility_id bigint;
  v_old         jsonb;
  v_new         jsonb;
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    if (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
      return null;
    end if;
  end if;

  v_student := case when tg_op = 'DELETE' then old.student_id else new.student_id end;
  v_facility_id := case when tg_op = 'DELETE' then old.facility_id else new.facility_id end;

  if tg_op = 'DELETE' and not exists (select 1 from public.students where id = v_student) then
    return null;
  end if;

  insert into public.student_uni_plan_changes (student_id, facility_id, changed_at)
  values (v_student, v_facility_id, now())
  on conflict (student_id) do update set changed_at = excluded.changed_at;

  return null;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 11. Schedules RPCs: strictly scoped to current_facility_id()
-- ─────────────────────────────────────────────────────────────
create or replace function public.holiday_at(p_at timestamptz default now())
returns table (
  manual       boolean,
  period_id    bigint,
  period_name  text,
  first_day    date,
  last_day     date
)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.holiday_mode, p.id, p.name, p.first_day, p.last_day
  from public.schedules_settings s
  left join lateral (
    select hp.id, hp.name, hp.first_day, hp.last_day
    from public.holiday_periods hp
    where hp.facility_id = s.facility_id
      and (p_at at time zone 'Europe/Berlin')::date between hp.first_day and hp.last_day
    order by hp.first_day, hp.id
    limit 1
  ) p on true
  where s.facility_id = (select public.current_facility_id());
$$;

create or replace function public.travel_windows()
returns table (
  student_id      bigint,
  weekday         smallint,
  to_uni_from     interval,
  uni_day_from    interval,
  uni_day_until   interval,
  from_uni_until  interval
)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.student_id,
         e.weekday,
         greatest(min(e.start_time)::interval - make_interval(mins => s.travel_minutes), interval '0'),
         min(e.start_time)::interval,
         max(e.end_time)::interval,
         least(max(e.end_time)::interval + make_interval(mins => s.travel_minutes), interval '24 hours')
  from public.student_schedule_entries e
  join public.students s on s.id = e.student_id and s.facility_id = e.facility_id
  where s.travel_minutes is not null
    and e.facility_id = (select public.current_facility_id())
  group by e.student_id, e.weekday, s.travel_minutes;
$$;

create or replace function public.board_at(p_at timestamptz default now())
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
security invoker
set search_path = ''
as $$
  with settings as (
    select
      (select public.current_facility_id()) as facility_id,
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
    where st.facility_id is not null
  ),
  travel as (
    select w.student_id,
           l.local_date + w.to_uni_from    as to_from,
           l.local_date + w.uni_day_from   as to_until,
           l.local_date + w.uni_day_until  as back_from,
           l.local_date + w.from_uni_until as back_until,
           l.local_ts
    from public.travel_windows() w
    join public.students s on s.id = w.student_id
    cross join local l
    where s.facility_id = l.facility_id
      and not l.holiday_mode
      and not s.outside_paused
      and w.weekday = l.local_dow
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

    -- 2. uni plan entries, always at the current Facility's Uni location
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

create or replace function public.board_next(p_at timestamptz default now())
returns table (
  student_id   bigint,
  change_at    timestamptz,
  location_id  bigint,
  title        text,
  source       text,
  group_id     bigint,
  starts_at    timestamptz,
  ends_at      timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with settings as (
    select
      (select public.current_facility_id()) as facility_id,
      (p_at at time zone 'Europe/Berlin')::date as local_date
    where (select public.current_facility_id()) is not null
  ),
  days as (
    select st.facility_id, d.day, extract(isodow from d.day)::smallint as dow,
           (st.local_date + 2) at time zone 'Europe/Berlin' as horizon
    from settings st
    cross join lateral (values (st.local_date), (st.local_date + 1)) as d(day)
  ),
  horizon as (select min(horizon) as until from days),
  travel_edges as (
    select w.weekday, x.offset_from_midnight
    from public.travel_windows() w
    cross join lateral (values (w.to_uni_from), (w.from_uni_until)) as x(offset_from_midnight)
  ),
  boundaries as (
    select (d.day + t.time) at time zone 'Europe/Berlin' as at
    from days d
    join (
      select facility_id, weekday, start_time as time from public.student_schedule_entries
      union select facility_id, weekday, end_time from public.student_schedule_entries
      union select facility_id, weekday, start_time from public.group_schedule_entries
      union select facility_id, weekday, end_time from public.group_schedule_entries
    ) t on t.facility_id = d.facility_id and t.weekday = d.dow
    union
    select (d.day + t.offset_from_midnight) at time zone 'Europe/Berlin'
    from days d
    join travel_edges t on t.weekday = d.dow
    union
    select p.first_day::timestamp at time zone 'Europe/Berlin'
    from public.holiday_periods p
    join settings st on st.facility_id = p.facility_id
    union
    select (p.last_day + 1)::timestamp at time zone 'Europe/Berlin'
    from public.holiday_periods p
    join settings st on st.facility_id = p.facility_id
    union
    select e.starts_at
    from public.student_exceptions e
    join settings st on st.facility_id = e.facility_id
    union
    select e.ends_at
    from public.student_exceptions e
    join settings st on st.facility_id = e.facility_id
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
  source       text,
  group_id     bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with settings as (
    select
      (select public.current_facility_id()) as facility_id,
      (p_at at time zone 'Europe/Berlin')::date as local_date
    where (select public.current_facility_id()) is not null
  ),
  days as (
    select st.facility_id, d.day, extract(isodow from d.day)::smallint as dow,
           d.day::timestamp at time zone 'Europe/Berlin' as day_start,
           (d.day + 1)::timestamp at time zone 'Europe/Berlin' as day_end
    from settings st
    cross join lateral (
      select (st.local_date - extract(isodow from st.local_date)::int + 1 + i) as day
      from generate_series(0, 6) i
    ) d
  ),
  travel_edges as (
    select w.weekday, x.offset_from_midnight
    from public.travel_windows() w
    cross join lateral (values (w.to_uni_from), (w.from_uni_until)) as x(offset_from_midnight)
  ),
  wall_clock as (
    select d.day::timestamp as local_ts from days d
    union
    select d.day + t.time
    from days d
    join (
      select facility_id, weekday, start_time as time from public.student_schedule_entries
      union select facility_id, weekday, end_time from public.student_schedule_entries
      union select facility_id, weekday, start_time from public.group_schedule_entries
      union select facility_id, weekday, end_time from public.group_schedule_entries
    ) t on t.facility_id = d.facility_id and t.weekday = d.dow
    union
    select d.day + t.offset_from_midnight
    from days d
    join travel_edges t on t.weekday = d.dow
  ),
  boundaries as (
    select i.at
    from wall_clock w
    cross join lateral (
      select (w.local_ts at time zone 'Europe/Berlin') + k * interval '30 minutes' as at
      from generate_series(-2, 2) k
    ) i
    where (i.at at time zone 'Europe/Berlin') = w.local_ts
    union
    select q.at
    from (select min(day_start) as week_start, max(day_end) as week_end from days having count(*) > 0) w
    cross join generate_series(w.week_start, w.week_end, interval '15 minutes') q(at)
    where (q.at at time zone 'Europe/Berlin') - ((q.at - interval '15 minutes') at time zone 'Europe/Berlin')
          <> interval '15 minutes'
    union
    select e.starts_at
    from public.student_exceptions e
    join settings st on st.facility_id = e.facility_id
    union
    select e.ends_at
    from public.student_exceptions e
    join settings st on st.facility_id = e.facility_id
  ),
  samples as (
    select b.at, d.day, d.day_end, r.*
    from boundaries b
    join days d on b.at >= d.day_start and b.at < d.day_end
    cross join lateral public.board_at(b.at) r
  ),
  changes as (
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

create or replace function public.uni_plan_last_changed(p_student bigint default null)
returns table (student_id bigint, changed_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_own         bigint;
begin
  if v_facility_id is null then
    raise exception 'Only staff or a Student account can read when a Uni plan changed.'
      using errcode = 'insufficient_privilege';
  end if;

  if not public.is_staff() then
    v_own := public.current_student_id();
    if v_own is null or (p_student is not null and p_student <> v_own) then
      raise exception 'Only staff can read when another Student''s Uni plan changed.'
        using errcode = 'insufficient_privilege';
    end if;
    p_student := v_own;
  end if;

  return query
  select s.id, c.changed_at
  from public.students s
  left join public.student_uni_plan_changes c
    on c.student_id = s.id and c.facility_id = s.facility_id
  where s.facility_id = v_facility_id
    and (p_student is null or s.id = p_student);
end;
$$;

create or replace function public.submit_uni_plan(p_entries jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_student     bigint := public.current_student_id();
  v_id          bigint;
begin
  if v_facility_id is null or v_student is null then
    raise exception 'Only a Student account can submit a Uni plan.'
      using errcode = 'insufficient_privilege';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'The entries must be a JSON array.' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_array_length(p_entries) > 100 then
    raise exception 'A Uni plan can have at most 100 entries.' using errcode = 'check_violation';
  end if;

  -- Lock order: profile first, then student.
  perform 1 from public.profiles where id = auth.uid() for key share;
  perform 1 from public.students where id = v_student and facility_id = v_facility_id for update;
  if public.current_facility_id() is distinct from v_facility_id
     or public.current_student_id() is distinct from v_student then
    raise exception 'This account no longer has a Student.' using errcode = 'insufficient_privilege';
  end if;

  perform public.withdraw_pending_uni_plan_submission(v_student);

  insert into public.uni_plan_submissions (student_id, facility_id, submitted_by)
  values (v_student, v_facility_id, auth.uid())
  returning id into v_id;

  insert into public.uni_plan_submission_entries
    (submission_id, facility_id, weekday, start_time, end_time, title)
  select v_id, v_facility_id, (e ->> 'weekday')::smallint, (e ->> 'start_time')::time,
         (e ->> 'end_time')::time, nullif(btrim(e ->> 'title'), '')
  from jsonb_array_elements(p_entries) e;

  return v_id;
end;
$$;

create or replace function public.withdraw_uni_plan_submission(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_student     bigint := public.current_student_id();
begin
  if v_facility_id is null or v_student is null then
    raise exception 'No pending submission of yours with this id.' using errcode = 'no_data_found';
  end if;

  update public.uni_plan_submissions
  set status = 'withdrawn', withdrawn_at = now()
  where id = p_id
    and facility_id = v_facility_id
    and status = 'pending'
    and student_id = v_student;
  if not found then
    raise exception 'No pending submission of yours with this id.' using errcode = 'no_data_found';
  end if;
end;
$$;

create or replace function public.confirm_uni_plan_submission(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_student     bigint;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can confirm a Uni plan submission.' using errcode = 'insufficient_privilege';
  end if;

  select student_id into v_student
  from public.uni_plan_submissions
  where id = p_id and facility_id = v_facility_id;
  if not found then
    raise exception 'No pending submission with this id.' using errcode = 'no_data_found';
  end if;

  perform 1 from public.students where id = v_student and facility_id = v_facility_id for update;

  perform 1 from public.uni_plan_submissions
  where id = p_id and facility_id = v_facility_id and status = 'pending'
  for update;
  if not found then
    raise exception 'No pending submission with this id.' using errcode = 'no_data_found';
  end if;

  delete from public.student_schedule_entries
  where student_id = v_student and facility_id = v_facility_id;

  insert into public.student_schedule_entries (student_id, facility_id, weekday, start_time, end_time, title)
  select v_student, v_facility_id, e.weekday, e.start_time, e.end_time, e.title
  from public.uni_plan_submission_entries e
  where e.submission_id = p_id and e.facility_id = v_facility_id;

  update public.uni_plan_submissions
  set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id and facility_id = v_facility_id;

  insert into public.student_uni_plan_changes (student_id, facility_id, changed_at)
  values (v_student, v_facility_id, now())
  on conflict (student_id) do update set changed_at = excluded.changed_at;
end;
$$;

create or replace function public.reject_uni_plan_submission(p_id bigint, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_reason      text := nullif(btrim(p_reason), '');
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can reject a Uni plan submission.' using errcode = 'insufficient_privilege';
  end if;
  if length(v_reason) > 500 then
    raise exception 'The reason can be at most 500 characters.' using errcode = 'check_violation';
  end if;

  update public.uni_plan_submissions
  set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), reason = v_reason
  where id = p_id and facility_id = v_facility_id and status = 'pending';
  if not found then
    raise exception 'No pending submission with this id.' using errcode = 'no_data_found';
  end if;
end;
$$;

create or replace function public.archive_group_plan(p_group bigint, p_name text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_archived_at timestamptz := now();
  v_name        text;
  v_archive_id  bigint;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can archive a plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_group is null then
    raise exception 'Group not found.'
      using errcode = 'foreign_key_violation';
  end if;

  v_name := nullif(btrim(p_name, E' \t\r\n'), '');
  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'Archived plan name can be at most 120 characters.'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Serialize concurrent archive/activate operations for the same Group or Club.
  perform pg_advisory_xact_lock(hashtext('group_plan_archive'), hashtext(p_group::text));

  if not exists (
    select 1 from public.groups g
    where g.id = p_group and g.facility_id = v_facility_id
  ) then
    raise exception 'Group not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if not exists (
    select 1 from public.group_schedule_entries
    where group_id = p_group and facility_id = v_facility_id
  ) then
    raise exception 'Active plan has no entries to archive.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  insert into public.group_plan_archives (group_id, facility_id, name, archived_at)
  values (p_group, v_facility_id, v_name, v_archived_at)
  returning id into v_archive_id;

  insert into public.group_plan_archive_entries
    (archive_id, facility_id, weekday, start_time, end_time, location_id, title)
  select v_archive_id, v_facility_id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
  from public.group_schedule_entries e
  where e.group_id = p_group and e.facility_id = v_facility_id
  order by e.weekday, e.start_time, e.id;

  delete from public.group_schedule_entries
  where group_id = p_group and facility_id = v_facility_id;

  return v_archive_id;
end;
$$;

create or replace function public.activate_group_plan_archive(
  p_archive        bigint,
  p_outgoing_name  text default null,
  p_replace_active boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id         bigint := public.current_facility_id();
  v_outgoing_name       text;
  v_group_id            bigint;
  v_outgoing_archive_id bigint := null;
  v_activated_count     integer;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can activate an archived plan.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_archive is null then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  v_outgoing_name := nullif(btrim(p_outgoing_name, E' \t\r\n'), '');
  if v_outgoing_name is not null and char_length(v_outgoing_name) > 120 then
    raise exception 'Archived plan name can be at most 120 characters.'
      using errcode = 'invalid_parameter_value';
  end if;

  select a.group_id into v_group_id
  from public.group_plan_archives a
  where a.id = p_archive and a.facility_id = v_facility_id;

  if not found then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  -- Serialize concurrent archive/activate operations for the same Group or Club.
  perform pg_advisory_xact_lock(hashtext('group_plan_archive'), hashtext(v_group_id::text));

  -- Re-verify the target Archived plan after acquiring the per-Group lock.
  if not exists (
    select 1 from public.group_plan_archives a
    where a.id = p_archive and a.facility_id = v_facility_id
  ) then
    raise exception 'Archived plan not found.'
      using errcode = 'foreign_key_violation';
  end if;

  if exists (
    select 1 from public.group_schedule_entries
    where group_id = v_group_id and facility_id = v_facility_id
  ) then
    if not coalesce(p_replace_active, false) then
      raise exception 'Active plan has entries; confirm replacing it.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;
    v_outgoing_archive_id := public.archive_group_plan(v_group_id, v_outgoing_name);
  end if;

  insert into public.group_schedule_entries
    (group_id, facility_id, weekday, start_time, end_time, location_id, title)
  select v_group_id, v_facility_id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
  from public.group_plan_archive_entries e
  where e.archive_id = p_archive and e.facility_id = v_facility_id
  order by e.weekday, e.start_time, e.id;
  get diagnostics v_activated_count = row_count;

  return jsonb_build_object(
    'activated_entries', v_activated_count,
    'outgoing_archive_id', v_outgoing_archive_id
  );
end;
$$;
