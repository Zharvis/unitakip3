-- ─────────────────────────────────────────────────────────────
-- Facilities foundation, initial backfill, and Facility-aware Core auth helpers (#300, ADR 0017):
--
-- 1. public.facilities table with CSPRNG 6-char public_id, 8-char uppercase Crockford Base32
--    join_code, column-level SELECT (excluding join_code), and own-facility RLS.
-- 2. Initial active Facility backfill attaching all existing profiles.
-- 3. profiles.facility_id and role/facility invariants for system_admin and Facility roles.
-- 4. Core SQL auth helpers: current_facility_id(), is_facility_admin(), is_system_admin(),
--    plus Facility-aware is_admin(), is_staff(), current_student_id(), is_roll_call_taker().
-- ─────────────────────────────────────────────────────────────

-- 1. CSPRNG Facility join_code generator (8 chars, uppercase Crockford Base32, zero modulo bias).
create function public.generate_facility_join_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes    bytea := decode(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 'hex');
  v_offsets  constant int[] := array[0, 1, 2, 3, 4, 5, 7, 9];
  v_out      text := '';
  v_idx      int;
begin
  -- Bytes 0..5, 7, and 9 are pure random bits in UUIDv4 (version is in byte 6, variant in byte 8).
  foreach v_idx in array v_offsets loop
    v_out := v_out || substr(v_alphabet, (get_byte(v_bytes, v_idx) & 31) + 1, 1);
  end loop;
  return v_out;
end;
$$;

revoke execute on function public.generate_facility_join_code() from public, anon, authenticated;

-- BEFORE INSERT trigger: populates new.join_code when omitted, retrying on unique collision.
create function public.assign_facility_join_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate text;
  i           int;
begin
  if new.join_code is not null then
    return new;
  end if;

  for i in 1..20 loop
    v_candidate := public.generate_facility_join_code();
    if not exists (select 1 from public.facilities where join_code = v_candidate) then
      new.join_code := v_candidate;
      return new;
    end if;
  end loop;

  raise exception 'Could not allocate unique join_code for public.facilities after 20 attempts.'
    using errcode = 'unique_violation';
end;
$$;

revoke execute on function public.assign_facility_join_code() from public, anon, authenticated;

-- 2. Facilities table.
create table public.facilities (
  id         bigint generated always as identity primary key,
  public_id  text not null unique constraint facilities_public_id_check check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$'),
  name       text not null constraint facilities_name_check check (btrim(name) <> '' and name = btrim(name)),
  join_code  text not null unique constraint facilities_join_code_check check (join_code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.facilities.public_id is
  'Immutable 6-character lowercase Crockford Base32 identifier used in /system URLs (ADR 0015, ADR 0017).';
comment on column public.facilities.join_code is
  '8-character uppercase Crockford Base32 Facility code; never exposed via table SELECT to authenticated/anon.';

create trigger facilities_assign_public_id
  before insert on public.facilities
  for each row execute function public.assign_public_id();

create trigger facilities_prevent_public_id_update
  before update on public.facilities
  for each row execute function public.prevent_public_id_update();

create trigger facilities_assign_join_code
  before insert on public.facilities
  for each row execute function public.assign_facility_join_code();

create trigger facilities_touch
  before update on public.facilities
  for each row execute function public.touch_updated_at();

-- Column-level SELECT keeps join_code hidden from authenticated/anon; service_role retains full access.
alter table public.facilities enable row level security;

revoke all on public.facilities from anon, authenticated;
grant select (id, public_id, name, is_active, created_at, updated_at)
  on public.facilities to authenticated;

-- 3. Attach profiles to Facilities, backfill all existing profiles into one initial active Facility,
--    and enforce role/facility invariants.
alter table public.profiles
  add column facility_id bigint references public.facilities (id) on delete restrict;

create index profiles_facility_idx on public.profiles (facility_id);

create policy "own facility read" on public.facilities
  for select to authenticated
  using (id = (select p.facility_id from public.profiles p where p.id = (select auth.uid())));

with initial_facility as (
  insert into public.facilities (name)
  values ('Default Facility')
  returning id
)
update public.profiles
set facility_id = (select id from initial_facility)
where facility_id is null;

alter table public.profiles
  add constraint profiles_system_admin_invariants check (
    role <> 'system_admin'
    or (facility_id is null and student_id is null and roll_call_taker = false)
  ),
  add constraint profiles_facility_required_for_role check (
    role not in ('student', 'staff', 'facility_admin', 'admin')
    or facility_id is not null
  );

-- 4. Core SQL authorization helpers (Facility-aware).
create function public.current_facility_id()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select f.id
  from public.profiles p
  join public.facilities f on f.id = p.facility_id
  where p.id = (select auth.uid())
    and p.role <> 'system_admin'
    and f.is_active;
$$;

revoke execute on function public.current_facility_id() from public, anon;
grant execute on function public.current_facility_id() to authenticated;

create function public.is_facility_admin()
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
    where p.id = (select auth.uid())
      and p.role in ('facility_admin', 'admin')
      and f.is_active
  );
$$;

revoke execute on function public.is_facility_admin() from public, anon;
grant execute on function public.is_facility_admin() to authenticated;

create function public.is_system_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'system_admin'
      and p.facility_id is null
  );
$$;

revoke execute on function public.is_system_admin() from public, anon;
grant execute on function public.is_system_admin() to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_facility_admin();
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.is_staff()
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
    where p.id = (select auth.uid())
      and p.role in ('staff', 'facility_admin', 'admin')
      and f.is_active
  );
$$;

revoke execute on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;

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
  join public.students s on s.id = p.student_id
  where p.id = (select auth.uid())
    and p.role = 'student'
    and f.is_active
    and s.is_active;
$$;

revoke execute on function public.current_student_id() from public, anon;
grant execute on function public.current_student_id() to authenticated;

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
    join public.students s on s.id = p.student_id
    where p.id = (select auth.uid())
      and p.role = 'student'
      and f.is_active
      and s.is_active
      and p.roll_call_taker
  );
$$;

revoke execute on function public.is_roll_call_taker() from public, anon;
grant execute on function public.is_roll_call_taker() to authenticated;
