-- Deleting a pending User (see docs/CONTEXT.md, "User").
-- An admin can erase a `pending` User entirely: the auth.users row goes, and the profile with it
-- through its `on delete cascade`. If the person signs in again, the sign-up trigger creates a new
-- `pending` profile. Only `pending` Users can be deleted, so a User with access must lose it first;
-- that also means an admin can never delete themselves or the last admin.
--
-- A security definer function rather than the service-role key: the app never holds a key that
-- bypasses RLS, and the rule lives in the database next to keep_one_admin().
--
-- Errors: insufficient_privilege (not an admin), no_data_found (no such User),
-- object_not_in_prerequisite_state (the User isn't pending).

create function public.delete_pending_user(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete a User.' using errcode = 'insufficient_privilege';
  end if;

  -- Lock the profile so an approval running at the same time can't slip in between the check
  -- and the delete.
  select role into v_role from public.profiles where id = p_id for update;
  if not found then
    raise exception 'No User with this id.' using errcode = 'no_data_found';
  end if;
  if v_role <> 'pending' then
    raise exception 'Only pending Users can be deleted.' using errcode = 'object_not_in_prerequisite_state';
  end if;

  delete from auth.users where id = p_id;
end;
$$;

revoke execute on function public.delete_pending_user(uuid) from public, anon;
grant execute on function public.delete_pending_user(uuid) to authenticated;
