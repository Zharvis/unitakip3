-- Deleting a User who started, saved or marked a Roll call failed: the profile's `on delete set
-- null` foreign keys update the Roll call, but `roll_call_lifecycle`, `set_authorship` and
-- `roll_call_student_marking` put the old id back, so the foreign key check rejected the delete.
-- The Roll call stays and shows no name for that person.
--
-- One more BEFORE UPDATE trigger clears, in the columns it is given, any id whose profile no
-- longer exists. Triggers fire in name order, so `unlink_deleted_users` runs after the ones that
-- restore the old ids. Security definer, so a caller who can't read every profile under RLS
-- never has a real author cleared.

create function public.unlink_deleted_users()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_column text;
  v_row    jsonb := to_jsonb(new);
  v_clear  jsonb := '{}';
begin
  foreach v_column in array tg_argv loop
    if v_row ->> v_column is not null
       and not exists (select 1 from public.profiles where id = (v_row ->> v_column)::uuid) then
      v_clear := v_clear || jsonb_build_object(v_column, null);
    end if;
  end loop;
  if v_clear <> '{}' then
    new := jsonb_populate_record(new, v_clear);
  end if;
  return new;
end;
$$;

revoke execute on function public.unlink_deleted_users() from public, anon, authenticated;

create trigger unlink_deleted_users before update on public.roll_calls
  for each row execute function public.unlink_deleted_users('started_by', 'saved_by', 'created_by', 'updated_by');
create trigger unlink_deleted_users before update on public.roll_call_students
  for each row execute function public.unlink_deleted_users('marked_by');
