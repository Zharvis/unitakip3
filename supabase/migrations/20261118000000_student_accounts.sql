-- Student accounts (see docs/CONTEXT.md, "Student account" and "My week").
--
-- A User with the `student` role can be linked to one Student. While linked (and the Student is
-- active), the account reads its own resolved week: its Student row (without staff notes), its
-- Uni plan, Exceptions, group memberships, its groups and their group plans, plus the master data
-- the resolution rule needs. board_at() / board_next() are security invoker, so these policies
-- alone scope them to the student's own row.

-- ─────────────────────────────────────────────────────────────
-- The link: profiles.student_id. A Student has at most one linked User (unique); deleting the
-- Student clears the link. A link exists only while the role is `student`.
-- ─────────────────────────────────────────────────────────────
alter table public.profiles
  add column student_id bigint unique references public.students (id) on delete set null,
  add constraint profiles_student_link_role check (student_id is null or role = 'student');

-- Changing the role away from `student` clears the link (instead of failing the check above).
-- Linking to an inactive Student is refused.
create function public.keep_student_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role <> 'student' then
    new.student_id := null;
  end if;
  if new.student_id is not null
     and new.student_id is distinct from (case tg_op when 'UPDATE' then old.student_id end)
     and not exists (select 1 from public.students where id = new.student_id and is_active) then
    raise exception 'Only an active Student can be linked to an account.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger keep_student_link
  before insert or update of role, student_id on public.profiles
  for each row execute function public.keep_student_link();

revoke execute on function public.keep_student_link() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- current_student_id(): the caller's linked, active Student, or null. Every student-facing
-- access rule goes through this helper.
-- ─────────────────────────────────────────────────────────────
create function public.current_student_id()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select p.student_id
  from public.profiles p
  join public.students s on s.id = p.student_id
  where p.id = (select auth.uid()) and p.role = 'student' and s.is_active;
$$;

revoke execute on function public.current_student_id() from public, anon;
grant execute on function public.current_student_id() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Staff notes stay hidden from students. RLS works on rows, not columns, so `notes` is left out
-- of the column-level SELECT grant and staff read it through student_notes().
-- New columns on students must be added to this grant to be readable.
-- ─────────────────────────────────────────────────────────────
revoke select on public.students from authenticated;
grant select (id, first_name, last_name, is_active, outside_paused, created_at, updated_at)
  on public.students to authenticated;

create function public.student_notes(p_student bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select notes from public.students where id = p_student and (select public.is_staff());
$$;

revoke execute on function public.student_notes(bigint) from public, anon;
grant execute on function public.student_notes(bigint) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- "own read" policies for Student accounts, next to the existing "staff read" ones.
-- ─────────────────────────────────────────────────────────────
create policy "student own read" on public.students
  for select to authenticated using (id = (select public.current_student_id()));

create policy "student own read" on public.student_schedule_entries
  for select to authenticated using (student_id = (select public.current_student_id()));

create policy "student own read" on public.student_exceptions
  for select to authenticated using (student_id = (select public.current_student_id()));

-- Only their own memberships, so they never see who else is in a group.
create policy "student own read" on public.group_members
  for select to authenticated using (student_id = (select public.current_student_id()));

create policy "student own read" on public.groups
  for select to authenticated using (
    exists (
      select 1 from public.group_members gm
      where gm.group_id = groups.id and gm.student_id = (select public.current_student_id())
    )
  );

create policy "student own read" on public.group_schedule_entries
  for select to authenticated using (
    exists (
      select 1 from public.group_members gm
      where gm.group_id = group_schedule_entries.group_id
        and gm.student_id = (select public.current_student_id())
    )
  );

-- Master data the resolution rule needs (time zone, active season, holiday mode, location names).
create policy "student read" on public.locations
  for select to authenticated using ((select public.current_student_id()) is not null);
create policy "student read" on public.seasons
  for select to authenticated using ((select public.current_student_id()) is not null);
create policy "student read" on public.app_settings
  for select to authenticated using ((select public.current_student_id()) is not null);
