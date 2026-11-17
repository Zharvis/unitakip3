-- Who changed what.
--
-- 1. `created_by` / `updated_by` / `updated_at` on exceptions and plan entries, so the answer to
--    "who added this?" sits on the row itself.
-- 2. `audit_log`: an append-only history of every insert, update and delete on those tables,
--    with before/after snapshots. It keeps entries for rows that have since been deleted.
--
-- Both are filled by triggers from auth.uid(). The app doesn't send them, and a client can't
-- fake them: the triggers overwrite whatever comes in.

-- ─────────────────────────────────────────────────────────────
-- Authorship columns
-- ─────────────────────────────────────────────────────────────
alter table public.student_exceptions
  add column created_by uuid references public.profiles (id) on delete set null,
  add column updated_by uuid references public.profiles (id) on delete set null,
  add column updated_at timestamptz not null default now();

alter table public.student_schedule_entries
  add column created_by uuid references public.profiles (id) on delete set null,
  add column updated_by uuid references public.profiles (id) on delete set null,
  add column updated_at timestamptz not null default now();

alter table public.group_schedule_entries
  add column created_by uuid references public.profiles (id) on delete set null,
  add column updated_by uuid references public.profiles (id) on delete set null,
  add column updated_at timestamptz not null default now();

-- Existing rows predate tracking: authors stay null, updated_at falls back to created_at.
update public.student_exceptions       set updated_at = created_at;
update public.student_schedule_entries set updated_at = created_at;
update public.group_schedule_entries   set updated_at = created_at;

create function public.set_authorship()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

create trigger set_authorship
  before insert or update on public.student_exceptions
  for each row execute function public.set_authorship();
create trigger set_authorship
  before insert or update on public.student_schedule_entries
  for each row execute function public.set_authorship();
create trigger set_authorship
  before insert or update on public.group_schedule_entries
  for each row execute function public.set_authorship();

-- ─────────────────────────────────────────────────────────────
-- Audit log
-- No foreign keys on purpose: history has to outlive both the changed row and the user.
-- `actor_email` is a snapshot so a deleted account still has a name in the log.
-- `actor_id` is null when the change came from outside a user session (SQL editor, service role).
-- ─────────────────────────────────────────────────────────────
create table public.audit_log (
  id           bigint primary key generated always as identity,
  table_name   text not null,
  row_id       bigint not null,
  action       text not null check (action in ('insert', 'update', 'delete')),
  actor_id     uuid,
  actor_email  text,
  changed_at   timestamptz not null default now(),
  old_data     jsonb,                     -- null on insert
  new_data     jsonb                      -- null on delete
);
create index audit_log_row_idx   on public.audit_log (table_name, row_id, changed_at desc);
create index audit_log_actor_idx on public.audit_log (actor_id, changed_at desc);

create function public.write_audit_log()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only this trigger writes to it
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_old   jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new   jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  -- Skip updates that changed nothing but the bookkeeping columns.
  if tg_op = 'UPDATE'
     and (v_old - 'updated_at' - 'updated_by') = (v_new - 'updated_at' - 'updated_by') then
    return null;
  end if;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values (
    tg_table_name,
    (coalesce(v_new, v_old) ->> 'id')::bigint,
    lower(tg_op),
    v_actor,
    (select p.email from public.profiles p where p.id = v_actor),
    v_old,
    v_new
  );
  return null;
end;
$$;

create trigger write_audit_log
  after insert or update or delete on public.student_exceptions
  for each row execute function public.write_audit_log();
create trigger write_audit_log
  after insert or update or delete on public.student_schedule_entries
  for each row execute function public.write_audit_log();
create trigger write_audit_log
  after insert or update or delete on public.group_schedule_entries
  for each row execute function public.write_audit_log();

-- Staff can read the history; nobody can edit or delete it through the API.
alter table public.audit_log enable row level security;
create policy "staff read" on public.audit_log
  for select to authenticated using ((select public.is_staff()));
revoke insert, update, delete, truncate on public.audit_log from anon, authenticated;
