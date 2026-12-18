-- Roll call titles suggest themselves from the time of day (#321).
--
-- Titles map to fixed times of day (morning, study hall, evening, night), so New roll call can
-- preselect one instead of leaving staff to pick it after marking everyone.
--
-- 1. roll_call_titles.usual_time: an optional facility-local time of day an admin gives a title.
--    The app picks the title whose usual time is nearest to now (within 90 minutes, across
--    midnight) when it starts a Roll call (modules/attendance/title-suggestion.ts).
-- 2. roll_calls.title_suggested: the title was the app's suggestion and no person has chosen one
--    since. Only start_roll_call() sets it; any change of title clears it (a trigger), so a client
--    can't set it. A suggested title doesn't make a Roll call touched: starting a new one still
--    deletes the starter's own untouched ones (open, untitled or titled only by suggestion, and with
--    no note and no mark anyone gave).
-- 3. start_roll_call() takes p_title_suggested (default false); the old four-argument form is
--    replaced.
-- 4. roll_call_titles_used_today(): the titles used by a Roll call started today (facility-local),
--    so the title dropdown can mark them. Leaves out the given Roll call (the one being taken) and
--    untouched ones. Security definer so a Roll call taker, who reads only some Roll calls, sees
--    every title used today; it returns title ids only.
-- 5. attendance_copy_facility_settings() copies a title's usual time.

-- 1. Usual time.
alter table public.roll_call_titles add column usual_time time;

comment on column public.roll_call_titles.usual_time is
  'Optional facility-local (Europe/Berlin) time of day the title is usually taken at; New roll call preselects the nearest title within 90 minutes.';

-- 2. Suggested title.
alter table public.roll_calls add column title_suggested boolean not null default false;

comment on column public.roll_calls.title_suggested is
  'True while the title is the one start_roll_call() suggested and nobody has chosen a title since.';

create function public.roll_call_title_suggested()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    -- Only start_roll_call() (security definer, below) may insert a suggestion.
    new.title_suggested := coalesce(current_setting('attendance.suggesting_title', true), '') = 'on'
                           and new.title_id is not null;
  elsif new.title_id is distinct from old.title_id then
    new.title_suggested := false;
  else
    new.title_suggested := old.title_suggested;
  end if;
  return new;
end;
$$;

revoke execute on function public.roll_call_title_suggested() from public, anon, authenticated;

create trigger roll_call_title_suggested
  before insert or update on public.roll_calls
  for each row execute function public.roll_call_title_suggested();

-- 3. Starting a Roll call, optionally under a suggested title.
drop function public.start_roll_call(bigint, text, text, jsonb);

create function public.start_roll_call(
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

  delete from public.roll_calls rc
  where rc.facility_id = v_facility_id
    and rc.started_by = auth.uid()
    and rc.status = 'open'
    and (rc.title_id is null or rc.title_suggested)
    and not exists (
      select 1 from public.roll_call_students s
      where s.roll_call_id = rc.id
        and (s.note is not null or (s.mark_id is not null and not s.mark_prefilled))
    );

  perform set_config('attendance.suggesting_title', case when coalesce(p_title_suggested, false) then 'on' else '' end, true);
  insert into public.roll_calls (facility_id, title_id, scope_kind, scope_label)
  values (v_facility_id, p_title_id, p_scope_kind, nullif(btrim(p_scope_label), ''))
  returning id into v_id;
  perform set_config('attendance.suggesting_title', '', true);

  insert into public.roll_call_students
    (facility_id, roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
  select v_facility_id, v_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

revoke execute on function public.start_roll_call(bigint, text, text, jsonb, boolean) from public, anon;
grant execute on function public.start_roll_call(bigint, text, text, jsonb, boolean) to authenticated;

-- 4. Titles used today.
create function public.roll_call_titles_used_today(p_except bigint default null)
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
    and (rc.started_at at time zone 'Europe/Berlin')::date = (now() at time zone 'Europe/Berlin')::date
    and not (
      rc.status = 'open'
      and rc.title_suggested
      and not exists (
        select 1 from public.roll_call_students s
        where s.roll_call_id = rc.id
          and (s.note is not null or (s.mark_id is not null and not s.mark_prefilled))
      )
    );
$$;

revoke execute on function public.roll_call_titles_used_today(bigint) from public, anon;
grant execute on function public.roll_call_titles_used_today(bigint) to authenticated;

-- 5. Copying a Facility's settings copies each title's usual time too.
create or replace function public.attendance_copy_facility_settings(
  p_source_facility_id bigint,
  p_target_facility_id bigint,
  p_location_map       jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mark        record;
  v_new_mark_id bigint;
  v_mark_map    jsonb := '{}'::jsonb;
  v_loc_map     jsonb := coalesce(p_location_map, '{}'::jsonb);
begin
  if p_source_facility_id is null or p_target_facility_id is null then
    raise exception 'Source and target facility ids are required.'
      using errcode = 'invalid_parameter_value';
  end if;

  insert into public.attendance_settings (facility_id, yellow_from, green_from)
  select p_target_facility_id, s.yellow_from, s.green_from
  from public.attendance_settings s
  where s.facility_id = p_source_facility_id
  on conflict (facility_id) do nothing;

  insert into public.roll_call_titles (facility_id, name, position, usual_time, retired_at)
  select p_target_facility_id, t.name, t.position, t.usual_time, null
  from public.roll_call_titles t
  where t.facility_id = p_source_facility_id
    and t.retired_at is null
  order by t.position, t.name, t.id;

  perform set_config('attendance.seeding_facility', 'on', true);
  begin
    for v_mark in
      select m.id, m.key, m.name, m.code, m.color, m.weight, m.position
      from public.roll_call_marks m
      where m.facility_id = p_source_facility_id
        and m.retired_at is null
      order by
        case m.key when 'present' then 0 when 'absent' then 1 else 2 end,
        m.position,
        m.name,
        m.id
    loop
      insert into public.roll_call_marks (facility_id, key, name, code, color, weight, position)
      values (
        p_target_facility_id,
        v_mark.key,
        v_mark.name,
        v_mark.code,
        v_mark.color,
        v_mark.weight,
        v_mark.position
      )
      returning id into v_new_mark_id;

      v_mark_map := v_mark_map || jsonb_build_object(v_mark.id::text, v_new_mark_id);
    end loop;
  exception when others then
    perform set_config('attendance.seeding_facility', '', true);
    raise;
  end;
  perform set_config('attendance.seeding_facility', '', true);

  perform public.attendance_seed_facility(p_target_facility_id);

  insert into public.roll_call_mark_locations (facility_id, mark_id, location_id)
  select
    p_target_facility_id,
    (v_mark_map ->> l.mark_id::text)::bigint,
    (v_loc_map ->> l.location_id::text)::bigint
  from public.roll_call_mark_locations l
  where l.facility_id = p_source_facility_id
    and (v_mark_map ->> l.mark_id::text) is not null
    and (v_loc_map ->> l.location_id::text) is not null
  order by l.id;
end;
$$;
