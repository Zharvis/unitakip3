-- Core Announcement Notifications (#124, ADR 0005, ADR 0006):
-- 1. Extend notification_audience with 'all_students' and 'everyone' and update
--    resolve_notification_audience + scheduled_notifications' audience check constraint.
-- 2. Automatically settle unread Announcement Notifications on Announcement deletion (both
--    manual deletion and Group/Club ON DELETE CASCADE).

alter type public.notification_audience add value if not exists 'all_students';
alter type public.notification_audience add value if not exists 'everyone';

create or replace function public.resolve_notification_audience(
  p_audience        public.notification_audience,
  p_user_id         uuid default null,
  p_entity_id       bigint default null,
  p_exclude_user_id uuid default null
)
returns table (user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_audience = 'user' then
    if p_user_id is null or p_entity_id is not null then
      raise exception 'Audience "user" requires p_user_id and no p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      left join public.students s on s.id = p.student_id
      where p.id = p_user_id
        and p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'all_staff' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_staff" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      where p.role in ('staff', 'admin')
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'all_students' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "all_students" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      join public.students s on s.id = p.student_id
      where p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'everyone' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "everyone" takes neither p_user_id nor p_entity_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      left join public.students s on s.id = p.student_id
      where p.id is distinct from p_exclude_user_id
        and (
          p.role in ('staff', 'admin')
          or (p.role = 'student' and p.student_id is not null and s.is_active)
        );

  elsif p_audience = 'student' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "student" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select p.id
      from public.profiles p
      join public.students s on s.id = p.student_id
      where p.role = 'student'
        and p.student_id = p_entity_id
        and s.is_active
        and p.id is distinct from p_exclude_user_id;

  elsif p_audience = 'group' then
    if p_entity_id is null or p_user_id is not null then
      raise exception 'Audience "group" requires p_entity_id and no p_user_id.'
        using errcode = 'invalid_parameter_value';
    end if;
    return query
      select distinct p.id
      from public.group_members gm
      join public.students s on s.id = gm.student_id
      join public.profiles p on p.student_id = s.id
      where gm.group_id = p_entity_id
        and p.role = 'student'
        and s.is_active
        and p.id is distinct from p_exclude_user_id;
  end if;
end;
$$;

-- Cast audience_type to text so the constraint can reference the newly added enum values inside
-- the same migration transaction (avoiding PostgreSQL SQLSTATE 55P04).
alter table public.scheduled_notifications
  drop constraint scheduled_notifications_audience_columns_check,
  add constraint scheduled_notifications_audience_columns_check check (
    (audience_type::text = 'user' and audience_user_id is not null and audience_entity_id is null)
    or (audience_type::text in ('all_staff', 'all_students', 'everyone') and audience_user_id is null and audience_entity_id is null)
    or (audience_type::text in ('student', 'group') and audience_user_id is null and audience_entity_id is not null)
  );

-- Automatically settle all still-unread Notifications for an Announcement whenever it is deleted
-- (either manually by Staff or via ON DELETE CASCADE when its Group/Club is deleted).
create function public.settle_announcement_notifications_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.settle_notifications('core', 'announcement:' || old.id);
  return null;
end;
$$;

revoke execute on function public.settle_announcement_notifications_on_delete()
  from public, anon, authenticated;

create trigger settle_announcement_notifications_on_delete
  after delete on public.announcements
  for each row execute function public.settle_announcement_notifications_on_delete();
