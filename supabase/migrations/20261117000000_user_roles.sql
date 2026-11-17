-- User roles with an approval step.
-- Sign-up is open (Google OAuth), so every new account starts as `pending` and sees only the
-- waiting room until an admin assigns a role. `staff` and `admin` use the app; `student` is
-- reserved for a future student-facing feature and has no access yet.
--
-- The old `teacher` role becomes `staff`. Existing accounts keep their access.

-- ─────────────────────────────────────────────────────────────
-- New role enum (rebuilt rather than altered: values added with ALTER TYPE ... ADD VALUE
-- can't be used in the same transaction, and we need 'pending' as the column default).
-- ─────────────────────────────────────────────────────────────
alter type public.app_role rename to app_role_old;
create type public.app_role as enum ('pending', 'student', 'staff', 'admin');

alter table public.profiles alter column role drop default;
alter table public.profiles
  alter column role type public.app_role
  using (case role::text when 'teacher' then 'staff' else role::text end)::public.app_role;
alter table public.profiles alter column role set default 'pending';

drop type public.app_role_old;

-- ─────────────────────────────────────────────────────────────
-- Role helpers. is_staff() used to be true for anyone with a profile, which with open sign-up
-- would mean anyone with a Google account. Now only approved roles count.
-- ─────────────────────────────────────────────────────────────
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('staff', 'admin')
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

-- ─────────────────────────────────────────────────────────────
-- Profiles: everyone can read their own row (the waiting room needs the role);
-- staff still read all rows, admins still update them.
-- ─────────────────────────────────────────────────────────────
create policy "own read" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

-- Never leave the app without an admin.
create function public.keep_one_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin'
     and (tg_op = 'DELETE' or new.role <> 'admin')
     and not exists (select 1 from public.profiles where role = 'admin' and id <> old.id) then
    raise exception 'The last admin can''t lose the admin role.';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;

create trigger keep_one_admin
  before update of role or delete on public.profiles
  for each row execute function public.keep_one_admin();
