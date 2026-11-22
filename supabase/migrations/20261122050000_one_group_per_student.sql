-- At most one Group per student (see docs/CONTEXT.md, "Group", and ADR 0001). Clubs stay unlimited.
--
-- The limit is on the group's kind, which lives on public.groups. Memberships carry a copy of it,
-- kept right by a composite foreign key to groups (id, kind) and filled in by a trigger, so callers
-- keep inserting just (group_id, student_id). A partial unique index then allows one 'group' row
-- per student. The kind of a group never changes (keep_group_kind), so the copy can't go stale.
-- Production already has at most one Group per student: no cleanup is needed.

alter table public.groups add constraint groups_id_kind_key unique (id, kind);

alter table public.group_members add column group_kind public.group_kind;

update public.group_members gm set group_kind = g.kind from public.groups g where g.id = gm.group_id;

-- The composite key replaces the one on group_id alone: two keys to groups would make PostgREST's
-- `group_members(groups(...))` embedding ambiguous.
alter table public.group_members
  alter column group_kind set not null,
  drop constraint group_members_group_id_fkey,
  add constraint group_members_group_kind_fkey
    foreign key (group_id, group_kind) references public.groups (id, kind) on delete cascade;

create function public.set_group_member_kind()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select kind into new.group_kind from public.groups where id = new.group_id;
  return new;
end;
$$;

create trigger set_group_member_kind
  before insert or update of group_id on public.group_members
  for each row execute function public.set_group_member_kind();

revoke execute on function public.set_group_member_kind() from public, anon, authenticated;

create unique index group_members_one_group_idx
  on public.group_members (student_id) where group_kind = 'group';

-- Sets a student's Group, like changing class: leaves any other Group and joins `p_group` in one
-- step, or only leaves when `p_group` is null. Club memberships are left alone. Returns whether
-- anything changed. Runs as the caller, so the membership RLS policies apply as usual.
--
-- Errors: insufficient_privilege (not staff), invalid_parameter_value (`p_group` isn't a Group).
create function public.set_student_group(p_student bigint, p_group bigint)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_left   int;
  v_joined int := 0;
begin
  if not public.is_staff() then
    raise exception 'Only staff can set a student''s Group.' using errcode = 'insufficient_privilege';
  end if;
  if p_group is not null and not exists (
    select 1 from public.groups where id = p_group and kind = 'group'
  ) then
    raise exception 'No Group with this id.' using errcode = 'invalid_parameter_value';
  end if;

  delete from public.group_members
  where student_id = p_student and group_kind = 'group' and group_id is distinct from p_group;
  get diagnostics v_left = row_count;

  if p_group is not null then
    insert into public.group_members (group_id, student_id) values (p_group, p_student)
    on conflict (group_id, student_id) do nothing;
    get diagnostics v_joined = row_count;
  end if;

  return v_left + v_joined > 0;
end;
$$;

revoke execute on function public.set_student_group(bigint, bigint) from public, anon;
grant execute on function public.set_student_group(bigint, bigint) to authenticated;
