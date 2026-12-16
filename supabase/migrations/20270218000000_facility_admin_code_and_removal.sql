-- ─────────────────────────────────────────────────────────────
-- Facility admin code management, pending user removal, and per-Facility last-admin guards (#306, ADR 0017):
--
-- 1. public.remove_pending_user_from_facility(p_id uuid): Facility admin RPC that clears
--    facility_id on a pending User in the caller's active Facility without deleting auth.users
--    or profiles (returning them to the unassigned waiting room). Legacy delete_pending_user()
--    is preserved during the expand phase until #309.
-- 2. public.get_facility_code() & public.regenerate_facility_code(): Facility admin RPCs to read
--    and rotate the caller's active Facility join_code without affecting existing Users.
-- 3. public.keep_one_admin(): scoped per facility_id and treating both 'facility_admin' and
--    legacy 'admin' as Facility admins, with no-self-demotion for authenticated Facility admins,
--    while allowing system_admin / service_role / postgres recovery.
-- ─────────────────────────────────────────────────────────────

-- 1. Remove a pending User from the caller's active Facility (preserving their account).
create function public.remove_pending_user_from_facility(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role        public.app_role;
  v_facility_id bigint;
begin
  if not public.is_facility_admin() then
    raise exception 'Only facility admins can remove a pending User from a facility.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Lock the profile so a concurrent approval or leave_facility() cannot race with removal.
  select role, facility_id
    into v_role, v_facility_id
    from public.profiles
   where id = p_id
     for update;

  if not found or v_facility_id is distinct from public.current_facility_id() then
    raise exception 'No User with this id.'
      using errcode = 'no_data_found';
  end if;

  if v_role <> 'pending' then
    raise exception 'Only pending Users can be removed from a facility.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  update public.profiles
  set facility_id = null
  where id = p_id;
end;
$$;

revoke execute on function public.remove_pending_user_from_facility(uuid) from public, anon;
grant execute on function public.remove_pending_user_from_facility(uuid) to authenticated;

-- 2. Read and regenerate the caller's active Facility's join_code (facility_admin only).
create function public.get_facility_code()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not public.is_facility_admin() then
    raise exception 'Only facility admins can view the facility code.'
      using errcode = 'insufficient_privilege';
  end if;

  select f.join_code
    into v_code
    from public.facilities f
   where f.id = public.current_facility_id();

  if v_code is null then
    raise exception 'No active facility.'
      using errcode = 'insufficient_privilege';
  end if;

  return v_code;
end;
$$;

revoke execute on function public.get_facility_code() from public, anon;
grant execute on function public.get_facility_code() to authenticated;

create function public.regenerate_facility_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint;
  v_candidate   text;
  i             int;
begin
  if not public.is_facility_admin() then
    raise exception 'Only facility admins can regenerate the facility code.'
      using errcode = 'insufficient_privilege';
  end if;

  v_facility_id := public.current_facility_id();
  if v_facility_id is null then
    raise exception 'No active facility.'
      using errcode = 'insufficient_privilege';
  end if;

  for i in 1..20 loop
    v_candidate := public.generate_facility_join_code();
    begin
      update public.facilities
      set join_code = v_candidate
      where id = v_facility_id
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

revoke execute on function public.regenerate_facility_code() from public, anon;
grant execute on function public.regenerate_facility_code() to authenticated;

-- 3. Per-Facility last-admin and no-self-demotion guards.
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

  if old.role in ('facility_admin', 'admin')
     and old.facility_id is not null
     and (
       tg_op = 'DELETE'
       or new.role not in ('facility_admin', 'admin')
       or new.facility_id is distinct from old.facility_id
     )
     and not exists (
       select 1
       from public.profiles
       where facility_id = old.facility_id
         and role in ('facility_admin', 'admin')
         and id <> old.id
     ) then
    raise exception 'The last facility admin can''t lose the facility admin role.'
      using errcode = 'raise_exception';
  end if;

  if old.role in ('facility_admin', 'admin')
     and tg_op = 'UPDATE'
     and old.id = v_uid
     and (
       new.role not in ('facility_admin', 'admin')
       or new.facility_id is distinct from old.facility_id
     ) then
    raise exception 'You cannot remove your own facility admin role.'
      using errcode = 'insufficient_privilege';
  end if;

  return case tg_op when 'DELETE' then old else new end;
end;
$$;

revoke execute on function public.keep_one_admin() from public, anon, authenticated;

drop trigger keep_one_admin on public.profiles;
create trigger keep_one_admin
  before update of role, facility_id or delete on public.profiles
  for each row execute function public.keep_one_admin();
