-- Test helpers, loaded by scripts/test-db.mjs at the start of every test file.
--
-- Everything here is created in pg_temp inside the test's transaction, so nothing is left in the
-- database: the transaction always rolls back. Call helpers schema-qualified: `pg_temp.name(...)`.
--
-- Fixtures are created as the connection's own role (`postgres`), which owns the tables, so RLS
-- doesn't get in the way. To run queries as a user, switch with one of the act_as_* helpers;
-- switch back with pg_temp.act_as_owner() before creating more fixtures.

-- ─────────────────────────────────────────────────────────────
-- Assertions. A failed assertion raises 'FAILED: <name>', which stops the file.
-- ─────────────────────────────────────────────────────────────
create function pg_temp.assert(p_ok boolean, p_name text)
returns void
language plpgsql
as $$
begin
  if p_ok is not true then
    raise exception 'FAILED: %', p_name;
  end if;
end;
$$;

create function pg_temp.assert_eq(p_actual anyelement, p_expected anyelement, p_name text)
returns void
language plpgsql
as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'FAILED: %', p_name
      using detail = format('expected: %s%sactual:   %s', p_expected, E'\n', p_actual);
  end if;
end;
$$;

-- Both queries must return the same rows (as a multiset, order ignored). They run as the current
-- role, so RLS applies to `p_actual` when acting as a user.
create function pg_temp.assert_rows(p_actual text, p_expected text, p_name text)
returns void
language plpgsql
as $$
declare
  v_missing text;
  v_extra   text;
begin
  execute format(
    'select string_agg(r::text, E''\n'') from ((%s) except all (%s)) r', p_expected, p_actual
  ) into v_missing;
  execute format(
    'select string_agg(r::text, E''\n'') from ((%s) except all (%s)) r', p_actual, p_expected
  ) into v_extra;
  if v_missing is not null or v_extra is not null then
    raise exception 'FAILED: %', p_name
      using detail = format('missing rows:%s%s%sunexpected rows:%s%s',
        E'\n', coalesce(v_missing, '(none)'), E'\n', E'\n', coalesce(v_extra, '(none)'));
  end if;
end;
$$;

-- `p_sql` must raise the error code `p_sqlstate` (e.g. '42501' for permission denied). The code
-- is required, so a typo in `p_sql` can't pass as the expected error. The statement runs in a
-- savepoint, so the test carries on afterwards.
create function pg_temp.assert_raises(p_sql text, p_name text, p_sqlstate text)
returns void
language plpgsql
as $$
declare
  v_state text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state <> p_sqlstate then
      raise exception 'FAILED: %', p_name
        using detail = format('expected error %s, got %s: %s', p_sqlstate, v_state, sqlerrm);
    end if;
      return;
  end;
  raise exception 'FAILED: %', p_name using detail = 'expected an error, none was raised';
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Acting as a user. The role and JWT claims are set transaction-locally, the way PostgREST does.
-- ─────────────────────────────────────────────────────────────

-- Back to the connection's own role, for creating fixtures.
create function pg_temp.act_as_owner()
returns void
language plpgsql
as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

create function pg_temp.act_as_anon()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('role', 'anon', true);
end;
$$;

create function pg_temp.act_as_service_role()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
  perform set_config('role', 'service_role', true);
end;
$$;

-- Act as the signed-in user `p_user` (an id from pg_temp.create_user).
create function pg_temp.act_as(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- Shortcuts: create a fresh user with the given role and act as them. Return the user's id.
-- They work from any role: the user is created as the owner first.
create function pg_temp.default_facility_id()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$ select id from public.facilities order by id limit 1 $$;

create function pg_temp.act_as_new(
  p_role public.app_role,
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns uuid
language plpgsql
as $$
declare
  v_user uuid;
begin
  perform pg_temp.act_as_owner();
  v_user := pg_temp.create_user(p_role, p_facility_id);
  perform pg_temp.act_as(v_user);
  return v_user;
end;
$$;

create function pg_temp.act_as_pending()        returns uuid language sql as $$ select pg_temp.act_as_new('pending') $$;
-- A User with the `student` role. Not linked to a Student, so not yet a Student account.
create function pg_temp.act_as_student_role()   returns uuid language sql as $$ select pg_temp.act_as_new('student') $$;
create function pg_temp.act_as_staff()          returns uuid language sql as $$ select pg_temp.act_as_new('staff') $$;
create function pg_temp.act_as_facility_admin() returns uuid language sql as $$ select pg_temp.act_as_new('facility_admin') $$;
create function pg_temp.act_as_system_admin()   returns uuid language sql as $$ select pg_temp.act_as_new('system_admin', null) $$;

-- ─────────────────────────────────────────────────────────────
-- Fixtures. Call them as the owner (the default, or after pg_temp.act_as_owner()).
-- Names get a random suffix, since the hosted database already holds real rows with unique
-- names. Tests compare names through the fixture's id, never as literals.
-- ─────────────────────────────────────────────────────────────
-- Name a fixture id so queries can refer to it as pg_temp.fx('name'), also while acting as a user
-- (it's kept in a transaction-local setting, which every role can read). Returns the id.
--   select pg_temp.remember('ada', pg_temp.create_student('Ada'));
--   … where student_id = pg_temp.fx('ada')
create function pg_temp.remember(p_name text, p_id bigint)
returns bigint
language sql
as $$ select set_config('fixture.' || p_name, p_id::text, true)::bigint $$;

create function pg_temp.fx(p_name text)
returns bigint
language plpgsql
stable
as $$
declare
  v_id text := current_setting('fixture.' || p_name, true);
begin
  if coalesce(v_id, '') = '' then
    raise exception 'No fixture named "%" (use pg_temp.remember)', p_name;
  end if;
  return v_id::bigint;
end;
$$;

-- Several named ids at once, for filtering: `where student_id = any(pg_temp.fx_ids('ada', 'ben'))`.
create function pg_temp.fx_ids(variadic p_names text[])
returns bigint[]
language sql
stable
as $$ select array(select pg_temp.fx(n) from unnest(p_names) n) $$;

create function pg_temp.unique_name(p_name text)
returns text
language sql
as $$ select p_name || ' #' || substr(md5(random()::text), 1, 8) $$;

create function pg_temp.create_facility(
  p_name text default 'Facility',
  p_is_active boolean default true
)
returns bigint
language plpgsql
as $$
declare
  v_id bigint;
begin
  insert into public.facilities (name, is_active)
  values (pg_temp.unique_name(p_name), p_is_active)
  returning id into v_id;
  perform public.schedules_seed_facility(v_id);
  perform public.attendance_seed_facility(v_id);
  perform public.duties_seed_facility(v_id);
  return v_id;
end;
$$;

-- A signed-in user (auth.users row + its profile) with the given role and optional Facility.
-- system_admin always gets facility_id = null regardless of p_facility_id.
create function pg_temp.create_user(
  p_role public.app_role default 'pending',
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
  v_facility_id bigint := case when p_role = 'system_admin' then null else p_facility_id end;
begin
  insert into auth.users (id, email, raw_user_meta_data, aud, role)
  values (v_id, 'test-' || v_id || '@example.test',
          jsonb_build_object('full_name', 'Test ' || p_role), 'authenticated', 'authenticated');
  update public.profiles
  set role = p_role,
      facility_id = v_facility_id
  where id = v_id;
  return v_id;
end;
$$;

create function pg_temp.facility_id(p_facility_id bigint default pg_temp.default_facility_id())
returns bigint
language sql
as $$ select id from public.locations where role = 'facility' and facility_id = p_facility_id $$;

create function pg_temp.uni_id(p_facility_id bigint default pg_temp.default_facility_id())
returns bigint
language sql
as $$ select id from public.locations where role = 'uni' and facility_id = p_facility_id $$;

create function pg_temp.create_location(
  p_name text default 'Location',
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns bigint
language sql
as $$
  insert into public.locations (name, facility_id) values (pg_temp.unique_name(p_name), p_facility_id)
  returning id
$$;

create function pg_temp.create_student(
  p_first_name text default 'Test',
  p_last_name text default 'Student',
  p_is_active boolean default true,
  p_outside_paused boolean default false,
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns bigint
language sql
as $$
  insert into public.students (first_name, last_name, is_active, outside_paused, facility_id)
  values (p_first_name, p_last_name, p_is_active, p_outside_paused, p_facility_id)
  returning id
$$;

-- A Group (kind = 'group'), optionally with members.
create function pg_temp.create_group(
  p_name text default 'Group',
  p_members bigint[] default '{}',
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns bigint
language plpgsql
as $$
declare
  v_id bigint;
begin
  insert into public.groups (name, facility_id) values (pg_temp.unique_name(p_name), p_facility_id) returning id into v_id;
  insert into public.group_members (group_id, student_id, facility_id) select v_id, unnest(p_members), p_facility_id;
  return v_id;
end;
$$;

-- A Club (a group with kind = 'club', see docs/CONTEXT.md), optionally with members. Add Club
-- plan entries with pg_temp.add_group_entry: Groups and Clubs share the plan-entry table.
create function pg_temp.create_club(
  p_name text default 'Club',
  p_members bigint[] default '{}',
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns bigint
language plpgsql
as $$
declare
  v_id bigint;
begin
  insert into public.groups (name, kind, facility_id) values (pg_temp.unique_name(p_name), 'club', p_facility_id) returning id into v_id;
  insert into public.group_members (group_id, student_id, facility_id) select v_id, unnest(p_members), p_facility_id;
  return v_id;
end;
$$;

-- A Uni plan entry. Weekday: 1 = Monday … 7 = Sunday, times in facility time.
create function pg_temp.add_uni_entry(
  p_student bigint, p_weekday int, p_start time, p_end time, p_title text default null
)
returns bigint
language sql
as $$
  insert into public.student_schedule_entries (student_id, weekday, start_time, end_time, title)
  values (p_student, p_weekday, p_start, p_end, p_title)
  returning id
$$;

create function pg_temp.add_group_entry(
  p_group bigint, p_weekday int, p_start time, p_end time,
  p_location bigint, p_title text default null
)
returns bigint
language sql
as $$
  insert into public.group_schedule_entries
    (group_id, weekday, start_time, end_time, location_id, title)
  values (p_group, p_weekday, p_start, p_end, p_location, p_title)
  returning id
$$;

create function pg_temp.create_group_plan_archive(p_group bigint, p_name text default null)
returns bigint
language sql
as $$
  insert into public.group_plan_archives (group_id, name)
  values (p_group, p_name)
  returning id
$$;

create function pg_temp.add_group_plan_archive_entry(
  p_archive bigint, p_weekday int, p_start time, p_end time,
  p_location bigint, p_title text default null
)
returns bigint
language sql
as $$
  insert into public.group_plan_archive_entries
    (archive_id, weekday, start_time, end_time, location_id, title)
  values (p_archive, p_weekday, p_start, p_end, p_location, p_title)
  returning id
$$;

create function pg_temp.add_exception(
  p_student bigint, p_starts_at timestamptz, p_ends_at timestamptz, p_location bigint,
  p_title text default 'Exception'
)
returns bigint
language sql
as $$
  insert into public.student_exceptions (student_id, starts_at, ends_at, location_id, title)
  values (p_student, p_starts_at, p_ends_at, p_location, p_title)
  returning id
$$;

-- Schedules' settings (schedules_settings) for this test. Pass only what the test depends on; null keeps the current value.
-- The singleton row stays locked until the test's transaction ends.
create function pg_temp.set_settings(
  p_holiday_mode boolean default null,
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns void
language sql
as $$
  update public.schedules_settings set
    holiday_mode = coalesce(p_holiday_mode, holiday_mode)
  where facility_id = p_facility_id
$$;

-- A Student account: a User with the `student` role, linked to `p_student` in its Facility. Returns the user's id.
create function pg_temp.create_student_account(p_student bigint)
returns uuid
language plpgsql
as $$
declare
  v_facility_id bigint := (select facility_id from public.students where id = p_student);
  v_user        uuid := pg_temp.create_user('student', v_facility_id);
begin
  update public.profiles set student_id = p_student where id = v_user;
  return v_user;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Attendance fixtures.
-- ─────────────────────────────────────────────────────────────
-- A Roll call title at the end of the list. Returns its id.
create function pg_temp.create_roll_call_title(
  p_name text default 'Roll call',
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns bigint
language sql
as $$
  insert into public.roll_call_titles (facility_id, name, position)
  values (
    p_facility_id,
    pg_temp.unique_name(p_name),
    (select coalesce(max(position), 0) + 1 from public.roll_call_titles where facility_id = p_facility_id)
  )
  returning id
$$;

-- The id of a seeded Roll call mark: 'present', 'absent' or 'excused'.
create function pg_temp.mark(
  p_key text,
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns bigint
language sql
stable
as $$ select id from public.roll_call_marks where key = p_key and facility_id = p_facility_id $$;

-- Starts a Roll call under `p_title` for `p_students` as a hand-picked selection, as the current
-- user (act as staff first). Returns its id.
create function pg_temp.start_roll_call(p_title bigint, p_students bigint[])
returns bigint
language sql
as $$
  select public.start_roll_call(p_title, 'selection', null,
    (select coalesce(jsonb_agg(jsonb_build_object('student_id', s)), '[]') from unnest(p_students) s))
$$;

-- A Guest (ADR 0021) with Module access to `p_modules`. Returns the user's id.
create function pg_temp.create_guest(
  p_modules text[] default '{laundry}',
  p_facility_id bigint default pg_temp.default_facility_id()
)
returns uuid
language plpgsql
as $$
declare
  v_user uuid := pg_temp.create_user('guest', p_facility_id);
begin
  insert into public.module_access (user_id, facility_id, module_id)
  select v_user, p_facility_id, unnest(p_modules);
  return v_user;
end;
$$;
