-- ─────────────────────────────────────────────────────────────
-- The seeded Roll call marks are called Var, Yok and İzinli (#345).
--
-- 1. attendance_seed_facility() seeds present, absent and excused as Var, Yok and İzinli, so every
--    new Facility gets them under those names (codes, colours and weights are unchanged).
-- 2. attendance_rename_seeded_marks() renames the seeded marks that still have their original
--    names, Present → Var, Absent → Yok, Excused → İzinli, in every Facility. A seeded mark an
--    admin renamed keeps its name, an added mark (no key) is never touched, and a mark is skipped
--    when its Facility already has another mark with the new name (names are unique per
--    Facility). Running it again changes nothing. Internal: no client may call it.
-- 3. It runs once here, without rewriting the marks' authorship.
-- ─────────────────────────────────────────────────────────────

-- 1. New Facilities.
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
    insert into public.roll_call_marks (facility_id, key, name, code, color, weight, position)
    select p_facility_id, v.key, v.name, v.code, v.color, v.weight, v.position
    from (values
      ('present'::text, 'Var'::text,    'p'::text, '#16a34a'::text, 100::smallint, 1),
      ('absent'::text,  'Yok'::text,    'a'::text, '#dc2626'::text, 0::smallint,   2),
      ('excused'::text, 'İzinli'::text, 'e'::text, '#d97706'::text, null::smallint, 3)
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

-- 2. Existing Facilities.
create function public.attendance_rename_seeded_marks()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.roll_call_marks m
  set name = v.new_name
  from (values
    ('present'::text, 'Present'::text, 'Var'::text),
    ('absent'::text,  'Absent'::text,  'Yok'::text),
    ('excused'::text, 'Excused'::text, 'İzinli'::text)
  ) as v(key, old_name, new_name)
  where m.key = v.key
    and m.name = v.old_name
    and not exists (
      select 1 from public.roll_call_marks other
      where other.facility_id = m.facility_id and other.name = v.new_name
    );
$$;

revoke execute on function public.attendance_rename_seeded_marks() from public, anon, authenticated;

comment on function public.attendance_rename_seeded_marks() is
  'Attendance: renames seeded marks still called Present/Absent/Excused to Var/Yok/İzinli, skipping a name already taken in the Facility. Idempotent; internal.';

-- 3. Run it once.
alter table public.roll_call_marks disable trigger set_authorship;
select public.attendance_rename_seeded_marks();
alter table public.roll_call_marks enable trigger set_authorship;
