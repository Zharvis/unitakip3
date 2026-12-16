-- ─────────────────────────────────────────────────────────────
-- System console (/system) RPCs and global system_admin invariants (#307, ADR 0017):
--
-- 1. public.keep_one_system_admin(): trigger guard on public.profiles preventing direct
--    last-system_admin demotion/deletion and self-demotion for authenticated callers while
--    preserving auth.uid() is null service-role/owner cleanup.
-- 2. Facility lifecycle RPCs (strictly guarded by public.is_system_admin()):
--    create_facility(p_name), system_list_facilities(), system_get_facility(p_public_id),
--    system_rename_facility(p_id, p_name), system_set_facility_active(p_id, p_is_active),
--    system_regenerate_facility_code(p_id).
-- 3. Facility user recovery/bootstrap RPCs (strictly guarded by public.is_system_admin()):
--    system_list_facility_users(p_facility_id) (name, email, role only — no student links),
--    system_set_facility_user_role(p_facility_id, p_user_id, p_action).
-- 4. Platform admin & unassigned pending cleanup RPCs (strictly guarded by public.is_system_admin()):
--    system_list_admins_and_unassigned(), system_set_system_admin_role(p_user_id, p_promote),
--    system_delete_unassigned_pending_user(p_user_id).
-- ─────────────────────────────────────────────────────────────

-- 1. Global last-system_admin and no-self-demotion trigger guard.
create function public.keep_one_system_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  -- Allow postgres/service_role/auth-admin direct SQL and test teardown.
  if v_uid is null then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  if old.role = 'system_admin'
     and (tg_op = 'DELETE' or new.role <> 'system_admin') then
    if not exists (
      select 1
      from public.profiles
      where role = 'system_admin'
        and id <> old.id
    ) then
      raise exception 'The last system admin cannot lose the system admin role.'
        using errcode = 'raise_exception';
    end if;

    if tg_op = 'UPDATE' and old.id = v_uid then
      raise exception 'You cannot remove your own system admin role.'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  return case tg_op when 'DELETE' then old else new end;
end;
$$;

revoke execute on function public.keep_one_system_admin() from public, anon, authenticated;

create trigger keep_one_system_admin
  before update of role, facility_id or delete on public.profiles
  for each row execute function public.keep_one_system_admin();

-- 2. Facility lifecycle RPCs.
create function public.create_facility(p_name text)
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
  v_name     text := btrim(coalesce(p_name, ''));
  v_facility public.facilities%rowtype;
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can create facilities.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_name = '' then
    raise exception 'Facility name is required.'
      using errcode = 'check_violation';
  end if;

  insert into public.facilities (name)
  values (v_name)
  returning * into v_facility;

  perform public.schedules_seed_facility(v_facility.id);
  perform public.attendance_seed_facility(v_facility.id);
  perform public.duties_seed_facility(v_facility.id);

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

revoke execute on function public.create_facility(text) from public, anon;
grant execute on function public.create_facility(text) to authenticated;

create function public.system_list_facilities()
returns table (
  id         bigint,
  public_id  text,
  name       text,
  join_code  text,
  is_active  boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can list facilities.'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select f.id, f.public_id, f.name, f.join_code, f.is_active, f.created_at
  from public.facilities f
  order by f.is_active desc, lower(f.name) asc, f.id asc;
end;
$$;

revoke execute on function public.system_list_facilities() from public, anon;
grant execute on function public.system_list_facilities() to authenticated;

create function public.system_get_facility(p_public_id text)
returns table (
  id         bigint,
  public_id  text,
  name       text,
  join_code  text,
  is_active  boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can view facilities.'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select f.id, f.public_id, f.name, f.join_code, f.is_active, f.created_at
  from public.facilities f
  where f.public_id = p_public_id;
end;
$$;

revoke execute on function public.system_get_facility(text) from public, anon;
grant execute on function public.system_get_facility(text) to authenticated;

create function public.system_rename_facility(p_id bigint, p_name text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can rename facilities.'
      using errcode = 'insufficient_privilege';
  end if;

  if v_name = '' then
    raise exception 'Facility name is required.'
      using errcode = 'check_violation';
  end if;

  update public.facilities
  set name = v_name
  where id = p_id;

  if not found then
    raise exception 'Facility not found.'
      using errcode = 'no_data_found';
  end if;
end;
$$;

revoke execute on function public.system_rename_facility(bigint, text) from public, anon;
grant execute on function public.system_rename_facility(bigint, text) to authenticated;

create function public.system_set_facility_active(p_id bigint, p_is_active boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can change facility active status.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_is_active is null then
    raise exception 'Active state is required.'
      using errcode = 'check_violation';
  end if;

  update public.facilities
  set is_active = p_is_active
  where id = p_id;

  if not found then
    raise exception 'Facility not found.'
      using errcode = 'no_data_found';
  end if;
end;
$$;

revoke execute on function public.system_set_facility_active(bigint, boolean) from public, anon;
grant execute on function public.system_set_facility_active(bigint, boolean) to authenticated;

create function public.system_regenerate_facility_code(p_id bigint)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_candidate text;
  i           int;
begin
  if not public.is_system_admin() then
    raise exception 'Only system admins can regenerate facility codes.'
      using errcode = 'insufficient_privilege';
  end if;

  perform 1
  from public.facilities
  where id = p_id
  for update;

  if not found then
    raise exception 'Facility not found.'
      using errcode = 'no_data_found';
  end if;

  for i in 1..20 loop
    v_candidate := public.generate_facility_join_code();
    begin
      update public.facilities
      set join_code = v_candidate
      where id = p_id
        and join_code is distinct from v_candidate;
      if found then
        return v_candidate;
      end if;
    exception when unique_violation then
      -- Retry on rare concurrent join_code collision.
    end;
  end loop;

  raise exception 'Could not allocate unique join_code for public.facilities after 20 attempts.'
    using errcode = 'unique_violation';
end;
$$;

revoke execute on function public.system_regenerate_facility_code(bigint) from public, anon;
grant execute on function public.system_regenerate_facility_code(bigint) to authenticated;

-- 3. Facility user bootstrap and recovery RPCs (name, email, role only).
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
      when p.role in ('facility_admin', 'admin') then 0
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

create function public.system_set_facility_user_role(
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
    if v_role not in ('facility_admin', 'admin') then
      raise exception 'Only facility admins can be demoted.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;

    update public.profiles
    set role = 'staff'
    where id = p_user_id;
  elsif p_action = 'demote_to_pending' then
    if v_role not in ('facility_admin', 'admin') then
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

-- 4. Platform system_admin management and unassigned pending user deletion RPCs.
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

create function public.system_set_system_admin_role(p_user_id uuid, p_promote boolean)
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
    raise exception 'Only system admins can manage system admin roles.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_promote is null then
    raise exception 'p_promote is required.'
      using errcode = 'invalid_parameter_value';
  end if;

  if not p_promote then
    perform 1
    from public.profiles
    where role = 'system_admin'
    order by id
    for update;
  end if;

  select p.role, p.facility_id
    into v_role, v_facility_id
    from public.profiles p
   where p.id = p_user_id
     for update;

  if not found then
    raise exception 'No user with this id.'
      using errcode = 'no_data_found';
  end if;

  if p_promote then
    if v_role <> 'pending' or v_facility_id is not null then
      raise exception 'Only unassigned pending users can be promoted to system admin.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;

    update public.profiles
    set
      role = 'system_admin',
      facility_id = null,
      student_id = null,
      roll_call_taker = false
    where id = p_user_id;
  else
    if v_role <> 'system_admin' then
      raise exception 'User is not a system admin.'
        using errcode = 'object_not_in_prerequisite_state';
    end if;

    if not exists (
      select 1
      from public.profiles
      where role = 'system_admin'
        and id <> p_user_id
    ) then
      raise exception 'The last system admin cannot lose the system admin role.'
        using errcode = 'raise_exception';
    end if;

    if p_user_id = (select auth.uid()) then
      raise exception 'You cannot remove your own system admin role.'
        using errcode = 'insufficient_privilege';
    end if;

    update public.profiles
    set
      role = 'pending',
      facility_id = null
    where id = p_user_id;
  end if;
end;
$$;

revoke execute on function public.system_set_system_admin_role(uuid, boolean) from public, anon;
grant execute on function public.system_set_system_admin_role(uuid, boolean) to authenticated;

create function public.system_delete_unassigned_pending_user(p_user_id uuid)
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
    raise exception 'Only system admins can delete unassigned pending users.'
      using errcode = 'insufficient_privilege';
  end if;

  select p.role, p.facility_id
    into v_role, v_facility_id
    from public.profiles p
   where p.id = p_user_id
     for update;

  if not found then
    raise exception 'No user with this id.'
      using errcode = 'no_data_found';
  end if;

  if v_role <> 'pending' or v_facility_id is not null then
    raise exception 'Only unassigned pending users can be deleted.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  delete from auth.users where id = p_user_id;
end;
$$;

revoke execute on function public.system_delete_unassigned_pending_user(uuid) from public, anon;
grant execute on function public.system_delete_unassigned_pending_user(uuid) to authenticated;
