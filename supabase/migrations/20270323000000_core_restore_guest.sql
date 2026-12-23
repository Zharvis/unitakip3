-- Undo of removing a Guest's access or changing their role (#374, ADR 0021).
--
-- A Guest can be left without Modules, and Undo has to bring back exactly that. set_guest_modules()
-- refuses an empty set for anyone who isn't a Guest yet, so p_restore says that this is an Undo.
-- Everything else is unchanged from 20270322000000_core_guest_module_access.sql.
--
-- The function is replaced and not overloaded: with two versions, a call without p_restore would be
-- ambiguous. The release before this one makes that call, and the default keeps it working.
drop function public.set_guest_modules(uuid, text[]);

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
end;
$$;

comment on function public.set_guest_modules(uuid, text[], boolean) is
  'Makes a User a Guest with these Modules, or replaces an existing Guest''s. p_restore, for Undo only, lets a new Guest have none.';

revoke execute on function public.set_guest_modules(uuid, text[], boolean) from public, anon;
grant execute on function public.set_guest_modules(uuid, text[], boolean) to authenticated;
