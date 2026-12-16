-- ─────────────────────────────────────────────────────────────
-- Core tenant isolation and transfer privacy (#301, ADR 0017):
--
-- 1. Add non-null facility_id (backfilled to the initial Facility) to all Core tenant tables:
--    app_settings, students, groups, group_members, cycles, announcements, announcement_dismissals,
--    notifications, and scheduled_notifications.
-- 2. Keep push_subscriptions, notification_preferences, and profiles.onboarded_at User-scoped.
-- 3. Grant column-level SELECT on students.facility_id to authenticated.
-- 4. Scope uniqueness (groups.name) and Cycle non-overlap (cycles_no_overlap) per facility_id,
--    while keeping public_id globally unique.
-- 5. Enforce same-Facility invariants at the DB layer (profiles.student_id, group_members,
--    announcements.group_id, announcement_dismissals) and immutability of facility_id on tenant rows.
-- 6. Scope every Core RLS policy and RPC by facility_id = current_facility_id(), deny system_admin
--    all operational access, filter notifications & announcement_dismissals for transfer privacy,
--    and skip inactive Facilities in audience resolution and cron jobs.
-- ─────────────────────────────────────────────────────────────

-- Needed for GiST equality operator on bigint (facility_id) in cycles_no_overlap.
create extension if not exists btree_gist with schema extensions;

-- ─────────────────────────────────────────────────────────────
-- 1. Shared immutability trigger for tenant rows
-- ─────────────────────────────────────────────────────────────
create function public.prevent_facility_id_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is distinct from old.facility_id then
    raise exception 'facility_id is immutable.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.prevent_facility_id_update() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. app_settings: convert singleton to one row per Facility
-- ─────────────────────────────────────────────────────────────
alter table public.app_settings
  add column facility_id bigint references public.facilities (id) on delete cascade;

update public.app_settings
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.app_settings
  drop constraint app_settings_pkey,
  drop constraint app_settings_id_check,
  drop column id,
  alter column facility_id set not null,
  add constraint app_settings_pkey primary key (facility_id);

insert into public.app_settings (facility_id)
select id from public.facilities
on conflict (facility_id) do nothing;

create function public.create_app_settings_for_facility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.app_settings (facility_id)
  values (new.id)
  on conflict (facility_id) do nothing;
  return null;
end;
$$;

revoke execute on function public.create_app_settings_for_facility() from public, anon, authenticated;

create trigger facilities_create_app_settings
  after insert on public.facilities
  for each row execute function public.create_app_settings_for_facility();

create trigger app_settings_prevent_facility_id_update
  before update of facility_id on public.app_settings
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.app_settings
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student read" on public.app_settings
  using ((select public.current_student_id()) is not null and facility_id = (select public.current_facility_id()));

alter policy "admin update" on public.app_settings
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 3. students: facility_id, column SELECT grant, RLS, student_notes()
-- ─────────────────────────────────────────────────────────────
alter table public.students
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.students
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.students
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint students_id_facility_key unique (id, facility_id);

create index students_facility_idx on public.students (facility_id);

-- public.students uses column-level SELECT grants for authenticated (20261118000000_student_accounts.sql).
grant select (facility_id) on public.students to authenticated;

create trigger students_prevent_facility_id_update
  before update of facility_id on public.students
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.students
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student own read" on public.students
  using (id = (select public.current_student_id()) and facility_id = (select public.current_facility_id()));

alter policy "admin insert" on public.students
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

alter policy "admin delete" on public.students
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

alter policy "staff update" on public.students
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

create or replace function public.student_notes(p_student bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select notes
  from public.students
  where id = p_student
    and facility_id = (select public.current_facility_id())
    and (select public.is_staff());
$$;

-- ─────────────────────────────────────────────────────────────
-- 4. profiles: same-Facility Student linking, Facility-scoped RLS & delete_pending_user
-- ─────────────────────────────────────────────────────────────
create or replace function public.current_student_id()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select p.student_id
  from public.profiles p
  join public.facilities f on f.id = p.facility_id
  join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
  where p.id = (select auth.uid())
    and p.role = 'student'
    and f.is_active
    and s.is_active;
$$;

create or replace function public.is_roll_call_taker()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.facilities f on f.id = p.facility_id
    join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
    where p.id = (select auth.uid())
      and p.role = 'student'
      and f.is_active
      and s.is_active
      and p.roll_call_taker
  );
$$;

create or replace function public.keep_student_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role <> 'student' then
    new.student_id := null;
  end if;

  if new.student_id is not null then
    if not exists (
      select 1 from public.students s
      where s.id = new.student_id and s.facility_id = new.facility_id
    ) then
      raise exception 'A Student account can only link to a Student in the same Facility.'
        using errcode = 'check_violation';
    end if;

    if new.student_id is distinct from (case tg_op when 'UPDATE' then old.student_id end)
       and not exists (
         select 1 from public.students s
         where s.id = new.student_id and s.facility_id = new.facility_id and s.is_active
       ) then
      raise exception 'Only an active Student can be linked to an account.'
        using errcode = 'check_violation';
    end if;
  end if;

  -- The grant lapses wherever the link changes: a role change, unlinking or relinking, and
  -- deleting the Student (its `on delete set null` runs through here too).
  if tg_op = 'UPDATE'
     and (new.role is distinct from old.role or new.student_id is distinct from old.student_id) then
    new.roll_call_taker := false;
  end if;

  -- Granting Roll call taker needs a Student account linked to an active Student in the same Facility.
  if new.roll_call_taker
     and not coalesce(case tg_op when 'UPDATE' then old.roll_call_taker end, false)
     and not (
       new.role = 'student'
       and exists (
         select 1 from public.students s
         where s.id = new.student_id and s.facility_id = new.facility_id and s.is_active
       )
     ) then
    raise exception 'Only a Student account linked to an active Student can take Roll calls.'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger keep_student_link on public.profiles;
create trigger keep_student_link
  before insert or update of role, student_id, roll_call_taker, facility_id on public.profiles
  for each row execute function public.keep_student_link();

alter policy "staff read" on public.profiles
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "admin update" on public.profiles
  using (
    (select public.is_facility_admin())
    and facility_id = (select public.current_facility_id())
  )
  with check (
    (select public.is_facility_admin())
    and facility_id = (select public.current_facility_id())
    and role <> 'system_admin'
  );

create or replace function public.delete_pending_user(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role        public.app_role;
  v_facility_id bigint;
begin
  if not public.is_facility_admin() then
    raise exception 'Only admins can delete a User.' using errcode = 'insufficient_privilege';
  end if;

  -- Lock the profile so an approval running at the same time can't slip in between the check
  -- and the delete.
  select role, facility_id
    into v_role, v_facility_id
    from public.profiles
   where id = p_id
     for update;
  if not found or v_facility_id is distinct from public.current_facility_id() then
    raise exception 'No User with this id.' using errcode = 'no_data_found';
  end if;
  if v_role <> 'pending' then
    raise exception 'Only pending Users can be deleted.' using errcode = 'object_not_in_prerequisite_state';
  end if;

  delete from auth.users where id = p_id;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 5. groups & group_members: Facility-scoped uniqueness, same-Facility FKs, RLS, commands
-- ─────────────────────────────────────────────────────────────
alter table public.groups
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.groups
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.groups
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint groups_name_key,
  add constraint groups_facility_name_key unique (facility_id, name),
  add constraint groups_id_facility_key unique (id, facility_id),
  add constraint groups_id_kind_facility_key unique (id, kind, facility_id);

create index groups_facility_kind_name_idx on public.groups (facility_id, kind, name);

create trigger groups_prevent_facility_id_update
  before update of facility_id on public.groups
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.groups
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.groups
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

alter table public.group_members
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.group_members gm
set facility_id = g.facility_id
from public.groups g
where g.id = gm.group_id
  and gm.facility_id is null;

alter policy "student own read" on public.groups
  using (
    facility_id = (select public.current_facility_id())
    and exists (
      select 1 from public.group_members gm
      where gm.group_id = groups.id
        and gm.facility_id = groups.facility_id
        and gm.student_id = (select public.current_student_id())
    )
  );

alter table public.group_members
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint group_members_group_kind_fkey,
  add constraint group_members_group_kind_fkey
    foreign key (group_id, group_kind, facility_id)
    references public.groups (id, kind, facility_id) on delete cascade,
  drop constraint group_members_student_id_fkey,
  add constraint group_members_student_id_fkey
    foreign key (student_id, facility_id)
    references public.students (id, facility_id) on delete cascade;

create index group_members_facility_idx on public.group_members (facility_id);

create or replace function public.set_group_member_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select kind, coalesce(new.facility_id, facility_id)
    into new.group_kind, new.facility_id
    from public.groups
   where id = new.group_id;
  return new;
end;
$$;

drop trigger set_group_member_kind on public.group_members;
create trigger set_group_member_kind
  before insert or update of group_id, facility_id on public.group_members
  for each row execute function public.set_group_member_kind();

create trigger group_members_prevent_facility_id_update
  before update of facility_id on public.group_members
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.group_members
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student own read" on public.group_members
  using (
    student_id = (select public.current_student_id())
    and facility_id = (select public.current_facility_id())
  );

alter policy "staff write" on public.group_members
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

create or replace function public.set_student_group(p_students bigint[], p_group bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_left        bigint[];
  v_joined      bigint[] := '{}';
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can set a student''s Group.' using errcode = 'insufficient_privilege';
  end if;
  if p_group is not null and not exists (
    select 1 from public.groups where id = p_group and kind = 'group' and facility_id = v_facility_id
  ) then
    raise exception 'No Group with this id.' using errcode = 'invalid_parameter_value';
  end if;
  if exists (
    select 1 from unnest(p_students) s
    where not exists (
      select 1 from public.students st where st.id = s and st.facility_id = v_facility_id
    )
  ) then
    raise exception 'No Student with this id.' using errcode = 'foreign_key_violation';
  end if;

  with gone as (
    delete from public.group_members
    where student_id = any (p_students)
      and group_kind = 'group'
      and facility_id = v_facility_id
      and group_id is distinct from p_group
    returning student_id
  )
  select coalesce(array_agg(student_id), '{}') into v_left from gone;

  if p_group is not null then
    with joined as (
      insert into public.group_members (group_id, student_id, facility_id)
      select distinct p_group, s, v_facility_id from unnest(p_students) s
      on conflict (group_id, student_id) do nothing
      returning student_id
    )
    select coalesce(array_agg(student_id), '{}') into v_joined from joined;
  end if;

  return (select count(distinct s) from unnest(v_left || v_joined) s);
end;
$$;

create or replace function public.set_student_clubs(p_student bigint, p_clubs bigint[])
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_clubs       bigint[] := coalesce(p_clubs, '{}');
  v_left        int;
  v_joined      int;
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can set a student''s Clubs.' using errcode = 'insufficient_privilege';
  end if;
  if exists (
    select 1 from unnest(v_clubs) c
    where not exists (
      select 1 from public.groups where id = c and kind = 'club' and facility_id = v_facility_id
    )
  ) then
    raise exception 'No Club with this id.' using errcode = 'invalid_parameter_value';
  end if;
  if not exists (
    select 1 from public.students st where st.id = p_student and st.facility_id = v_facility_id
  ) then
    raise exception 'No Student with this id.' using errcode = 'foreign_key_violation';
  end if;

  delete from public.group_members
  where student_id = p_student
    and group_kind = 'club'
    and facility_id = v_facility_id
    and group_id <> all (v_clubs);
  get diagnostics v_left = row_count;

  insert into public.group_members (group_id, student_id, facility_id)
  select distinct c, p_student, v_facility_id from unnest(v_clubs) c
  on conflict (group_id, student_id) do nothing;
  get diagnostics v_joined = row_count;

  return v_left + v_joined > 0;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 6. cycles: facility_id, per-Facility non-overlap exclusion, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.cycles
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.cycles
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.cycles
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint cycles_no_overlap,
  add constraint cycles_no_overlap
    exclude using gist (facility_id with =, daterange(first_day, last_day, '[]') with &&);

create index cycles_facility_days_idx on public.cycles (facility_id, first_day, last_day);

create trigger cycles_prevent_facility_id_update
  before update of facility_id on public.cycles
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.cycles
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "student read" on public.cycles
  using ((select public.current_student_id()) is not null and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.cycles
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 7. announcements & announcement_dismissals: facility_id, same-Facility FKs, RLS, RPCs
-- ─────────────────────────────────────────────────────────────
alter table public.announcements
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.announcements
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.announcements
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint announcements_id_facility_key unique (id, facility_id),
  drop constraint announcements_group_id_fkey,
  add constraint announcements_group_facility_fkey
    foreign key (group_id, facility_id)
    references public.groups (id, facility_id) on delete cascade;

create index announcements_facility_created_idx
  on public.announcements (facility_id, created_at desc, id desc);

create index announcements_facility_show_until_idx
  on public.announcements (facility_id, show_until)
  where show_until is not null;

create trigger announcements_prevent_facility_id_update
  before update of facility_id on public.announcements
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.announcements
  using (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
    and (show_until is null or show_until >= (now() at time zone 'Europe/Berlin')::date)
  );

alter policy "staff insert" on public.announcements
  with check (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
  );

alter policy "staff update" on public.announcements
  using (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
  )
  with check (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
  );

alter policy "staff delete" on public.announcements
  using (
    (select public.is_staff())
    and facility_id = (select public.current_facility_id())
  );

alter policy "student read" on public.announcements
  using (
    (select public.current_student_id()) is not null
    and facility_id = (select public.current_facility_id())
    and (show_until is null or show_until >= (now() at time zone 'Europe/Berlin')::date)
    and (
      audience_type in ('everyone', 'all_students')
      or (
        audience_type = 'group'
        and exists (
          select 1
          from public.group_members gm
          where gm.group_id = announcements.group_id
            and gm.facility_id = announcements.facility_id
            and gm.student_id = (select public.current_student_id())
        )
      )
    )
  );

create or replace function public.announcement_author_names(p_announcement_ids bigint[])
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.id as user_id, p.full_name
  from public.announcements a
  join public.profiles p on p.id = a.created_by
  where a.id = any(p_announcement_ids)
    and a.facility_id = public.current_facility_id()
    and (a.show_until is null or a.show_until >= (now() at time zone 'Europe/Berlin')::date)
    and (
      public.is_staff()
      or (
        public.current_student_id() is not null
        and (
          a.audience_type in ('everyone', 'all_students')
          or (
            a.audience_type = 'group'
            and exists (
              select 1
              from public.group_members gm
              where gm.group_id = a.group_id
                and gm.facility_id = a.facility_id
                and gm.student_id = public.current_student_id()
            )
          )
        )
      )
    );
$$;

alter table public.announcement_dismissals
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.announcement_dismissals ad
set facility_id = a.facility_id
from public.announcements a
where a.id = ad.announcement_id
  and ad.facility_id is null;

alter table public.announcement_dismissals
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint announcement_dismissals_announcement_id_fkey,
  add constraint announcement_dismissals_announcement_facility_fkey
    foreign key (announcement_id, facility_id)
    references public.announcements (id, facility_id) on delete cascade;

create index announcement_dismissals_user_facility_idx
  on public.announcement_dismissals (user_id, facility_id);

create function public.set_announcement_dismissal_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select a.facility_id into new.facility_id
    from public.announcements a
    where a.id = new.announcement_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_announcement_dismissal_facility() from public, anon, authenticated;

create trigger set_announcement_dismissal_facility
  before insert on public.announcement_dismissals
  for each row execute function public.set_announcement_dismissal_facility();

create trigger announcement_dismissals_prevent_facility_id_update
  before update of facility_id on public.announcement_dismissals
  for each row execute function public.prevent_facility_id_update();

alter policy "own announcement_dismissals select" on public.announcement_dismissals
  using (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and (select public.current_student_id()) is not null
  );

alter policy "own announcement_dismissals insert" on public.announcement_dismissals
  with check (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and (select public.current_student_id()) is not null
    and exists (
      select 1 from public.announcements a
      where a.id = announcement_id
        and a.facility_id = facility_id
    )
  );

-- ─────────────────────────────────────────────────────────────
-- 8. notifications & scheduled_notifications: facility_id, transfer privacy, cron skipping
-- ─────────────────────────────────────────────────────────────
alter table public.notifications
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.notifications
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.notifications
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id();

create index notifications_user_facility_unread_idx
  on public.notifications (user_id, facility_id)
  where read_at is null and settled_at is null;

create index notifications_user_facility_created_idx
  on public.notifications (user_id, facility_id, created_at desc, id desc);

create index notifications_facility_settle_idx
  on public.notifications (facility_id, module, settle_key)
  where settled_at is null and settle_key is not null;

create function public.set_notification_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select p.facility_id into new.facility_id
    from public.profiles p
    where p.id = new.user_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_notification_facility() from public, anon, authenticated;

create trigger set_notification_facility
  before insert on public.notifications
  for each row execute function public.set_notification_facility();

create trigger notifications_prevent_facility_id_update
  before update of facility_id on public.notifications
  for each row execute function public.prevent_facility_id_update();

alter policy "own read" on public.notifications
  using (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

alter policy "own read_at update" on public.notifications
  using (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and settled_at is null
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  )
  with check (
    user_id = (select auth.uid())
    and facility_id = (select public.current_facility_id())
    and settled_at is null
    and ((select public.is_staff()) or (select public.current_student_id()) is not null)
  );

alter table public.scheduled_notifications
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.scheduled_notifications
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.scheduled_notifications
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id();

create index scheduled_notifications_facility_cancel_idx
  on public.scheduled_notifications (facility_id, module, cancel_key)
  where status = 'pending' and cancel_key is not null;

create function public.set_scheduled_notification_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    if new.audience_user_id is not null then
      select p.facility_id into new.facility_id from public.profiles p where p.id = new.audience_user_id;
    elsif new.audience_type = 'student' and new.audience_entity_id is not null then
      select s.facility_id into new.facility_id from public.students s where s.id = new.audience_entity_id;
    elsif new.audience_type = 'group' and new.audience_entity_id is not null then
      select g.facility_id into new.facility_id from public.groups g where g.id = new.audience_entity_id;
    elsif new.exclude_user_id is not null then
      select p.facility_id into new.facility_id from public.profiles p where p.id = new.exclude_user_id;
    else
      select f.id into new.facility_id from public.facilities f order by f.id limit 1;
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_scheduled_notification_facility() from public, anon, authenticated;

create trigger set_scheduled_notification_facility
  before insert on public.scheduled_notifications
  for each row execute function public.set_scheduled_notification_facility();

create trigger scheduled_notifications_prevent_facility_id_update
  before update of facility_id on public.scheduled_notifications
  for each row execute function public.prevent_facility_id_update();

-- Internal helper to resolve the Facility of a notification call when p_facility_id is omitted.
create function public.resolve_notification_facility_id(
  p_audience        public.notification_audience,
  p_user_id         uuid default null,
  p_entity_id       bigint default null,
  p_exclude_user_id uuid default null,
  p_facility_id     bigint default null
)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
begin
  if p_facility_id is not null then
    return p_facility_id;
  elsif p_audience = 'user' and p_user_id is not null then
    select p.facility_id into v_facility_id from public.profiles p where p.id = p_user_id;
    return v_facility_id;
  elsif p_audience = 'student' and p_entity_id is not null then
    select s.facility_id into v_facility_id from public.students s where s.id = p_entity_id;
    return v_facility_id;
  elsif p_audience = 'group' and p_entity_id is not null then
    select g.facility_id into v_facility_id from public.groups g where g.id = p_entity_id;
    return v_facility_id;
  elsif p_exclude_user_id is not null then
    select p.facility_id into v_facility_id from public.profiles p where p.id = p_exclude_user_id;
    return v_facility_id;
  else
    select f.id into v_facility_id from public.facilities f order by f.id limit 1;
    return v_facility_id;
  end if;
end;
$$;

revoke execute on function public.resolve_notification_facility_id(
  public.notification_audience, uuid, bigint, uuid, bigint
) from public, anon, authenticated;

-- Drop old Notification RPC signatures to avoid ambiguous overloads, then recreate Facility-aware versions.
drop function public.resolve_notification_audience(public.notification_audience, uuid, bigint, uuid);
drop function public.send_notifications(text, text, public.notification_audience, uuid, bigint, uuid, jsonb, text, text);
drop function public.settle_notifications(text, text);
drop function public.schedule_notification(text, text, public.notification_audience, timestamptz, uuid, bigint, uuid, jsonb, text, text, text);
drop function public.cancel_scheduled_notification(bigint, text, text);

create function public.resolve_notification_audience(
  p_audience        public.notification_audience,
  p_user_id         uuid default null,
  p_entity_id       bigint default null,
  p_exclude_user_id uuid default null,
  p_facility_id     bigint default null
)
returns table (user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
begin
  if p_audience = 'user' then
    if p_user_id is null or p_entity_id is not null then
      raise exception 'Audience "user" requires p_user_id and no p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'all_staff' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_staff" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'all_students' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_students" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'everyone' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "everyone" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'student' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "student" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'group' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "group" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  end if;

  v_facility_id := public.resolve_notification_facility_id(
    p_audience, p_user_id, p_entity_id, p_exclude_user_id, p_facility_id
  );
  if v_facility_id is null then
    return;
  end if;

  if p_audience = 'user' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      left join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.id = p_user_id
        and p.facility_id = v_facility_id
        and f.is_active
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'facility_admin', 'admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'all_staff' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role in ('staff', 'facility_admin', 'admin')
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'all_students' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'everyone' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      left join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'facility_admin', 'admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'student' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and p.student_id = p_entity_id
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'group' then
    return query
      select distinct p.id
      from public.group_members gm
      join public.groups g on g.id = gm.group_id and g.facility_id = gm.facility_id
      join public.students s on s.id = gm.student_id and s.facility_id = gm.facility_id
      join public.profiles p on p.student_id = s.id and p.facility_id = gm.facility_id
      join public.facilities f on f.id = gm.facility_id
      where gm.group_id = p_entity_id
        and gm.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;
  end if;
end;
$$;

create function public.send_notifications(
  p_module             text,
  p_kind               text,
  p_audience           public.notification_audience,
  p_audience_user_id   uuid default null,
  p_audience_entity_id bigint default null,
  p_exclude_user_id    uuid default null,
  p_params             jsonb default '{}'::jsonb,
  p_link               text default '/',
  p_settle_key         text default null,
  p_facility_id        bigint default null
)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
begin
  v_facility_id := public.resolve_notification_facility_id(
    p_audience, p_audience_user_id, p_audience_entity_id, p_exclude_user_id, p_facility_id
  );

  return query
    insert into public.notifications (facility_id, user_id, module, kind, params, link, settle_key)
    select v_facility_id, r.user_id, p_module, p_kind, coalesce(p_params, '{}'::jsonb), p_link, p_settle_key
    from public.resolve_notification_audience(
      p_audience, p_audience_user_id, p_audience_entity_id, p_exclude_user_id, v_facility_id
    ) r
    returning *;
end;
$$;

create function public.settle_notifications(
  p_module      text,
  p_settle_key  text,
  p_facility_id bigint default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications
  set settled_at = now()
  where module = p_module
    and settle_key = p_settle_key
    and settled_at is null
    and (p_facility_id is null or facility_id = p_facility_id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.settle_announcement_notifications_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.settle_notifications('core', 'announcement:' || old.id, old.facility_id);
  return null;
end;
$$;

create or replace function public.settle_expired_announcement_notifications(
  p_at timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.notifications n
     set settled_at = now()
    from public.announcements a
    join public.facilities f on f.id = a.facility_id
   where n.module = 'core'
     and n.settled_at is null
     and n.settle_key = 'announcement:' || a.id
     and n.facility_id = a.facility_id
     and f.is_active
     and a.show_until is not null
     and a.show_until < (coalesce(p_at, now()) at time zone 'Europe/Berlin')::date;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.schedule_notification(
  p_module             text,
  p_kind               text,
  p_audience           public.notification_audience,
  p_send_at            timestamptz,
  p_audience_user_id   uuid default null,
  p_audience_entity_id bigint default null,
  p_exclude_user_id    uuid default null,
  p_params             jsonb default '{}'::jsonb,
  p_link               text default '/',
  p_settle_key         text default null,
  p_cancel_key         text default null,
  p_facility_id        bigint default null
)
returns public.scheduled_notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
  v_row         public.scheduled_notifications;
begin
  v_facility_id := public.resolve_notification_facility_id(
    p_audience, p_audience_user_id, p_audience_entity_id, p_exclude_user_id, p_facility_id
  );
  if v_facility_id is null then
    raise exception 'A Facility is required to schedule a notification.'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.scheduled_notifications (
    facility_id,
    module,
    kind,
    audience_type,
    audience_user_id,
    audience_entity_id,
    exclude_user_id,
    params,
    link,
    settle_key,
    cancel_key,
    send_at
  )
  values (
    v_facility_id,
    p_module,
    p_kind,
    p_audience,
    p_audience_user_id,
    p_audience_entity_id,
    p_exclude_user_id,
    coalesce(p_params, '{}'::jsonb),
    p_link,
    p_settle_key,
    p_cancel_key,
    p_send_at
  )
  returning * into v_row;

  return v_row;
end;
$$;

create function public.cancel_scheduled_notification(
  p_id          bigint default null,
  p_module      text default null,
  p_cancel_key  text default null,
  p_facility_id bigint default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_id is not null and p_module is null and p_cancel_key is null then
    update public.scheduled_notifications
    set status = 'cancelled'
    where id = p_id
      and status = 'pending'
      and (p_facility_id is null or facility_id = p_facility_id);
  elsif p_id is null and p_module is not null and p_cancel_key is not null then
    update public.scheduled_notifications
    set status = 'cancelled'
    where module = p_module
      and cancel_key = p_cancel_key
      and status = 'pending'
      and (p_facility_id is null or facility_id = p_facility_id);
  else
    raise exception 'Provide either p_id alone or both p_module and p_cancel_key.'
      using errcode = 'invalid_parameter_value';
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.claim_due_scheduled_notifications(
  p_limit integer default 100
)
returns setof public.notifications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed_ids bigint[];
  v_schedule    public.scheduled_notifications%rowtype;
begin
  if p_limit is null or p_limit <= 0 then
    raise exception 'p_limit must be positive.'
      using errcode = 'invalid_parameter_value';
  end if;

  with due as (
    select sn.id
    from public.scheduled_notifications sn
    join public.facilities f on f.id = sn.facility_id
    where sn.status = 'pending'
      and sn.send_at <= now()
      and f.is_active
    order by sn.send_at asc, sn.id asc
    limit p_limit
    for update of sn skip locked
  ),
  claimed as (
    update public.scheduled_notifications s
    set status = 'delivering'
    from due
    where s.id = due.id
    returning s.id
  )
  select coalesce(array_agg(id), '{}'::bigint[])
  into v_claimed_ids
  from claimed;

  if cardinality(v_claimed_ids) = 0 then
    return;
  end if;

  for v_schedule in
    select *
    from public.scheduled_notifications
    where id = any(v_claimed_ids)
    order by send_at asc, id asc
  loop
    return query
      insert into public.notifications (facility_id, user_id, module, kind, params, link, settle_key)
      select
        v_schedule.facility_id,
        r.user_id,
        v_schedule.module,
        v_schedule.kind,
        v_schedule.params,
        v_schedule.link,
        v_schedule.settle_key
      from public.resolve_notification_audience(
        v_schedule.audience_type,
        v_schedule.audience_user_id,
        v_schedule.audience_entity_id,
        v_schedule.exclude_user_id,
        v_schedule.facility_id
      ) r
      returning *;

    update public.scheduled_notifications
    set status = 'delivered',
        delivered_at = now()
    where id = v_schedule.id;
  end loop;
end;
$$;

-- Privilege hygiene on recreated Notification RPCs.
revoke execute on function public.resolve_notification_audience(
  public.notification_audience, uuid, bigint, uuid, bigint
) from public, anon, authenticated;
grant execute on function public.resolve_notification_audience(
  public.notification_audience, uuid, bigint, uuid, bigint
) to service_role;

revoke execute on function public.send_notifications(
  text, text, public.notification_audience, uuid, bigint, uuid, jsonb, text, text, bigint
) from public, anon, authenticated;
grant execute on function public.send_notifications(
  text, text, public.notification_audience, uuid, bigint, uuid, jsonb, text, text, bigint
) to service_role;

revoke execute on function public.settle_notifications(text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.settle_notifications(text, text, bigint)
  to service_role;

revoke execute on function public.schedule_notification(
  text, text, public.notification_audience, timestamptz, uuid, bigint, uuid, jsonb, text, text, text, bigint
) from public, anon, authenticated;
grant execute on function public.schedule_notification(
  text, text, public.notification_audience, timestamptz, uuid, bigint, uuid, jsonb, text, text, text, bigint
) to service_role;

revoke execute on function public.cancel_scheduled_notification(bigint, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.cancel_scheduled_notification(bigint, text, text, bigint)
  to service_role;
