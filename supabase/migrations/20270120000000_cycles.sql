-- ─────────────────────────────────────────────────────────────
-- Core Cycles (see docs/CONTEXT.md, "Cycle" and "Permissions").
--
-- A Cycle is a manually scheduled facility period defined solely by inclusive facility-local
-- first and last days (no name). Cycles may be scheduled ahead of time and may leave gaps
-- between them, but may never overlap: the GiST exclusion constraint on the inclusive daterange
-- guarantees non-overlap across concurrent writes while allowing in-place edits and gaps.
--
-- Written by admins only; readable by staff and active linked Student accounts (My attendance
-- reads the active Cycle). Every change carries Core authorship and is audited under `cycles`.
-- ─────────────────────────────────────────────────────────────
create table public.cycles (
  id          bigint primary key generated always as identity,
  first_day   date not null,
  last_day    date not null,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  constraint cycles_ends_after_start check (last_day >= first_day),
  constraint cycles_no_overlap exclude using gist (daterange(first_day, last_day, '[]') with &&)
);
create index cycles_days_idx on public.cycles (first_day, last_day);

alter table public.cycles enable row level security;

revoke all on public.cycles from anon, authenticated;
grant select, insert, update, delete on public.cycles to authenticated;

create policy "staff read" on public.cycles
  for select to authenticated using ((select public.is_staff()));
create policy "student read" on public.cycles
  for select to authenticated using ((select public.current_student_id()) is not null);
create policy "admin write" on public.cycles
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create trigger set_authorship
  before insert or update on public.cycles
  for each row execute function public.set_authorship();
create trigger write_audit_log
  after insert or update or delete on public.cycles
  for each row execute function public.write_audit_log();
