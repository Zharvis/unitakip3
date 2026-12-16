-- Contract legacy `admin` compatibility layer (#309, ADR 0017):
--
-- 1. Convert any remaining `admin` rows in public.profiles to `facility_admin`.
-- 2. Drop temporary `public.is_admin()` alias and legacy `public.delete_pending_user(uuid)`.
-- 3. Remove `'admin'` from `public.app_role` enum and tighten Core constraints, RLS, and functions.
-- 4. Revoke EXECUTE on remaining legacy trigger functions (`set_authorship`, `touch_updated_at`)
--    from `public, anon, authenticated`.

-- ── 1. Backfill any remaining legacy 'admin' profiles ──────────
update public.profiles
set role = 'facility_admin'
where role = 'admin';

-- ── 2. Drop temporary/legacy compatibility RPCs ──────────────
drop function if exists public.is_admin();
drop function if exists public.delete_pending_user(uuid);

-- ── 3. Recreate public.app_role without 'admin' and tighten dependents ──
drop policy "admin update" on public.profiles;

alter table public.profiles
  drop constraint profiles_facility_required_for_role,
  drop constraint profiles_student_link_role,
  drop constraint profiles_system_admin_invariants;

drop trigger cleanup_push_subscriptions_on_profile_change on public.profiles;
drop trigger keep_one_admin on public.profiles;
drop trigger keep_one_system_admin on public.profiles;
drop trigger keep_student_link on public.profiles;
drop trigger withdraw_submission_on_unlink on public.profiles;

drop function public.system_list_facility_users(bigint);
drop function public.system_list_admins_and_unassigned();

alter table public.profiles alter column role drop default;
alter table public.profiles alter column role type text using role::text;

drop type public.app_role;
create type public.app_role as enum ('pending', 'student', 'staff', 'facility_admin', 'system_admin');

alter table public.profiles alter column role type public.app_role using role::public.app_role;
alter table public.profiles alter column role set default 'pending'::public.app_role;

alter table public.profiles
  add constraint profiles_system_admin_invariants check (
    role <> 'system_admin'
    or (facility_id is null and student_id is null and roll_call_taker = false)
  ),
  add constraint profiles_facility_required_for_role check (
    role not in ('student', 'staff', 'facility_admin')
    or facility_id is not null
  ),
  add constraint profiles_student_link_role check (
    student_id is null or role = 'student'
  );

create trigger cleanup_push_subscriptions_on_profile_change
  after update of role, student_id on public.profiles
  for each row
  when (old.role is distinct from new.role or old.student_id is distinct from new.student_id)
  execute function public.cleanup_push_subscriptions_on_profile_change();

create trigger keep_one_admin
  before update of role, facility_id or delete on public.profiles
  for each row execute function public.keep_one_admin();

create trigger keep_one_system_admin
  before update of role, facility_id or delete on public.profiles
  for each row execute function public.keep_one_system_admin();

create trigger keep_student_link
  before insert or update of role, student_id, roll_call_taker, facility_id on public.profiles
  for each row execute function public.keep_student_link();

create trigger withdraw_submission_on_unlink
  after update of role, student_id on public.profiles
  for each row when (old.student_id is not null and old.student_id is distinct from new.student_id)
  execute function public.withdraw_submission_on_unlink();

create policy "admin update" on public.profiles
  for update to authenticated
  using (
    (select public.is_facility_admin())
    and facility_id = (select public.current_facility_id())
  )
  with check (
    (select public.is_facility_admin())
    and facility_id = (select public.current_facility_id())
    and role <> 'system_admin'
  );

-- ── 4. Update Core SQL functions to drop legacy 'admin' branches ──
create or replace function public.is_facility_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.facilities f on f.id = p.facility_id
    where p.id = (select auth.uid())
      and p.role = 'facility_admin'
      and f.is_active
  );
$$;

revoke execute on function public.is_facility_admin() from public, anon;
grant execute on function public.is_facility_admin() to authenticated;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.facilities f on f.id = p.facility_id
    where p.id = (select auth.uid())
      and p.role in ('staff', 'facility_admin')
      and f.is_active
  );
$$;

revoke execute on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;

create or replace function public.keep_one_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  -- Allow postgres/service_role/auth-admin cleanup and system_admin recovery (#307).
  if v_uid is null or public.is_system_admin() then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  if old.role = 'facility_admin'
     and old.facility_id is not null
     and (
       tg_op = 'DELETE'
       or new.role <> 'facility_admin'
       or new.facility_id is distinct from old.facility_id
     )
     and not exists (
       select 1
       from public.profiles
       where facility_id = old.facility_id
         and role = 'facility_admin'
         and id <> old.id
     ) then
    raise exception 'The last facility admin can''t lose the facility admin role.'
      using errcode = 'raise_exception';
  end if;

  if old.role = 'facility_admin'
     and tg_op = 'UPDATE'
     and old.id = v_uid
     and (
       new.role <> 'facility_admin'
       or new.facility_id is distinct from old.facility_id
     ) then
    raise exception 'You cannot remove your own facility admin role.'
      using errcode = 'insufficient_privilege';
  end if;

  return case tg_op when 'DELETE' then old else new end;
end;
$$;

revoke execute on function public.keep_one_admin() from public, anon, authenticated;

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
  elsif p_audience = 'everyone' then
    if p_user_id is not null or p_entity_id is not null then
      raise exception 'Audience "everyone" takes neither p_user_id nor p_entity_id.'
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

create function public.system_list_facility_users(p_facility_id bigint)
returns table (
  id        uuid,
  full_name text,
  email     text,
  role      public.app_role
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can list facility users.'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    p.id,
    p.full_name,
    coalesce(nullif(u.email, ''), p.email, ''),
    p.role
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.facility_id = p_facility_id
    and p.role <> 'system_admin'
  order by
    case
      when p.role = 'facility_admin' then 0
      when p.role = 'staff' then 1
      when p.role = 'student' then 2
      else 3
    end,
    lower(p.full_name),
    p.id;
end;
$$;

revoke execute on function public.system_list_facility_users(bigint) from public, anon;
grant execute on function public.system_list_facility_users(bigint) to authenticated;

create or replace function public.system_set_facility_user_role(
  p_facility_id bigint,
  p_user_id     uuid,
  p_action      text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role        public.app_role;
  v_facility_id bigint;
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can update facility user roles.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_action is null or p_action not in ('promote_admin', 'demote_to_staff', 'demote_to_pending', 'remove_pending') then
    raise exception 'Invalid facility user action.'
      using errcode = 'invalid_parameter_value';
  end if;

  select p.role, p.facility_id
    into v_role, v_facility_id
    from public.profiles p
   where p.id = p_user_id
     for update;

  if not found or v_facility_id is distinct from p_facility_id or v_role = 'system_admin' then
    raise exception 'No user found in this facility.'
      using errcode = 'no_data_found';
  end if;

  if p_action = 'promote_admin' then
    if v_role not in ('pending', 'staff') then
      raise exception 'Only pending or staff users can be promoted to facility admin.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;

    update public.profiles
    set role = 'facility_admin'
    where id = p_user_id;
  elsif p_action = 'demote_to_staff' then
    if v_role <> 'facility_admin' then
      raise exception 'Only facility admins can be demoted.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;

    update public.profiles
    set role = 'staff'
    where id = p_user_id;
  elsif p_action = 'demote_to_pending' then
    if v_role <> 'facility_admin' then
      raise exception 'Only facility admins can be demoted.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;

    update public.profiles
    set role = 'pending'
    where id = p_user_id;
  elsif p_action = 'remove_pending' then
    if v_role <> 'pending' then
      raise exception 'Only pending users can be removed from a facility.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;

    update public.profiles
    set facility_id = null
    where id = p_user_id;
  end if;
end;
$$;

revoke execute on function public.system_set_facility_user_role(bigint, uuid, text) from public, anon;
grant execute on function public.system_set_facility_user_role(bigint, uuid, text) to authenticated;

create function public.system_list_admins_and_unassigned()
returns table (
  id        uuid,
  full_name text,
  email     text,
  role      public.app_role
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can list system admins and unassigned users.'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    p.id,
    p.full_name,
    coalesce(nullif(u.email, ''), p.email, ''),
    p.role
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.role = 'system_admin'
     or (p.role = 'pending' and p.facility_id is null)
  order by
    case when p.role = 'system_admin' then 0 else 1 end,
    lower(p.full_name),
    p.id;
end;
$$;

revoke execute on function public.system_list_admins_and_unassigned() from public, anon;
grant execute on function public.system_list_admins_and_unassigned() to authenticated;

-- ── 5. Trigger function execute privilege hygiene ────────────
revoke execute on function public.set_authorship() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
