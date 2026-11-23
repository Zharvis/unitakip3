-- Membership commands (see docs/CONTEXT.md, "Membership", and lib/membership.ts): moving students
-- into a Group and setting a student's Clubs each happen in one call, all or nothing.
--
-- set_student_group now takes many students, so moving a selection into a Group no longer leaves
-- part of it moved when one student fails. The one-student signature is dropped, not kept beside it.

drop function public.set_student_group(bigint, bigint);

-- Sets the Group of every student in `p_students`, like changing class: each leaves any other
-- Group and joins `p_group`, or only leaves when `p_group` is null. Club memberships are left
-- alone. Returns how many of the students changed. Runs as the caller, so the membership RLS
-- policies apply as usual.
--
-- Errors: insufficient_privilege (not staff), invalid_parameter_value (`p_group` isn't a Group),
-- foreign_key_violation (an unknown student). Any error changes nothing.
create function public.set_student_group(p_students bigint[], p_group bigint)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_left   bigint[];
  v_joined bigint[] := '{}';
begin
  if not public.is_staff() then
    raise exception 'Only staff can set a student''s Group.' using errcode = 'insufficient_privilege';
  end if;
  if p_group is not null and not exists (
    select 1 from public.groups where id = p_group and kind = 'group'
  ) then
    raise exception 'No Group with this id.' using errcode = 'invalid_parameter_value';
  end if;

  with gone as (
    delete from public.group_members
    where student_id = any (p_students) and group_kind = 'group' and group_id is distinct from p_group
    returning student_id
  )
  select coalesce(array_agg(student_id), '{}') into v_left from gone;

  if p_group is not null then
    with joined as (
      insert into public.group_members (group_id, student_id)
      select distinct p_group, s from unnest(p_students) s
      on conflict (group_id, student_id) do nothing
      returning student_id
    )
    select coalesce(array_agg(student_id), '{}') into v_joined from joined;
  end if;

  return (select count(distinct s) from unnest(v_left || v_joined) s);
end;
$$;

revoke execute on function public.set_student_group(bigint[], bigint) from public, anon;
grant execute on function public.set_student_group(bigint[], bigint) to authenticated;

-- Sets a student's Clubs to exactly `p_clubs` (null or empty: none). The student's Group is left
-- alone. Returns whether anything changed. Runs as the caller, so the membership RLS policies
-- apply as usual.
--
-- Errors: insufficient_privilege (not staff), invalid_parameter_value (an id that isn't a Club),
-- foreign_key_violation (an unknown student). Any error changes nothing.
create function public.set_student_clubs(p_student bigint, p_clubs bigint[])
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_clubs  bigint[] := coalesce(p_clubs, '{}');
  v_left   int;
  v_joined int;
begin
  if not public.is_staff() then
    raise exception 'Only staff can set a student''s Clubs.' using errcode = 'insufficient_privilege';
  end if;
  if exists (
    select 1 from unnest(v_clubs) c
    where not exists (select 1 from public.groups where id = c and kind = 'club')
  ) then
    raise exception 'No Club with this id.' using errcode = 'invalid_parameter_value';
  end if;

  delete from public.group_members
  where student_id = p_student and group_kind = 'club' and group_id <> all (v_clubs);
  get diagnostics v_left = row_count;

  insert into public.group_members (group_id, student_id)
  select distinct c, p_student from unnest(v_clubs) c
  on conflict (group_id, student_id) do nothing;
  get diagnostics v_joined = row_count;

  return v_left + v_joined > 0;
end;
$$;

revoke execute on function public.set_student_clubs(bigint, bigint[]) from public, anon;
grant execute on function public.set_student_clubs(bigint, bigint[]) to authenticated;
