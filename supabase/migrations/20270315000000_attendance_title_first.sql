-- Roll calls start with their title (#355; docs/modules/attendance.md, "Roll call" and "Roll call
-- title").
--
-- New roll call and Copy now open a title picker first, and nothing is created until a title is
-- confirmed, so abandoned presses leave nothing behind. That retires the untouched cleanup of
-- 20270306000000_attendance_drop_untouched_roll_calls.sql and the suggested-versus-chosen title of
-- 20270307000000_attendance_title_usual_time.sql:
--
-- 1. start_roll_call() no longer deletes the starter's untouched Roll calls. Its p_title_suggested
--    argument is ignored; it stays only while the previous release still passes it (drop it one
--    release later, docs/module-conventions.md, "Migrations").
-- 2. roll_calls.title_suggested and its trigger go: nothing reads them any more.
-- 3. roll_call_titles_used_today() counts every Roll call dated today, marked or not.
-- 4. copy_roll_call() takes the copy's title (p_title_id). It defaults to null (an untitled copy)
--    only for the previous release; the app's data layer (modules/attendance/roll-calls.ts) always
--    passes one, as it does to start_roll_call().

-- 1. Starting no longer deletes anything.
create or replace function public.start_roll_call(
  p_title_id        bigint,
  p_scope_kind      text,
  p_scope_label     text,
  p_students        jsonb,
  p_title_suggested boolean default false
)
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

comment on function public.start_roll_call(bigint, text, text, jsonb, boolean) is
  'Starts an open Roll call under an active title for the given students. p_title_suggested is ignored.';

-- 2. No suggested title any more.
drop trigger roll_call_title_suggested on public.roll_calls;
drop function public.roll_call_title_suggested();
alter table public.roll_calls drop column title_suggested;

-- 3. Every Roll call dated today counts.
create or replace function public.roll_call_titles_used_today(p_except bigint default null)
returns setof bigint
language sql
stable
security definer
set search_path = ''
as $$
  select distinct rc.title_id
  from public.roll_calls rc
  where public.can_take_roll_calls()
    and rc.facility_id = public.current_facility_id()
    and rc.title_id is not null
    and rc.id is distinct from p_except
    and (rc.started_at at time zone 'Europe/Berlin')::date = (now() at time zone 'Europe/Berlin')::date;
$$;

-- 4. A copy under its own title.
drop function public.copy_roll_call(bigint, jsonb);

create function public.copy_roll_call(p_roll_call_id bigint, p_students jsonb, p_title_id bigint default null)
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
  if p_title_id is not null
     and not exists (
       select 1 from public.roll_call_titles
       where id = p_title_id and facility_id = v_facility_id and retired_at is null
     ) then
    raise exception 'No active Roll call title with this id.' using errcode = 'invalid_parameter_value';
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
  values (v_facility_id, p_title_id, v_source.scope_kind, v_source.scope_label)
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

comment on function public.copy_roll_call(bigint, jsonb, bigint) is
  'Opens a copy of a Roll call the caller may read under an active title: same scope and students, each with their (active) mark.';

revoke execute on function public.copy_roll_call(bigint, jsonb, bigint) from public, anon;
grant execute on function public.copy_roll_call(bigint, jsonb, bigint) to authenticated;
