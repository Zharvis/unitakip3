-- Core Announcements (#122, ADR 0006): pinned notices for Everyone, All Students, All Staff, or
-- one Group/Club, with live membership visibility for Student accounts.

create type public.announcement_audience as enum ('everyone', 'all_students', 'all_staff', 'group');

create table public.announcements (
  id            bigint primary key generated always as identity,
  title         text not null check (char_length(btrim(title, E' \t\r\n')) between 1 and 120),
  body          text not null check (char_length(btrim(body, E' \t\r\n')) between 1 and 4000),
  audience_type public.announcement_audience not null,
  group_id      bigint references public.groups (id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references public.profiles (id) on delete set null,
  updated_by    uuid references public.profiles (id) on delete set null,
  constraint announcements_group_audience_check check (
    (audience_type = 'group') = (group_id is not null)
  )
);

-- Newest-first inbox read.
create index announcements_created_idx
  on public.announcements (created_at desc, id desc);

-- Group/Club lookup and ON DELETE CASCADE support.
create index announcements_group_idx
  on public.announcements (group_id)
  where group_id is not null;

create trigger set_authorship
  before insert or update on public.announcements
  for each row execute function public.set_authorship();

-- ─────────────────────────────────────────────────────────────
-- RLS: Staff (`staff` and `admin`) read all Announcements and post new ones; active linked Student
-- accounts read Everyone, All Students, and Group/Club Announcements for their current memberships;
-- anon, pending, unlinked student-role, and inactive Student accounts have zero access.
-- ─────────────────────────────────────────────────────────────
alter table public.announcements enable row level security;

revoke all on public.announcements from anon, authenticated;
grant select, insert on public.announcements to authenticated;

create policy "staff read" on public.announcements
  for select to authenticated
  using ((select public.is_staff()));

create policy "staff insert" on public.announcements
  for insert to authenticated
  with check ((select public.is_staff()));

create policy "student read" on public.announcements
  for select to authenticated
  using (
    (select public.current_student_id()) is not null
    and (
      audience_type in ('everyone', 'all_students')
      or (
        audience_type = 'group'
        and exists (
          select 1
          from public.group_members gm
          where gm.group_id = announcements.group_id
            and gm.student_id = (select public.current_student_id())
        )
      )
    )
  );
