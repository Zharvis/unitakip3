-- The `facility_admins` Notification audience (#341) names a Facility's admins, so it needs the
-- Facility: without `p_facility_id` it raises instead of falling back to another Facility (the
-- first one, or the excluded User's). Sending and scheduling both resolve the Facility here.
-- Otherwise unchanged from 20270217000000_core_tenant_isolation.sql.

create or replace function public.resolve_notification_facility_id(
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
  elsif p_audience = 'facility_admins' then
    raise exception 'Audience "facility_admins" requires p_facility_id.'
      using errcode = 'invalid_parameter_value';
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
