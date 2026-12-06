-- Core Announcements: a User dismisses an Announcement for themselves (#228). A dismissed
-- Announcement no longer shows pinned, on a Student account's Home or in the inbox; it stays for
-- everyone else. Dismissing is personal state, not audited.

create table public.announcement_dismissals (
  user_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  announcement_id bigint not null references public.announcements (id) on delete cascade,
  dismissed_at    timestamptz not null default now(),
  primary key (user_id, announcement_id)
);

-- ON DELETE CASCADE support from announcements.
create index announcement_dismissals_announcement_idx
  on public.announcement_dismissals (announcement_id);

-- ─────────────────────────────────────────────────────────────
-- RLS: a User reads only their own dismissals and dismisses only Announcements they can read
-- (the announcements policies decide that). No update or delete: dismissing can't be undone.
-- ─────────────────────────────────────────────────────────────
alter table public.announcement_dismissals enable row level security;
revoke all on public.announcement_dismissals from anon, authenticated;
grant select, insert on public.announcement_dismissals to authenticated;

create policy "own announcement_dismissals select" on public.announcement_dismissals
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "own announcement_dismissals insert" on public.announcement_dismissals
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.announcements a where a.id = announcement_id)
  );
