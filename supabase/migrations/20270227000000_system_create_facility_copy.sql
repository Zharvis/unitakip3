-- ─────────────────────────────────────────────────────────────
-- Extend public.create_facility() with optional one-time starting settings copy (#308, spec #299):
--
-- Replaces create_facility(p_name) with create_facility(p_name, p_source_facility_id default null):
--   - When p_source_facility_id is null, seeds blank Core & Module defaults.
--   - When p_source_facility_id is non-null, verifies the source Facility exists (P0002 if missing)
--     and atomically copies starting catalogs/settings via:
--       schedules_copy_facility_settings() -> attendance_copy_facility_settings() -> duties_copy_facility_settings()
--   - Never copies Students, Groups, Clubs, Cycles, Profiles, Announcements, Notifications, or any
--     operational/dated Module records.
-- ─────────────────────────────────────────────────────────────

drop function if exists public.create_facility(text);

create function public.create_facility(
  p_name               text,
  p_source_facility_id bigint default null
)
returns table (
  id         bigint,
  public_id  text,
  name       text,
  join_code  text,
  is_active  boolean,
  created_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name         text := btrim(coalesce(p_name, ''));
  v_facility     public.facilities%rowtype;
  v_location_map jsonb;
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can create facilities.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_name = '' then
    raise exception 'Facility name is required.'
      using errcode = 'check_violation';
  end if;

  if p_source_facility_id is not null then
    perform 1
    from public.facilities f
    where f.id = p_source_facility_id
    for share;

    if not found then
      raise exception 'Source facility not found.'
        using errcode = 'no_data_found';
    end if;
  end if;

  insert into public.facilities (name)
  values (v_name)
  returning * into v_facility;

  if p_source_facility_id is null then
    perform public.schedules_seed_facility(v_facility.id);
    perform public.attendance_seed_facility(v_facility.id);
    perform public.duties_seed_facility(v_facility.id);
  else
    v_location_map := public.schedules_copy_facility_settings(p_source_facility_id, v_facility.id);
    perform public.attendance_copy_facility_settings(p_source_facility_id, v_facility.id, v_location_map);
    perform public.duties_copy_facility_settings(p_source_facility_id, v_facility.id);
  end if;

  return query
  select
    v_facility.id,
    v_facility.public_id,
    v_facility.name,
    v_facility.join_code,
    v_facility.is_active,
    v_facility.created_at;
end;
$$;

revoke execute on function public.create_facility(text, bigint) from public, anon;
grant execute on function public.create_facility(text, bigint) to authenticated;
