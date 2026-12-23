-- Guests and Module access (#372, ADR 0021):
--
-- 1. What a `guest` profile may be, and that only set_guest_modules() makes one.
-- 2. public.module_access: which Modules each Guest may use, ended by the database whenever the User
--    stops being a Guest or leaves the Facility.
-- 3. public.has_module_access(): the one check a Module's policies ask about a Guest.
-- 4. Facility admin commands: set_guest_modules() and set_guest_name().
-- 5. system_list_facility_users() lists Guests before the Users still waiting.
--
-- The release before this one neither makes Guests nor writes profiles.full_name, so it keeps working.

-- ── 1. Guest profiles ───────────────────────────────────────
alter table public.profiles
  add constraint profiles_guest_invariants check (
    role <> 'guest'
    or (facility_id is not null and student_id is null and roll_call_taker = false)
  );

-- Role and Module access change together, so a client can't set the role by itself.
alter policy "admin update" on public.profiles
  with check (
    (select public.is_facility_admin())
    and facility_id = (select public.current_facility_id())
    and role not in ('system_admin', 'guest')
  );

-- Only a Guest's name can be corrected, through set_guest_name(). A column can't be revoked from a
-- table-wide grant, so the other columns are granted one by one.
revoke update on public.profiles from anon, authenticated;
grant update (id, email, role, student_id, roll_call_taker, facility_id, onboarded_at, created_at)
  on public.profiles to authenticated;

-- ── 2. Module access ────────────────────────────────────────
create table public.module_access (
  user_id     uuid   not null references public.profiles (id) on delete cascade,
  facility_id bigint not null references public.facilities (id) on delete restrict,
  -- The Modules that support Guests. A Module that starts to adds its id here.
  module_id   text   not null constraint module_access_supports_guests check (module_id in ('laundry')),
  primary key (user_id, module_id)
);

comment on table public.module_access is
  'The Modules each Guest may use (ADR 0021). Written only by set_guest_modules().';

create index module_access_facility_idx on public.module_access (facility_id);

alter table public.module_access enable row level security;
revoke all on public.module_access from anon, authenticated;
grant select on public.module_access to authenticated;

create policy "admin read" on public.module_access
  for select to authenticated
  using ((select public.is_facility_admin()) and facility_id = (select public.current_facility_id()));

create policy "own read" on public.module_access
  for select to authenticated
  using (user_id = (select auth.uid()) and facility_id = (select public.current_facility_id()));

create function public.end_module_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.module_access where user_id = new.id;
  return null;
end;
$$;

revoke execute on function public.end_module_access() from public, anon, authenticated;

create trigger end_module_access
  after update of role, facility_id on public.profiles
  for each row
  when (old.role is distinct from new.role or old.facility_id is distinct from new.facility_id)
  execute function public.end_module_access();

-- ── 3. The check for Modules ────────────────────────────────
create function public.has_module_access(p_module text)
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
    join public.module_access a on a.user_id = p.id and a.facility_id = p.facility_id
    where p.id = (select auth.uid())
      and p.role = 'guest'
      and f.is_active
      and a.module_id = p_module
  );
$$;

comment on function public.has_module_access(text) is
  'Whether the signed-in User is a Guest who may use this Module, in an active Facility. False for every other role.';

revoke execute on function public.has_module_access(text) from public, anon;
grant execute on function public.has_module_access(text) to authenticated;

-- ── 4. Facility admin commands ──────────────────────────────
-- Makes a User a Guest with these Modules, or replaces the Modules of an existing Guest. Only an
-- existing Guest can be left with none; p_restore says that this is an Undo, which has to bring back
-- a Guest who had none.
create function public.set_guest_modules(
  p_user_id uuid,
  p_modules text[],
  p_restore boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility_id bigint := public.current_facility_id();
  v_role        public.app_role;
begin
  if not public.is_facility_admin() then
    raise exception 'Only facility admins can change Module access.'
      using errcode = 'insufficient_privilege';
  end if;

  select p.role into v_role
    from public.profiles p
   where p.id = p_user_id and p.facility_id = v_facility_id
     for update;
  if not found then
    raise exception 'No User with this id.' using errcode = 'no_data_found';
  end if;

  if p_modules is null
     or (v_role <> 'guest' and cardinality(p_modules) = 0 and p_restore is not true) then
    raise exception 'A new Guest needs at least one Module.'
      using errcode = 'invalid_parameter_value';
  end if;

  if v_role <> 'guest' then
    update public.profiles
    set role = 'guest', student_id = null, roll_call_taker = false
    where id = p_user_id;
  end if;

  delete from public.module_access where user_id = p_user_id and module_id <> all (p_modules);
  insert into public.module_access (user_id, facility_id, module_id)
  select distinct p_user_id, v_facility_id, m from unnest(p_modules) m
  on conflict (user_id, module_id) do nothing;

  -- Like anyone else who loses access. Otherwise a device would stay subscribed after signing out in
  -- the waiting room, where nobody can unsubscribe it. Undo doesn't bring the subscriptions back.
  if cardinality(p_modules) = 0 then
    delete from public.push_subscriptions where user_id = p_user_id;
  end if;
end;
$$;

comment on function public.set_guest_modules(uuid, text[], boolean) is
  'Makes a User a Guest with these Modules, or replaces an existing Guest''s. p_restore, for Undo only, lets a new Guest have none.';

revoke execute on function public.set_guest_modules(uuid, text[], boolean) from public, anon;
grant execute on function public.set_guest_modules(uuid, text[], boolean) to authenticated;

create function public.set_guest_name(p_user_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_name text := regexp_replace(p_name, '^\s+|\s+$', '', 'g');
begin
  if not public.is_facility_admin() then
    raise exception 'Only facility admins can change a Guest''s name.'
      using errcode = 'insufficient_privilege';
  end if;

  select p.role into v_role
    from public.profiles p
   where p.id = p_user_id and p.facility_id = public.current_facility_id()
     for update;
  if not found then
    raise exception 'No User with this id.' using errcode = 'no_data_found';
  end if;
  if v_role <> 'guest' then
    raise exception 'Only a Guest''s name can be changed.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
  if coalesce(v_name, '') = '' then
    raise exception 'The name can''t be empty.' using errcode = 'invalid_parameter_value';
  end if;

  update public.profiles set full_name = v_name where id = p_user_id;
end;
$$;

revoke execute on function public.set_guest_name(uuid, text) from public, anon;
grant execute on function public.set_guest_name(uuid, text) to authenticated;

-- ── 5. System admin's list of a Facility's Users ────────────
-- Unchanged from 20270228000000_core_contract_admin_role.sql except for the Guests' place.
create or replace function public.system_list_facility_users(p_facility_id bigint)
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
      when p.role = 'guest' then 3
      else 4
    end,
    lower(p.full_name),
    p.id;
end;
$$;
