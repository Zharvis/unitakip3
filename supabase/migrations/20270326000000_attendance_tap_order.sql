-- ─────────────────────────────────────────────────────────────
-- The tap order (docs/modules/attendance.md, "Tap order"): which Roll call marks tapping a
-- student's name goes through.
--
-- 1. roll_call_marks.on_tap: present and absent are always on it (a constraint); every other mark
--    starts off it. Everyone who reads the marks reads it, Roll call takers included.
-- 2. update_roll_call_mark() sets it with the rest of a mark's edit: null (the default, and what
--    the previous release sends) keeps it.
-- 3. attendance_seed_facility() seeds present and absent on it.
-- 4. attendance_copy_facility_settings() copies it with the marks.
-- ─────────────────────────────────────────────────────────────

-- 1. The backfill doesn't rewrite the marks' authorship.
alter table public.roll_call_marks add column on_tap boolean not null default false;

alter table public.roll_call_marks disable trigger set_authorship;
update public.roll_call_marks set on_tap = true where key in ('present', 'absent');
alter table public.roll_call_marks enable trigger set_authorship;

alter table public.roll_call_marks
  add constraint roll_call_marks_fixed_tap check (on_tap or key is null or key not in ('present', 'absent'));

grant select (on_tap) on public.roll_call_marks to authenticated;

-- 2. Dropped, not replaced: a second signature would make the previous release's calls ambiguous.
drop function public.update_roll_call_mark(bigint, text, text, text, boolean, smallint, boolean, bigint[]);

create function public.update_roll_call_mark(
  p_id bigint,
  p_name text,
  p_color text,
  p_code text,
  p_set_weight boolean default false,
  p_weight smallint default null,
  p_set_locations boolean default false,
  p_location_ids bigint[] default null,
  p_on_tap boolean default null
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Two statements, not a `case` on the weight: no client may read the weight column (20270113000000).
  if p_set_weight then
    update public.roll_call_marks
    set name = p_name, color = p_color, code = p_code, on_tap = coalesce(p_on_tap, on_tap), weight = p_weight
    where id = p_id;
  else
    update public.roll_call_marks
    set name = p_name, color = p_color, code = p_code, on_tap = coalesce(p_on_tap, on_tap)
    where id = p_id;
  end if;
  -- No row: no such mark, or one the caller can't change (RLS: admins only).
  if not found then
    raise exception 'No Roll call mark with this id.' using errcode = 'invalid_parameter_value';
  end if;

  if p_set_locations then
    perform public.set_roll_call_mark_locations(p_id, p_location_ids);
  end if;
end;
$$;

revoke execute on function public.update_roll_call_mark(bigint, text, text, text, boolean, smallint, boolean, bigint[], boolean) from public, anon;
grant execute on function public.update_roll_call_mark(bigint, text, text, text, boolean, smallint, boolean, bigint[], boolean) to authenticated;

-- 3.
create or replace function public.attendance_seed_facility(p_facility_id bigint)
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
    insert into public.roll_call_marks (facility_id, key, name, code, color, weight, position, on_tap)
    select p_facility_id, v.key, v.name, v.code, v.color, v.weight, v.position, v.on_tap
    from (values
      ('present'::text, 'Var'::text,    'p'::text, '#16a34a'::text, 100::smallint, 1, true),
      ('absent'::text,  'Yok'::text,    'a'::text, '#dc2626'::text, 0::smallint,   2, true),
      ('excused'::text, 'İzinli'::text, 'e'::text, '#d97706'::text, null::smallint, 3, false)
    ) as v(key, name, code, color, weight, position, on_tap)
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

-- 4.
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
      select m.id, m.key, m.name, m.code, m.color, m.weight, m.position, m.on_tap
      from public.roll_call_marks m
      where m.facility_id = p_source_facility_id
        and m.retired_at is null
      order by
        case m.key when 'present' then 0 when 'absent' then 1 else 2 end,
        m.position,
        m.name,
        m.id
    loop
      insert into public.roll_call_marks (facility_id, key, name, code, color, weight, position, on_tap)
      values (
        p_target_facility_id,
        v_mark.key,
        v_mark.name,
        v_mark.code,
        v_mark.color,
        v_mark.weight,
        v_mark.position,
        v_mark.on_tap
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
