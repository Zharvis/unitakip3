-- ─────────────────────────────────────────────────────────────
-- Attendance Module tenant isolation (#303, parent spec #299, ADR 0017):
--
-- 1. Add non-null facility_id (backfilled to the initial Facility) to all 6 Attendance tables:
--    attendance_settings, roll_call_titles, roll_call_marks, roll_call_mark_locations,
--    roll_calls, and roll_call_students, plus roll_call_summaries view.
-- 2. Convert attendance_settings from an id = 1 singleton to one row per Facility (PK facility_id).
-- 3. Scope per facility_id:
--    - roll_call_titles name uniqueness and position ordering.
--    - roll_call_marks name, code, and seeded key ('present', 'absent', 'excused') uniqueness,
--      position ordering (present 1st, absent 2nd, others behind), and seeded-mark protection
--      (allowing ON DELETE CASCADE when the parent Facility is deleted).
--    - Same-Facility composite foreign keys on roll_call_mark_locations, roll_calls, and
--      roll_call_students, plus same-Facility block_location_id validation and immutability
--      triggers for facility_id.
-- 4. Scope every Attendance RLS policy, view, and RPC strictly to current_facility_id(), deny
--    system_admin, and block inactive-Facility users (including Roll call takers).
-- 5. Add internal helper public.attendance_seed_facility(p_facility_id bigint) for #307.
-- ─────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────────────
-- 1. attendance_settings: convert singleton to one row per Facility
-- ─────────────────────────────────────────────────────────────
alter table public.attendance_settings
  add column facility_id bigint references public.facilities (id) on delete cascade;

update public.attendance_settings
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.attendance_settings
  drop constraint attendance_settings_pkey,
  drop constraint attendance_settings_id_check,
  drop column id,
  alter column facility_id set not null,
  add constraint attendance_settings_pkey primary key (facility_id);

comment on table public.attendance_settings is
  'Attendance''s settings, one row per Facility: the Rate band levels.';

insert into public.attendance_settings (facility_id)
select id from public.facilities
on conflict (facility_id) do nothing;

create trigger attendance_settings_prevent_facility_id_update
  before update of facility_id on public.attendance_settings
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.attendance_settings
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "admin update" on public.attendance_settings
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 2. roll_call_titles: facility_id, per-Facility uniqueness, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.roll_call_titles
  add column facility_id bigint references public.facilities (id) on delete cascade;

update public.roll_call_titles
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.roll_call_titles
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint roll_call_titles_name_key,
  add constraint roll_call_titles_facility_name_key unique (facility_id, name),
  add constraint roll_call_titles_id_facility_key unique (id, facility_id);

create index roll_call_titles_facility_pos_idx
  on public.roll_call_titles (facility_id, position, name, id);

create trigger roll_call_titles_prevent_facility_id_update
  before update of facility_id on public.roll_call_titles
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.roll_call_titles
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "taker read" on public.roll_call_titles
  using ((select public.is_roll_call_taker()) and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.roll_call_titles
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

-- ─────────────────────────────────────────────────────────────
-- 3. roll_call_marks: facility_id, per-Facility uniqueness & order, seeded protection, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.roll_call_marks
  add column facility_id bigint references public.facilities (id) on delete cascade;

update public.roll_call_marks
set facility_id = (select id from public.facilities order by id limit 1)
where facility_id is null;

alter table public.roll_call_marks
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint roll_call_marks_key_key,
  drop constraint roll_call_marks_name_key,
  add constraint roll_call_marks_facility_key_key unique (facility_id, key),
  add constraint roll_call_marks_facility_name_key unique (facility_id, name),
  add constraint roll_call_marks_id_facility_key unique (id, facility_id);

drop index public.roll_call_marks_code_idx;
create unique index roll_call_marks_facility_code_idx
  on public.roll_call_marks (facility_id, code);

create index roll_call_marks_facility_pos_idx
  on public.roll_call_marks (facility_id, position, name, id);

-- roll_call_marks uses column-level SELECT grants (weight stays staff-only via roll_call_mark_weights()).
grant select (facility_id) on public.roll_call_marks to authenticated;

create trigger roll_call_marks_prevent_facility_id_update
  before update of facility_id on public.roll_call_marks
  for each row execute function public.prevent_facility_id_update();

-- Seeded marks keep their key and cannot be deleted while their Facility exists (allows ON DELETE CASCADE).
create or replace function public.protect_seeded_roll_call_marks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.key is not null and exists (select 1 from public.facilities f where f.id = old.facility_id) then
      raise exception 'The % mark always exists and can''t be deleted.', old.name using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if new.key is distinct from old.key then
    raise exception 'A Roll call mark''s key can''t be changed.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.protect_seeded_roll_call_marks() from public, anon, authenticated;

-- Only attendance_seed_facility() (running as table owner) may insert marks with a key.
create or replace function public.refuse_roll_call_mark_key()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key is not null and not (
    pg_catalog.current_setting('attendance.seeding_facility', true) = 'on'
    and current_user = pg_catalog.pg_get_userbyid(
      (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid)
    )
  ) then
    raise exception 'Only the seeded Roll call marks have a key.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.refuse_roll_call_mark_key() from public, anon, authenticated;

-- Enforce per-Facility ordering: present comes before absent, and absent before every other mark.
create or replace function public.check_roll_call_mark_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.roll_call_marks p
    join public.roll_call_marks a
      on a.facility_id = p.facility_id and a.key = 'absent'
    where p.key = 'present'
      and (
        p.position >= a.position
        or exists (
          select 1
          from public.roll_call_marks other
          where other.facility_id = p.facility_id
            and (other.key is null or other.key not in ('present', 'absent'))
            and other.position <= a.position
        )
      )
  ) then
    raise exception 'Present and absent come first and second among the Roll call marks.'
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke execute on function public.check_roll_call_mark_order() from public, anon, authenticated;

alter policy "staff read" on public.roll_call_marks
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "taker read" on public.roll_call_marks
  using ((select public.is_roll_call_taker()) and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.roll_call_marks
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

create or replace function public.roll_call_mark_weights()
returns table (id bigint, weight smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.weight
  from public.roll_call_marks m
  where public.is_staff()
    and m.facility_id = (select public.current_facility_id());
$$;

revoke execute on function public.roll_call_mark_weights() from public, anon;
grant execute on function public.roll_call_mark_weights() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. attendance_seed_facility(p_facility_id): idempotent per-Facility seeding (#307)
-- ─────────────────────────────────────────────────────────────
create function public.attendance_seed_facility(p_facility_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null then
    raise exception 'p_facility_id is required.' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.attendance_settings (facility_id, yellow_from, green_from)
  values (p_facility_id, 75, 90)
  on conflict (facility_id) do nothing;

  perform set_config('attendance.seeding_facility', 'on', true);
  begin
    insert into public.roll_call_marks (facility_id, key, name, code, color, weight, position)
    select p_facility_id, v.key, v.name, v.code, v.color, v.weight, v.position
    from (values
      ('present'::text, 'Present'::text, 'p'::text, '#16a34a'::text, 100::smallint, 1),
      ('absent'::text,  'Absent'::text,  'a'::text, '#dc2626'::text, 0::smallint,   2),
      ('excused'::text, 'Excused'::text, 'e'::text, '#d97706'::text, null::smallint, 3)
    ) as v(key, name, code, color, weight, position)
    where not exists (
      select 1 from public.roll_call_marks m
      where m.facility_id = p_facility_id and m.key = v.key
    )
    on conflict on constraint roll_call_marks_facility_key_key do nothing;
  exception when others then
    perform set_config('attendance.seeding_facility', '', true);
    raise;
  end;
  perform set_config('attendance.seeding_facility', '', true);
end;
$$;

revoke execute on function public.attendance_seed_facility(bigint) from public, anon, authenticated;
grant execute on function public.attendance_seed_facility(bigint) to service_role;

-- Ensure any pre-existing Facilities have their default Attendance settings and seeded marks.
do $$
declare
  v_facility_id bigint;
begin
  for v_facility_id in select id from public.facilities order by id loop
    perform public.attendance_seed_facility(v_facility_id);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 5. Per-Facility list reordering RPCs
-- ─────────────────────────────────────────────────────────────
create or replace function public.move_roll_call_title(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_ids bigint[];
  v_pos int;
  v_other int;
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can reorder Roll call titles.' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.roll_call_titles where facility_id = v_facility_id for update;
  select array_agg(id order by position, name, id)
  into v_ids
  from public.roll_call_titles
  where facility_id = v_facility_id;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;
  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  if v_other < 1 or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.roll_call_titles t
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where t.id = o.id
    and t.facility_id = v_facility_id
    and t.position is distinct from o.pos;

  return true;
end;
$$;

revoke execute on function public.move_roll_call_title(bigint, boolean) from public, anon;
grant execute on function public.move_roll_call_title(bigint, boolean) to authenticated;

create or replace function public.move_roll_call_mark(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_ids bigint[];
  v_pos int;
  v_other int;
  v_pinned int;
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can reorder Roll call marks.' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.roll_call_marks where facility_id = v_facility_id for update;
  select array_agg(id order by case key when 'present' then 0 when 'absent' then 1 else 2 end, position, name, id),
         count(*) filter (where key in ('present', 'absent'))
  into v_ids, v_pinned
  from public.roll_call_marks
  where facility_id = v_facility_id;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Roll call mark with this id.' using errcode = 'invalid_parameter_value';
  end if;
  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  -- Present and absent hold the first places: they don't move, and nothing moves above them.
  if v_pos <= v_pinned or v_other <= v_pinned or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.roll_call_marks m
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where m.id = o.id
    and m.facility_id = v_facility_id
    and m.position is distinct from o.pos;

  return true;
end;
$$;

revoke execute on function public.move_roll_call_mark(bigint, boolean) from public, anon;
grant execute on function public.move_roll_call_mark(bigint, boolean) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 6. roll_call_mark_locations: facility_id, same-Facility FKs, triggers, RLS, RPCs
-- ─────────────────────────────────────────────────────────────
alter table public.roll_call_mark_locations
  add column facility_id bigint references public.facilities (id) on delete cascade;

update public.roll_call_mark_locations l
set facility_id = m.facility_id
from public.roll_call_marks m
where m.id = l.mark_id
  and l.facility_id is null;

alter table public.roll_call_mark_locations
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint roll_call_mark_locations_mark_id_fkey,
  add constraint roll_call_mark_locations_mark_facility_fkey
    foreign key (mark_id, facility_id)
    references public.roll_call_marks (id, facility_id) on delete cascade,
  drop constraint roll_call_mark_locations_location_id_fkey,
  add constraint roll_call_mark_locations_location_facility_fkey
    foreign key (location_id, facility_id)
    references public.locations (id, facility_id) on delete cascade,
  drop constraint roll_call_mark_locations_location_id_key,
  add constraint roll_call_mark_locations_facility_location_key unique (facility_id, location_id);

create index roll_call_mark_locations_facility_idx
  on public.roll_call_mark_locations (facility_id);

create function public.set_roll_call_mark_location_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select m.facility_id into new.facility_id
    from public.roll_call_marks m
    where m.id = new.mark_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_roll_call_mark_location_facility() from public, anon, authenticated;

create trigger set_roll_call_mark_location_facility
  before insert on public.roll_call_mark_locations
  for each row execute function public.set_roll_call_mark_location_facility();

create trigger roll_call_mark_locations_prevent_facility_id_update
  before update of facility_id on public.roll_call_mark_locations
  for each row execute function public.prevent_facility_id_update();

alter policy "staff read" on public.roll_call_mark_locations
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "admin write" on public.roll_call_mark_locations
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

create or replace function public.set_roll_call_mark_locations(p_mark_id bigint, p_location_ids bigint[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
begin
  if not public.is_facility_admin() or v_facility_id is null then
    raise exception 'Only admins can link Locations to a Roll call mark.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (
    select 1 from public.roll_call_marks
    where id = p_mark_id and facility_id = v_facility_id
  ) then
    raise exception 'No Roll call mark with this id.' using errcode = 'invalid_parameter_value';
  end if;

  delete from public.roll_call_mark_locations
  where mark_id = p_mark_id
    and facility_id = v_facility_id
    and not (location_id = any (coalesce(p_location_ids, '{}')));

  insert into public.roll_call_mark_locations (facility_id, mark_id, location_id)
  select v_facility_id, p_mark_id, l
  from unnest(coalesce(p_location_ids, '{}')) as l
  where not exists (
    select 1 from public.roll_call_mark_locations m
    where m.facility_id = v_facility_id
      and m.mark_id = p_mark_id
      and m.location_id = l
  );
end;
$$;

revoke execute on function public.set_roll_call_mark_locations(bigint, bigint[]) from public, anon;
grant execute on function public.set_roll_call_mark_locations(bigint, bigint[]) to authenticated;

drop function public.roll_call_prefill_mark(text, bigint);

create function public.roll_call_prefill_mark(
  p_block_source text,
  p_location_id bigint,
  p_facility_id bigint default public.current_facility_id()
)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.roll_call_mark_locations l
  join public.roll_call_marks m on m.id = l.mark_id and m.facility_id = l.facility_id
  where p_block_source = 'exception'
    and l.location_id = p_location_id
    and l.facility_id = p_facility_id
    and m.retired_at is null
    and (
      auth.role() = 'service_role'
      or (auth.uid() is null and nullif(auth.role(), '') is null)
      or l.facility_id = (select public.current_facility_id())
    );
$$;

revoke execute on function public.roll_call_prefill_mark(text, bigint, bigint) from public, anon;
grant execute on function public.roll_call_prefill_mark(text, bigint, bigint) to authenticated, service_role;

create function public.location_in_facility(p_location_id bigint, p_facility_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.locations l
    where l.id = p_location_id
      and l.facility_id = p_facility_id
      and (
        auth.role() = 'service_role'
        or (auth.uid() is null and nullif(auth.role(), '') is null)
        or l.facility_id = (select public.current_facility_id())
      )
  );
$$;

revoke execute on function public.location_in_facility(bigint, bigint) from public, anon;
grant execute on function public.location_in_facility(bigint, bigint) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- 7. roll_calls: facility_id, same-Facility FK, triggers, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.roll_calls
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.roll_calls rc
set facility_id = coalesce(
  (select t.facility_id from public.roll_call_titles t where t.id = rc.title_id),
  (select min(s.facility_id) from public.roll_call_students rcs join public.students s on s.id = rcs.student_id where rcs.roll_call_id = rc.id),
  (select id from public.facilities order by id limit 1)
)
where rc.facility_id is null;

alter table public.roll_calls
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  add constraint roll_calls_id_facility_key unique (id, facility_id),
  drop constraint roll_calls_title_id_fkey,
  add constraint roll_calls_title_facility_fkey
    foreign key (title_id, facility_id)
    references public.roll_call_titles (id, facility_id) on delete restrict;

drop index public.roll_calls_overview_idx;
create index roll_calls_facility_overview_idx
  on public.roll_calls (facility_id, status, started_at desc);

create function public.set_roll_call_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null and new.title_id is not null then
    select t.facility_id into new.facility_id
    from public.roll_call_titles t
    where t.id = new.title_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_roll_call_facility() from public, anon, authenticated;

create trigger a_set_roll_call_facility
  before insert on public.roll_calls
  for each row execute function public.set_roll_call_facility();

create trigger roll_calls_prevent_facility_id_update
  before update of facility_id on public.roll_calls
  for each row execute function public.prevent_facility_id_update();

create or replace function public.roll_call_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.title_id is not null
     and (tg_op = 'INSERT' or new.title_id is distinct from old.title_id)
     and exists (
       select 1 from public.roll_call_titles
       where id = new.title_id and facility_id = new.facility_id and retired_at is not null
     ) then
    raise exception 'A retired Roll call title can''t be assigned.' using errcode = 'invalid_parameter_value';
  end if;

  if tg_op = 'INSERT' then
    new.status := 'open';
    new.started_by := auth.uid();
    new.started_at := now();
    new.saved_by := null;
    new.saved_at := null;
    return new;
  end if;

  new.started_by := old.started_by;

  if new.started_at is distinct from old.started_at then
    if not public.is_staff() then
      raise exception 'Only staff can change a Roll call date.' using errcode = 'insufficient_privilege';
    end if;
    if new.started_at is null then
      raise exception 'Roll call date is required.' using errcode = 'invalid_parameter_value';
    end if;
    if (new.started_at at time zone 'Europe/Berlin')::date > (now() at time zone 'Europe/Berlin')::date then
      raise exception 'A Roll call date can''t be in the future.' using errcode = 'invalid_parameter_value';
    end if;
  end if;

  if old.status = 'saved' and new.status <> 'saved' then
    raise exception 'A saved Roll call can''t be reopened.' using errcode = 'invalid_parameter_value';
  end if;
  if old.status = 'open' and new.status = 'saved' then
    new.saved_by := auth.uid();
    new.saved_at := now();
  else
    new.saved_by := old.saved_by;
    new.saved_at := old.saved_at;
  end if;
  return new;
end;
$$;

revoke execute on function public.roll_call_lifecycle() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 8. roll_call_students: facility_id, same-Facility FKs, triggers, RLS
-- ─────────────────────────────────────────────────────────────
alter table public.roll_call_students
  add column facility_id bigint references public.facilities (id) on delete restrict;

update public.roll_call_students rcs
set facility_id = rc.facility_id
from public.roll_calls rc
where rc.id = rcs.roll_call_id
  and rcs.facility_id is null;

alter table public.roll_call_students
  alter column facility_id set not null,
  alter column facility_id set default public.current_facility_id(),
  drop constraint roll_call_students_roll_call_id_fkey,
  add constraint roll_call_students_roll_call_facility_fkey
    foreign key (roll_call_id, facility_id)
    references public.roll_calls (id, facility_id) on delete cascade,
  drop constraint roll_call_students_student_id_fkey,
  add constraint roll_call_students_student_facility_fkey
    foreign key (student_id, facility_id)
    references public.students (id, facility_id) on delete cascade,
  drop constraint roll_call_students_mark_id_fkey,
  add constraint roll_call_students_mark_facility_fkey
    foreign key (mark_id, facility_id)
    references public.roll_call_marks (id, facility_id) on delete restrict;

grant select (facility_id) on public.roll_call_students to authenticated;

create index roll_call_students_facility_idx
  on public.roll_call_students (facility_id);

create function public.set_roll_call_student_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.facility_id is null then
    select rc.facility_id into new.facility_id
    from public.roll_calls rc
    where rc.id = new.roll_call_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_roll_call_student_facility() from public, anon, authenticated;

create trigger a_set_roll_call_student_facility
  before insert on public.roll_call_students
  for each row execute function public.set_roll_call_student_facility();

create trigger roll_call_students_prevent_facility_id_update
  before update of facility_id on public.roll_call_students
  for each row execute function public.prevent_facility_id_update();

-- ─────────────────────────────────────────────────────────────
-- 9. Taker helpers & RLS policies on roll_calls and roll_call_students
-- ─────────────────────────────────────────────────────────────
create or replace function public.can_use_roll_call(p_roll_call_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.roll_calls rc
    where rc.id = p_roll_call_id
      and rc.facility_id = (select public.current_facility_id())
      and (public.is_staff()
           or (public.is_roll_call_taker() and public.taker_may_use_roll_call(rc.status, rc.scope_kind)))
  );
$$;

revoke execute on function public.can_use_roll_call(bigint) from public, anon;
grant execute on function public.can_use_roll_call(bigint) to authenticated;

create or replace function public.can_read_roll_call(p_roll_call_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.roll_calls rc
    where rc.id = p_roll_call_id
      and rc.facility_id = (select public.current_facility_id())
      and (public.is_staff()
           or (public.is_roll_call_taker() and public.taker_may_read_roll_call(rc.status, rc.scope_kind, rc.started_by, rc.saved_by, rc.saved_at)))
  );
$$;

revoke execute on function public.can_read_roll_call(bigint) from public, anon;
grant execute on function public.can_read_roll_call(bigint) to authenticated;

alter policy "staff all" on public.roll_calls
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "taker read" on public.roll_calls
  using (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.taker_may_read_roll_call(status, scope_kind, started_by, saved_by, saved_at)
  );

alter policy "taker update" on public.roll_calls
  using (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.taker_may_use_roll_call(status, scope_kind)
  )
  with check (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.taker_may_use_roll_call(status, scope_kind)
  );

alter policy "staff all" on public.roll_call_students
  using ((select public.is_staff()) and facility_id = (select public.current_facility_id()))
  with check ((select public.is_staff()) and facility_id = (select public.current_facility_id()));

alter policy "taker read" on public.roll_call_students
  using (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and exists (
      select 1 from public.roll_calls rc
      where rc.id = roll_call_id and rc.facility_id = roll_call_students.facility_id
    )
  );

alter policy "taker insert" on public.roll_call_students
  with check (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.can_use_roll_call(roll_call_id)
  );

alter policy "taker update" on public.roll_call_students
  using (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.can_use_roll_call(roll_call_id)
  )
  with check (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.can_use_roll_call(roll_call_id)
  );

alter policy "taker delete" on public.roll_call_students
  using (
    (select public.is_roll_call_taker())
    and facility_id = (select public.current_facility_id())
    and public.can_use_roll_call(roll_call_id)
  );

-- ─────────────────────────────────────────────────────────────
-- 10. student_is_active() & roll_call_student_marking()
-- ─────────────────────────────────────────────────────────────
create or replace function public.student_is_active(p_student_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.is_active
  from public.students s
  where s.id = p_student_id
    and s.facility_id = (select public.current_facility_id())
    and public.can_take_roll_calls();
$$;

revoke execute on function public.student_is_active(bigint) from public, anon;
grant execute on function public.student_is_active(bigint) to authenticated;

create or replace function public.roll_call_student_marking()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_storing boolean := tg_op = 'INSERT';
  v_prefill bigint;
begin
  if tg_op = 'INSERT' then
    if new.facility_id is null then
      select rc.facility_id into new.facility_id
      from public.roll_calls rc
      where rc.id = new.roll_call_id;
    end if;
    -- An unknown or cross-Facility student id (null) is left to the composite foreign key.
    if public.student_is_active(new.student_id) = false then
      raise exception 'Only active Students can be added to a Roll call.' using errcode = 'invalid_parameter_value';
    end if;
    if public.is_roll_call_taker() then
      new.block_label := null;
      new.block_source := null;
      new.block_detail := null;
      new.block_location_name := null;
      new.block_location_color := null;
      new.block_location_id := null;
    end if;
    new.mark_prefilled := false;
  else
    new.roll_call_id := old.roll_call_id;
    new.student_id := old.student_id;
    v_storing := current_user = 'service_role' and old.block_label is null and old.block_source is null;
    if not v_storing then
      new.block_label := old.block_label;
      new.block_source := old.block_source;
      new.block_detail := old.block_detail;
      new.block_location_name := old.block_location_name;
      new.block_location_color := old.block_location_color;
      new.block_location_id := old.block_location_id;
    end if;
    -- Still the schedule's mark until someone changes it.
    new.mark_prefilled := old.mark_prefilled and new.mark_id is not distinct from old.mark_id;
  end if;

  if v_storing and new.block_location_id is not null then
    if not public.location_in_facility(new.block_location_id, new.facility_id) then
      raise exception 'Block location must belong to the same Facility.' using errcode = 'check_violation';
    end if;
  end if;

  -- A Prefilled mark: the Block this write stores decides, once, for a row with no mark.
  if v_storing and new.mark_id is null then
    v_prefill := public.roll_call_prefill_mark(new.block_source, new.block_location_id, new.facility_id);
    if v_prefill is not null then
      new.mark_id := v_prefill;
      new.mark_prefilled := true;
    end if;
  end if;

  if new.mark_id is not null
     and (tg_op = 'INSERT' or new.mark_id is distinct from old.mark_id)
     and exists (
       select 1 from public.roll_call_marks
       where id = new.mark_id and facility_id = new.facility_id and retired_at is not null
     ) then
    raise exception 'A retired Roll call mark can''t be given.' using errcode = 'invalid_parameter_value';
  end if;

  if new.mark_prefilled and (tg_op = 'INSERT' or not old.mark_prefilled) then
    -- Given by the schedule: no person.
    new.marked_by := null;
    new.marked_at := now();
  elsif tg_op = 'INSERT' then
    if new.mark_id is null and new.note is null then
      new.marked_by := null;
      new.marked_at := null;
    else
      new.marked_by := auth.uid();
      new.marked_at := now();
    end if;
  elsif new.mark_id is distinct from old.mark_id or new.note is distinct from old.note then
    new.marked_by := auth.uid();
    new.marked_at := now();
  else
    new.marked_by := old.marked_by;
    new.marked_at := old.marked_at;
  end if;
  return new;
end;
$$;

revoke execute on function public.roll_call_student_marking() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 11. roll_call_summaries view
-- ─────────────────────────────────────────────────────────────
create or replace view public.roll_call_summaries with (security_invoker = true) as
select
  rc.id,
  rc.title_id,
  t.name as title,
  rc.status,
  rc.scope_kind,
  rc.scope_label,
  rc.started_at,
  rc.started_by,
  p.full_name as started_by_name,
  rc.saved_at,
  c.total,
  c.unmarked,
  c.counts,
  rc.public_id,
  rc.facility_id
from public.roll_calls rc
left join public.roll_call_titles t on t.id = rc.title_id and t.facility_id = rc.facility_id
left join public.profiles p on p.id = rc.started_by
cross join lateral (
  select
    count(*) as total,
    count(*) filter (where s.mark_id is null) as unmarked,
    coalesce((
      select jsonb_object_agg(m.mark_id::text, m.n)
      from (
        select mark_id, count(*) as n from public.roll_call_students
        where roll_call_id = rc.id and facility_id = rc.facility_id and mark_id is not null group by mark_id
      ) m
    ), '{}'::jsonb) as counts
  from public.roll_call_students s
  where s.roll_call_id = rc.id
    and s.facility_id = rc.facility_id
) c;

revoke all on public.roll_call_summaries from anon, authenticated;
grant select on public.roll_call_summaries to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 12. Attendance RPCs: strictly scoped to current_facility_id()
-- ─────────────────────────────────────────────────────────────
create or replace function public.roll_call_blocks(p_roll_call_id bigint default null, p_student_id bigint default null)
returns table (
  roll_call_id bigint,
  student_id bigint,
  block_label text,
  block_source text,
  block_detail text,
  block_location_name text,
  block_location_color text
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.roll_call_id, s.student_id, s.block_label, s.block_source, s.block_detail, s.block_location_name, s.block_location_color
  from public.roll_call_students s
  where public.is_staff()
    and s.facility_id = (select public.current_facility_id())
    and (p_roll_call_id is null or s.roll_call_id = p_roll_call_id)
    and (p_student_id is null or s.student_id = p_student_id);
$$;

revoke execute on function public.roll_call_blocks(bigint, bigint) from public, anon;
grant execute on function public.roll_call_blocks(bigint, bigint) to authenticated;

create or replace function public.student_group_id(p_student_id bigint)
returns bigint
language sql
stable
set search_path = ''
as $$
  select gm.group_id
  from public.group_members gm
  join public.students st on st.id = gm.student_id and st.facility_id = gm.facility_id
  where gm.student_id = p_student_id
    and gm.group_kind = 'group'
  limit 1;
$$;

revoke execute on function public.student_group_id(bigint) from public, anon, authenticated;

create or replace function public.roll_call_roster(p_roll_call_id bigint)
returns table (student_id bigint, first_name text, last_name text, is_active boolean, group_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select st.id, st.first_name, st.last_name, st.is_active, public.student_group_id(st.id)
  from public.roll_call_students s
  join public.students st on st.id = s.student_id and st.facility_id = s.facility_id
  where s.roll_call_id = p_roll_call_id
    and s.facility_id = (select public.current_facility_id())
    and public.can_read_roll_call(p_roll_call_id);
$$;

revoke execute on function public.roll_call_roster(bigint) from public, anon;
grant execute on function public.roll_call_roster(bigint) to authenticated;

create or replace function public.roll_call_candidates()
returns table (id bigint, first_name text, last_name text, group_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select st.id, st.first_name, st.last_name, public.student_group_id(st.id)
  from public.students st
  where st.is_active
    and st.facility_id = (select public.current_facility_id())
    and public.can_take_roll_calls();
$$;

revoke execute on function public.roll_call_candidates() from public, anon;
grant execute on function public.roll_call_candidates() to authenticated;

create or replace function public.roll_call_groups()
returns table (id bigint, name text, color text, kind text, member_ids bigint[])
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.name, g.color, g.kind::text,
    coalesce((
      select array_agg(gm.student_id order by gm.student_id)
      from public.group_members gm
      join public.students st on st.id = gm.student_id and st.facility_id = gm.facility_id
      where gm.group_id = g.id
        and gm.facility_id = g.facility_id
        and st.is_active
    ), '{}')
  from public.groups g
  where g.facility_id = (select public.current_facility_id())
    and public.can_take_roll_calls();
$$;

revoke execute on function public.roll_call_groups() from public, anon;
grant execute on function public.roll_call_groups() to authenticated;

create or replace function public.roll_call_new_rows(p_scope_kind text, p_students jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not public.can_take_roll_calls() or public.current_facility_id() is null then
    raise exception 'Only staff and Roll call takers can take Roll calls.' using errcode = 'insufficient_privilege';
  end if;
  if p_scope_kind = 'location' and not public.is_staff() then
    raise exception 'Only staff can choose students by Location.' using errcode = 'insufficient_privilege';
  end if;

  select jsonb_agg(r.row) into v_rows
  from (
    select distinct on ((t.e ->> 'student_id')::bigint) t.e as row
    from jsonb_array_elements(coalesce(p_students, '[]')) with ordinality as t(e, ord)
    where public.student_is_active((t.e ->> 'student_id')::bigint) is distinct from false
    order by (t.e ->> 'student_id')::bigint, t.ord
  ) r;
  if v_rows is null then
    raise exception 'A Roll call needs at least one active student.' using errcode = 'no_data_found';
  end if;
  return v_rows;
end;
$$;

revoke execute on function public.roll_call_new_rows(text, jsonb) from public, anon, authenticated;

create or replace function public.start_roll_call(p_title_id bigint, p_scope_kind text, p_scope_label text, p_students jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_id          bigint;
  v_rows        jsonb := public.roll_call_new_rows(p_scope_kind, p_students);
begin
  if p_title_id is not null
     and not exists (
       select 1 from public.roll_call_titles
       where id = p_title_id and facility_id = v_facility_id and retired_at is null
     ) then
    raise exception 'No active Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.roll_calls (facility_id, title_id, scope_kind, scope_label)
  values (v_facility_id, p_title_id, p_scope_kind, nullif(btrim(p_scope_label), ''))
  returning id into v_id;

  insert into public.roll_call_students
    (facility_id, roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
  select v_facility_id, v_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

revoke execute on function public.start_roll_call(bigint, text, text, jsonb) from public, anon;
grant execute on function public.start_roll_call(bigint, text, text, jsonb) to authenticated;

create or replace function public.set_roll_call_students(
  p_roll_call_id bigint,
  p_scope_kind text,
  p_scope_label text,
  p_students jsonb
)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_rows        jsonb := public.roll_call_new_rows(p_scope_kind, p_students);
  v_added       bigint[];
begin
  if not public.can_use_roll_call(p_roll_call_id) then
    raise exception 'No Roll call with this id.' using errcode = 'invalid_parameter_value';
  end if;

  update public.roll_calls
  set scope_kind = p_scope_kind,
      scope_label = nullif(btrim(p_scope_label), '')
  where id = p_roll_call_id
    and facility_id = v_facility_id;

  delete from public.roll_call_students
  where roll_call_id = p_roll_call_id
    and facility_id = v_facility_id
    and student_id not in (
      select r.student_id from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
    );

  with added as (
    insert into public.roll_call_students
      (facility_id, roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
    select v_facility_id, p_roll_call_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
    from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
    on conflict (roll_call_id, student_id) do nothing
    returning student_id
  )
  select coalesce(array_agg(student_id), '{}') into v_added from added;
  return v_added;
end;
$$;

revoke execute on function public.set_roll_call_students(bigint, text, text, jsonb) from public, anon;
grant execute on function public.set_roll_call_students(bigint, text, text, jsonb) to authenticated;

create or replace function public.save_roll_call(p_roll_call_id bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.roll_calls rc
  set status = 'saved'
  where rc.id = p_roll_call_id
    and rc.facility_id = (select public.current_facility_id())
    and rc.status = 'open'
    and public.can_use_roll_call(rc.id);
  return found;
end;
$$;

revoke execute on function public.save_roll_call(bigint) from public, anon;
grant execute on function public.save_roll_call(bigint) to authenticated;

create or replace function public.copy_roll_call(p_roll_call_id bigint, p_students jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_source      public.roll_calls;
  v_rows        jsonb;
  v_id          bigint;
begin
  if not public.can_read_roll_call(p_roll_call_id) then
    raise exception 'No Roll call with this id.' using errcode = 'invalid_parameter_value';
  end if;
  select * into v_source from public.roll_calls where id = p_roll_call_id and facility_id = v_facility_id;

  v_rows := public.roll_call_new_rows(v_source.scope_kind, (
    select coalesce(jsonb_agg(t.e order by t.ord), '[]')
    from jsonb_array_elements(coalesce(p_students, '[]')) with ordinality as t(e, ord)
    where exists (
      select 1 from public.roll_call_students s
      where s.roll_call_id = p_roll_call_id
        and s.facility_id = v_facility_id
        and s.student_id = (t.e ->> 'student_id')::bigint
    )
  ));

  insert into public.roll_calls (facility_id, title_id, scope_kind, scope_label)
  values (v_facility_id, null, v_source.scope_kind, v_source.scope_label)
  returning id into v_id;

  insert into public.roll_call_students
    (facility_id, roll_call_id, student_id, mark_id,
     block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
  select v_facility_id, v_id, r.student_id,
    (select s.mark_id
     from public.roll_call_students s
     join public.roll_call_marks m on m.id = s.mark_id and m.facility_id = s.facility_id and m.retired_at is null
     where s.roll_call_id = p_roll_call_id
       and s.facility_id = v_facility_id
       and s.student_id = r.student_id),
    r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

revoke execute on function public.copy_roll_call(bigint, jsonb) from public, anon;
grant execute on function public.copy_roll_call(bigint, jsonb) to authenticated;

create or replace function public.roll_call_lists_used()
returns table (list text, id bigint)
language sql
stable
set search_path = ''
as $$
  select 'title', t.id from public.roll_call_titles t
  where t.facility_id = (select public.current_facility_id())
    and exists (select 1 from public.roll_calls r where r.title_id = t.id and r.facility_id = t.facility_id)
  union all
  select 'mark', m.id from public.roll_call_marks m
  where m.facility_id = (select public.current_facility_id())
    and exists (select 1 from public.roll_call_students s where s.mark_id = m.id and s.facility_id = m.facility_id);
$$;

revoke execute on function public.roll_call_lists_used() from public, anon;
grant execute on function public.roll_call_lists_used() to authenticated;

create or replace function public.batch_update_roll_call_marks(p_edits jsonb)
returns table (roll_call_id bigint, student_id bigint)
language plpgsql
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
begin
  if not public.is_staff() or v_facility_id is null then
    raise exception 'Only staff can batch edit Roll call marks.' using errcode = 'insufficient_privilege';
  end if;

  if p_edits is null
     or jsonb_typeof(p_edits) <> 'array'
     or jsonb_array_length(p_edits) = 0 then
    raise exception 'Batch edits must be a non-empty JSON array.' using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    where jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'roll_call_id') <> 'number'
       or not ((e ->> 'roll_call_id') ~ '^[1-9][0-9]{0,17}$')
       or jsonb_typeof(e -> 'student_id') <> 'number'
       or not ((e ->> 'student_id') ~ '^[1-9][0-9]{0,17}$')
       or not (e ? 'expected_mark_id')
       or (
         (e -> 'expected_mark_id') <> 'null'::jsonb
         and (
           jsonb_typeof(e -> 'expected_mark_id') <> 'number'
           or not ((e ->> 'expected_mark_id') ~ '^[1-9][0-9]{0,17}$')
         )
       )
       or (
         (e ? 'mark_id')
         and (e -> 'mark_id') <> 'null'::jsonb
         and (
           jsonb_typeof(e -> 'mark_id') <> 'number'
           or not ((e ->> 'mark_id') ~ '^[1-9][0-9]{0,17}$')
         )
       )
  ) then
    raise exception 'Each batch edit must have positive roll_call_id, student_id, expected_mark_id (or null), and an active mark_id or null.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    group by (e ->> 'roll_call_id')::bigint, (e ->> 'student_id')::bigint
    having count(*) > 1
  ) then
    raise exception 'Duplicate (roll_call_id, student_id) pairs in batch edit.'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Lock targeted rows in deterministic (roll_call_id, student_id) order to avoid deadlocks.
  perform 1
  from public.roll_call_students rcs
  join (
    select
      (e ->> 'roll_call_id')::bigint as roll_call_id,
      (e ->> 'student_id')::bigint as student_id
    from jsonb_array_elements(p_edits) e
  ) edits
    on edits.roll_call_id = rcs.roll_call_id
   and edits.student_id = rcs.student_id
  where rcs.facility_id = v_facility_id
  order by rcs.roll_call_id, rcs.student_id
  for update of rcs;

  if exists (
    select 1
    from (
      select distinct (e ->> 'roll_call_id')::bigint as roll_call_id
      from jsonb_array_elements(p_edits) e
    ) rc_ids
    left join public.roll_calls rc
      on rc.id = rc_ids.roll_call_id and rc.facility_id = v_facility_id
    where rc.id is null or rc.status <> 'saved'
  ) then
    raise exception 'Batch edits only apply to existing saved Roll calls.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    left join public.roll_call_students rcs
      on rcs.roll_call_id = (e ->> 'roll_call_id')::bigint
     and rcs.student_id = (e ->> 'student_id')::bigint
     and rcs.facility_id = v_facility_id
    where rcs.id is null
  ) then
    raise exception 'Batch edits can only update existing Roll call student rows.'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_edits) e
    cross join lateral (
      select case
        when (e -> 'mark_id') is null or (e -> 'mark_id') = 'null'::jsonb then null
        else (e ->> 'mark_id')::bigint
      end as mark_id
    ) m
    left join public.roll_call_marks rcm
      on rcm.id = m.mark_id and rcm.facility_id = v_facility_id
    where m.mark_id is not null
      and (rcm.id is null or rcm.retired_at is not null)
  ) then
    raise exception 'A retired or unknown Roll call mark can''t be given.'
      using errcode = 'invalid_parameter_value';
  end if;

  return query
  select rcs.roll_call_id, rcs.student_id
  from jsonb_array_elements(p_edits) e
  join public.roll_call_students rcs
    on rcs.roll_call_id = (e ->> 'roll_call_id')::bigint
   and rcs.student_id = (e ->> 'student_id')::bigint
   and rcs.facility_id = v_facility_id
  where rcs.mark_id is distinct from (
    case
      when (e -> 'expected_mark_id') = 'null'::jsonb then null
      else (e ->> 'expected_mark_id')::bigint
    end
  )
  order by rcs.roll_call_id, rcs.student_id;

  if found then
    return;
  end if;

  update public.roll_call_students rcs
  set mark_id = edits.mark_id
  from (
    select
      (e ->> 'roll_call_id')::bigint as roll_call_id,
      (e ->> 'student_id')::bigint as student_id,
      case
        when (e -> 'mark_id') is null or (e -> 'mark_id') = 'null'::jsonb then null
        else (e ->> 'mark_id')::bigint
      end as mark_id
    from jsonb_array_elements(p_edits) e
  ) edits
  where rcs.roll_call_id = edits.roll_call_id
    and rcs.student_id = edits.student_id
    and rcs.facility_id = v_facility_id
    and rcs.mark_id is distinct from edits.mark_id;

  return;
end;
$$;

revoke execute on function public.batch_update_roll_call_marks(jsonb) from public, anon;
grant execute on function public.batch_update_roll_call_marks(jsonb) to authenticated;

create or replace function public.saved_mark_counts(p_from timestamptz, p_until timestamptz)
returns table (
  roll_call_id bigint,
  started_at   timestamptz,
  mark_id      bigint,
  cells        integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select rc.id as roll_call_id, rc.started_at, rcs.mark_id, count(*)::integer as cells
  from public.roll_calls rc
  join public.roll_call_students rcs
    on rcs.roll_call_id = rc.id and rcs.facility_id = rc.facility_id
  where public.is_staff()
    and rc.facility_id = (select public.current_facility_id())
    and rc.status = 'saved'
    and rc.started_at >= p_from
    and rc.started_at < p_until
  group by rc.id, rcs.mark_id
  order by rc.started_at, rc.id, rcs.mark_id nulls first;
$$;

revoke execute on function public.saved_mark_counts(timestamptz, timestamptz) from public, anon;
grant execute on function public.saved_mark_counts(timestamptz, timestamptz) to authenticated;

create or replace function public.my_attendance(p_from timestamptz default null)
returns table (
  roll_call_id bigint,
  title        text,
  started_at   timestamptz,
  mark_id      bigint,
  mark_key     text,
  mark_name    text,
  mark_code    text,
  mark_color   text,
  weight       smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select
      public.current_student_id() as student_id,
      public.current_facility_id() as facility_id
  )
  select
    rc.id as roll_call_id,
    t.name as title,
    rc.started_at,
    m.id as mark_id,
    m.key as mark_key,
    m.name as mark_name,
    m.code as mark_code,
    m.color as mark_color,
    m.weight
  from me
  join public.roll_call_students rcs
    on me.student_id is not null
   and me.facility_id is not null
   and rcs.facility_id = me.facility_id
   and rcs.student_id = me.student_id
   and rcs.mark_id is not null
  join public.roll_calls rc
    on rc.id = rcs.roll_call_id
   and rc.facility_id = me.facility_id
   and rc.status = 'saved'
   and (p_from is null or rc.started_at >= p_from)
  join public.roll_call_titles t
    on t.id = rc.title_id
   and t.facility_id = me.facility_id
  join public.roll_call_marks m
    on m.id = rcs.mark_id
   and m.facility_id = me.facility_id
  order by rc.started_at desc, rc.id desc;
$$;

revoke execute on function public.my_attendance(timestamptz) from public, anon;
grant execute on function public.my_attendance(timestamptz) to authenticated;

create or replace function public.my_rate_levels()
returns table (
  yellow_from smallint,
  green_from  smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.yellow_from, s.green_from
  from public.attendance_settings s
  where public.current_student_id() is not null
    and s.facility_id = (select public.current_facility_id());
$$;

revoke execute on function public.my_rate_levels() from public, anon;
grant execute on function public.my_rate_levels() to authenticated;
