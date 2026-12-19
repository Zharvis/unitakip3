-- Core "User waiting for approval" Notification (#341, ADR 0005):
--
-- 1. A `facility_admins` Notification audience: the Facility's admins, who approve Users.
-- 2. `public.resolve_notification_audience` resolves it (otherwise unchanged).
-- 3. A trigger on public.profiles settles the waiting Notification (`core`,
--    `user-waiting:<user id>`) once the pending User is approved, leaves the Facility or is removed.

-- ── 1. Audience ─────────────────────────────────────────────
alter type public.notification_audience add value if not exists 'facility_admins';

-- ── 2. Resolver ─────────────────────────────────────────────
create or replace function public.resolve_notification_audience(
  p_audience        public.notification_audience,
  p_user_id         uuid default null,
  p_entity_id       bigint default null,
  p_exclude_user_id uuid default null,
  p_facility_id     bigint default null
)
returns table (user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
begin
  if p_audience = 'user' then
    if p_user_id is null or p_entity_id is not null then
      raise exception 'Audience "user" requires p_user_id and no p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'all_staff' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_staff" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'all_students' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_students" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience in ('everyone', 'facility_admins') then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "%" takes neither p_user_id nor p_entity_id.', p_audience
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'student' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "student" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif p_audience = 'group' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "group" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
  end if;

  v_facility_id := public.resolve_notification_facility_id(
    p_audience, p_user_id, p_entity_id, p_exclude_user_id, p_facility_id
  );
  if v_facility_id is null then
    return;
  end if;

  if p_audience = 'user' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      left join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.id = p_user_id
        and p.facility_id = v_facility_id
        and f.is_active
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'facility_admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'all_staff' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role in ('staff', 'facility_admin')
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'all_students' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'everyone' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      left join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'facility_admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'facility_admins' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'facility_admin'
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'student' then
    return query
      select p.id
      from public.profiles p
      join public.facilities f on f.id = p.facility_id
      join public.students s on s.id = p.student_id and s.facility_id = p.facility_id
      where p.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and p.student_id = p_entity_id
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'group' then
    return query
      select distinct p.id
      from public.group_members gm
      join public.groups g on g.id = gm.group_id and g.facility_id = gm.facility_id
      join public.students s on s.id = gm.student_id and s.facility_id = gm.facility_id
      join public.profiles p on p.student_id = s.id and p.facility_id = gm.facility_id
      join public.facilities f on f.id = gm.facility_id
      where gm.group_id = p_entity_id
        and gm.facility_id = v_facility_id
        and f.is_active
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;
  end if;
end;
$$;

revoke execute on function public.resolve_notification_audience(
  public.notification_audience, uuid, bigint, uuid, bigint
) from public, anon, authenticated;

-- ── 3. Settle the waiting Notification ──────────────────────
create function public.settle_user_waiting_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'pending' and old.facility_id is not null and (
    tg_op = 'DELETE'
    or new.role is distinct from old.role
    or new.facility_id is distinct from old.facility_id
  ) then
    perform public.settle_notifications('core', 'user-waiting:' || old.id, old.facility_id);
  end if;
  return null;
end;
$$;

revoke execute on function public.settle_user_waiting_notification() from public, anon, authenticated;

create trigger settle_user_waiting_on_change
  after update of role, facility_id on public.profiles
  for each row
  execute function public.settle_user_waiting_notification();

create trigger settle_user_waiting_on_delete
  after delete on public.profiles
  for each row
  execute function public.settle_user_waiting_notification();
