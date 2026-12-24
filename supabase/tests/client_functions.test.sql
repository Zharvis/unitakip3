-- The functions clients can execute are exactly the declared ones (the catalogue:
-- client_functions.sql here and in each Module's folder), and those not meant for Guests give a
-- Guest nothing.

-- ─────────────────────────────────────────────────────────────
-- The catalogue and the database agree.
-- ─────────────────────────────────────────────────────────────
create temp table executable_functions as
select p.oid, p.oid::regprocedure::text as signature, p.proretset, p.pronargs, p.pronargdefaults, p.proargtypes
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.prorettype <> 'trigger'::regtype
  and has_function_privilege('authenticated', p.oid, 'execute');

do $$
declare
  v_undeclared text;
  v_stale      text;
  v_twice      text;
begin
  select string_agg('  ' || f.signature, E'\n' order by f.signature) into v_undeclared
  from executable_functions f
  where not exists (
    select 1 from client_functions c where to_regprocedure('public.' || c.signature) = f.oid);
  if v_undeclared is not null then
    raise exception 'FAILED: signed-in Users can execute functions the catalogue doesn''t declare'
      using detail = v_undeclared,
        hint = 'If only other database code calls it: revoke execute on it from public, anon, authenticated in its '
          'migration. If clients, RLS policies or invoker functions need it: declare who may use it in '
          'supabase/tests/client_functions.sql (the Core''s) or supabase/tests/<module id>/client_functions.sql.';
  end if;

  select string_agg(
    '  ' || c.signature || case
      when to_regprocedure('public.' || c.signature) is null then ': no such function'
      else ': signed-in Users can''t execute it'
    end, E'\n' order by c.signature) into v_stale
  from client_functions c
  where not exists (
    select 1 from executable_functions f where f.oid = to_regprocedure('public.' || c.signature));
  if v_stale is not null then
    raise exception 'FAILED: the catalogue declares functions that signed-in Users can''t execute'
      using detail = v_stale,
        hint = 'Dropped or made internal: remove its line from client_functions.sql (the Core''s or its Module''s). '
          'New arguments: correct the line. Meant for clients: grant execute on it to authenticated.';
  end if;

  select string_agg('  ' || t.signature, E'\n' order by t.signature) into v_twice
  from (
    select to_regprocedure('public.' || c.signature)::text as signature
    from client_functions c group by 1 having count(*) > 1
  ) t;
  if v_twice is not null then
    raise exception 'FAILED: the catalogue declares functions twice'
      using detail = v_twice, hint = 'Keep one line in the client_functions.sql files.';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────
-- A Guest gets nothing from the functions not meant for them.
-- ─────────────────────────────────────────────────────────────
-- What a call does as the current user, undone again: 'refused' (42501), 'error <code>', 'nothing'
-- (no rows; or one value that is null, empty, false or 0) or 'something'.
create function pg_temp.call_outcome(p_call text, p_returns_set boolean)
returns text
language plpgsql
as $$
declare
  v_outcome text;
begin
  begin
    execute case when p_returns_set
      then format('select case when exists (select 1 from %s) then ''something'' else ''nothing'' end', p_call)
      else format('select case when format(''%%s'', %s) in ('''', ''f'', ''0'', ''{}'', ''[]'') then ''nothing'' else ''something'' end', p_call)
    end into v_outcome;
    raise exception using errcode = 'UNDO1';
  exception
    when sqlstate 'UNDO1' then return v_outcome;
    when insufficient_privilege then return 'refused';
    when others then return 'error ' || sqlstate;
  end;
end;
$$;

-- One User of each kind a class lets in. The Student accounts belong to seeded Students, who have
-- plans, Duties and marks.
create temp table class_members (who text, member uuid);
do $$
declare
  v_student  uuid;
  v_taker    uuid;
  v_students bigint[];
begin
  select array_agg(id) into v_students from (
    select id from public.students where facility_id = pg_temp.default_facility_id() and is_active order by id limit 2) s;
  update public.profiles set student_id = null, role = 'pending', roll_call_taker = false where student_id = any(v_students);
  v_student := pg_temp.create_student_account(v_students[1]);
  v_taker := pg_temp.create_student_account(v_students[2]);
  update public.profiles set roll_call_taker = true where id = v_taker;
  insert into class_members values
    ('pending', pg_temp.create_user('pending', null)),
    ('pending', pg_temp.create_user('pending')),
    ('staff_or_student', pg_temp.create_user('staff')), ('staff_or_student', v_student),
    ('roll_call_taker', pg_temp.create_user('staff')), ('roll_call_taker', v_taker),
    ('student', v_student),
    ('staff', pg_temp.create_user('staff')),
    ('facility_admin', pg_temp.create_user('facility_admin')),
    ('system_admin', pg_temp.create_user('system_admin', null));
end $$;

do $$
declare
  v_guest    constant uuid := pg_temp.create_guest();
  v_fn       record;
  v_member   uuid;
  v_as_guest text;
  v_as_class text[];
  v_let_in   text[] := '{}';
  v_shut_out text[] := '{}';
  v_unproven text[] := '{}';
begin
  for v_fn in
    select c.who, c.guest_test, f.signature, f.proretset,
      format('public.%s(%s)', split_part(f.signature, '(', 1), coalesce(c.args, (
        select string_agg('null::' || format_type(t.type, null), ', ' order by t.n)
        from unnest(f.proargtypes) with ordinality t(type, n)
        where t.n <= f.pronargs - f.pronargdefaults
      ))) as call
    from client_functions c
    join executable_functions f on f.oid = to_regprocedure('public.' || c.signature)
    where c.who not in ('helper', 'any_user')
    order by f.signature
  loop
    perform pg_temp.act_as(v_guest);
    v_as_guest := pg_temp.call_outcome(v_fn.call, v_fn.proretset);
    perform pg_temp.act_as_owner();

    v_as_class := '{}';
    for v_member in select member from class_members where who = v_fn.who loop
      perform pg_temp.act_as(v_member);
      v_as_class := v_as_class || pg_temp.call_outcome(v_fn.call, v_fn.proretset);
      perform pg_temp.act_as_owner();
    end loop;

    if v_as_guest = 'something' then
      v_let_in := v_let_in || format('  %s: %s', v_fn.signature, v_fn.call);
    elsif 'refused' = any (v_as_class) then
      v_shut_out := v_shut_out || format('  %s: %s', v_fn.signature, v_fn.who);
    elsif v_fn.guest_test is null
      and v_as_guest <> 'refused'
      and not (v_as_guest = 'nothing' and 'something' = any (v_as_class))
    then
      v_unproven := v_unproven || format('  %s: a Guest gets %s, %s gets %s',
        v_fn.call, v_as_guest, v_fn.who, array_to_string(v_as_class, ' / '));
    end if;
  end loop;

  if v_let_in <> '{}' then
    raise exception 'FAILED: a Guest gets something from functions not meant for them'
      using detail = array_to_string(v_let_in, E'\n'),
        hint = 'Check the caller in the function (current_facility_id() alone lets Guests in). Only if Guests may '
          'use it (ADR 0021): declare it any_user.';
  end if;
  if v_shut_out <> '{}' then
    raise exception 'FAILED: functions refuse Users the catalogue says may use them'
      using detail = array_to_string(v_shut_out, E'\n'),
        hint = 'Correct who may use it in client_functions.sql, or the check in the function.';
  end if;
  if v_unproven <> '{}' then
    raise exception 'FAILED: calling these functions as a Guest proves nothing'
      using detail = array_to_string(v_unproven, E'\n'),
        hint = 'The seeded data must be there (pnpm db:reset). For a new function, give arguments in args with which '
          'its class gets something, or write a test that calls it as a Guest with real ids and name that file in '
          'guest_test: see supabase/tests/client_functions.sql.';
  end if;
end $$;
