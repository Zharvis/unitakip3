-- ─────────────────────────────────────────────────────────────
-- Roll calls (docs/CONTEXT.md, "Roll call" and "Roll call mark"; spec #102).
--
-- A Roll call is started by hand under a Roll call title, for a fixed set of students, marked
-- per tap, and saved. Staff read and write everything here; Student accounts and pending users
-- see nothing (no policy lets them).
--
-- 1. roll_calls: the title, the status (open, then saved for good), who started and saved it and
--    when, and how its students were chosen (`scope_kind`, plus the Group, Club or Location name
--    as a value: it may be renamed or deleted later, and Attendance keeps no key into Schedules'
--    Locations, ADR 0003).
-- 2. roll_call_students: one row per student in a Roll call, unique per pair. No mark is
--    unmarked, a state of its own. The note is short. marked_by / marked_at are the last change
--    to the mark or the note, set by a trigger from auth.uid(): a client can't fake them. The
--    row also holds the Block the board gave the student when they were added, as values, so
--    later schedule changes don't rewrite it (filled by the app from Schedules' board read).
--    Deleting a Student removes their rows (cascade); a used title or mark can't be deleted
--    (`on delete restrict`, the error lists.ts maps to attendance.errors.inUse).
-- 3. start_roll_call(): the Roll call and its rows in one transaction, active students only.
-- 4. Only active Students are added, and a retired mark can't be given (it stays on old rows).
-- 5. roll_call_summaries: each Roll call with its title, its starter's name and its counts (per
--    mark, unmarked, total), for the overview, Home and History. Runs as the caller (RLS).
-- 6. History, under the Roll calls kind. A Roll call logs its start (insert), its save (the update
--    to saved, with the counts at save in new_data), any later change, and its delete. Its student
--    rows log nothing while it is open, and one entry per insert, update or delete once it is
--    saved; deleting a Roll call cascades over its rows without logging them. Deleting a Student
--    logs the removal of their rows from saved Roll calls, attributed to whoever deleted them.
-- ─────────────────────────────────────────────────────────────

-- 1. Roll calls.
create table public.roll_calls (
  id           bigint primary key generated always as identity,
  title_id     bigint not null references public.roll_call_titles (id) on delete restrict,
  status       text not null default 'open' check (status in ('open', 'saved')),
  scope_kind   text not null default 'selection'
               check (scope_kind in ('everyone', 'group', 'club', 'location', 'selection')),
  scope_label  text,
  started_at   timestamptz not null default now(),
  started_by   uuid references public.profiles (id) on delete set null,
  saved_at     timestamptz,
  saved_by     uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles (id) on delete set null,
  updated_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now()
);

create index roll_calls_overview_idx on public.roll_calls (status, started_at desc);
create index roll_calls_title_idx on public.roll_calls (title_id);

comment on table public.roll_calls is
  'Attendance: a check of who is there, started by hand under a title, open until saved.';
comment on column public.roll_calls.scope_label is
  'The name of the Group, Club or Location the students were chosen by, as a value; null for everyone or a selection.';

-- 2. Its students.
create table public.roll_call_students (
  id                   bigint primary key generated always as identity,
  roll_call_id         bigint not null references public.roll_calls (id) on delete cascade,
  student_id           bigint not null references public.students (id) on delete cascade,
  mark_id              bigint references public.roll_call_marks (id) on delete restrict,
  note                 text check (char_length(note) <= 200),
  marked_by            uuid references public.profiles (id) on delete set null,
  marked_at            timestamptz,
  block_label          text,
  block_source         text,
  block_detail         text,
  block_location_name  text,
  block_location_color text,
  unique (roll_call_id, student_id)
);

create index roll_call_students_student_idx on public.roll_call_students (student_id);
create index roll_call_students_mark_idx on public.roll_call_students (mark_id);

comment on table public.roll_call_students is
  'Attendance: one student in a Roll call. No mark is unmarked. block_* is the board''s Block when the student was added.';

-- Access: staff only.
alter table public.roll_calls enable row level security;
alter table public.roll_call_students enable row level security;

revoke all on public.roll_calls, public.roll_call_students from anon, authenticated;
grant select, insert, update, delete on public.roll_calls, public.roll_call_students to authenticated;

create policy "staff all" on public.roll_calls
  for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy "staff all" on public.roll_call_students
  for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

-- Who started and saved a Roll call, and when, come from the database. Saving is for good.
create function public.roll_call_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'open';
    new.started_by := auth.uid();
    new.started_at := now();
    new.saved_by := null;
    new.saved_at := null;
    return new;
  end if;

  new.started_by := old.started_by;
  new.started_at := old.started_at;
  if old.status = 'saved' and new.status <> 'saved' then
    raise exception 'A saved Roll call can''t be reopened.' using errcode = 'invalid_parameter_value';
  end if;
  if old.status = 'open' and new.status = 'saved' then
    new.saved_by := auth.uid();
    new.saved_at := now();
  else
    new.saved_by := old.saved_by;
    new.saved_at := old.saved_at;
  end if;
  return new;
end;
$$;

revoke execute on function public.roll_call_lifecycle() from public, anon, authenticated;

create trigger roll_call_lifecycle before insert or update on public.roll_calls
  for each row execute function public.roll_call_lifecycle();
create trigger set_authorship before insert or update on public.roll_calls
  for each row execute function public.set_authorship();

-- 4. A row's student and Roll call are fixed; only active Students are added; a retired mark
--    can't be given. marked_by / marked_at follow the mark and the note (see above).
create function public.roll_call_student_marking()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.students where id = new.student_id and is_active) then
      -- An unknown id is left to the foreign key.
      if exists (select 1 from public.students where id = new.student_id) then
        raise exception 'Only active Students can be added to a Roll call.' using errcode = 'invalid_parameter_value';
      end if;
    end if;
  else
    new.roll_call_id := old.roll_call_id;
    new.student_id := old.student_id;
  end if;

  if new.mark_id is not null
     and (tg_op = 'INSERT' or new.mark_id is distinct from old.mark_id)
     and exists (select 1 from public.roll_call_marks where id = new.mark_id and retired_at is not null) then
    raise exception 'A retired Roll call mark can''t be given.' using errcode = 'invalid_parameter_value';
  end if;

  if tg_op = 'INSERT' then
    if new.mark_id is null and new.note is null then
      new.marked_by := null;
      new.marked_at := null;
    else
      new.marked_by := auth.uid();
      new.marked_at := now();
    end if;
  elsif new.mark_id is distinct from old.mark_id or new.note is distinct from old.note then
    new.marked_by := auth.uid();
    new.marked_at := now();
  else
    new.marked_by := old.marked_by;
    new.marked_at := old.marked_at;
  end if;
  return new;
end;
$$;

revoke execute on function public.roll_call_student_marking() from public, anon, authenticated;

create trigger roll_call_student_marking before insert or update on public.roll_call_students
  for each row execute function public.roll_call_student_marking();

-- 3. Starting. `p_students` is a JSON array of rows, one per student:
--      {"student_id": 1, "block_label": "…", "block_source": "…", "block_detail": "…",
--       "block_location_name": "…", "block_location_color": "#…"}
--    where everything but student_id may be left out. Inactive Students are left out, a repeated
--    student counts once. Returns the new Roll call's id. Runs as the caller (RLS applies).
--
-- Errors: insufficient_privilege (not staff), invalid_parameter_value (no such title, or it is
-- retired), no_data_found (no active student given), foreign_key_violation (an unknown student),
-- check_violation (an unknown scope kind). Any error changes nothing.
create function public.start_roll_call(p_title_id bigint, p_scope_kind text, p_scope_label text, p_students jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id   bigint;
  v_rows jsonb;
begin
  if not public.is_staff() then
    raise exception 'Only staff can start a Roll call.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.roll_call_titles where id = p_title_id and retired_at is null) then
    raise exception 'No active Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;

  -- Each student once, inactive ones left out. An unknown id stays in, for the foreign key.
  select jsonb_agg(r.row) into v_rows
  from (
    select distinct on ((e ->> 'student_id')::bigint) e as row
    from jsonb_array_elements(coalesce(p_students, '[]')) e
    where not exists (select 1 from public.students s where s.id = (e ->> 'student_id')::bigint and not s.is_active)
    order by (e ->> 'student_id')::bigint
  ) r;
  if v_rows is null then
    raise exception 'A Roll call needs at least one active student.' using errcode = 'no_data_found';
  end if;

  insert into public.roll_calls (title_id, scope_kind, scope_label)
  values (p_title_id, p_scope_kind, nullif(btrim(p_scope_label), ''))
  returning id into v_id;

  insert into public.roll_call_students
    (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color)
  select v_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

revoke execute on function public.start_roll_call(bigint, text, text, jsonb) from public, anon;
grant execute on function public.start_roll_call(bigint, text, text, jsonb) to authenticated;

-- 5. The overview's rows. `counts` maps each mark id (as text) that has a count to it.
create view public.roll_call_summaries with (security_invoker = true) as
select
  rc.id,
  rc.title_id,
  t.name as title,
  rc.status,
  rc.scope_kind,
  rc.scope_label,
  rc.started_at,
  rc.started_by,
  p.full_name as started_by_name,
  rc.saved_at,
  c.total,
  c.unmarked,
  c.counts
from public.roll_calls rc
join public.roll_call_titles t on t.id = rc.title_id
left join public.profiles p on p.id = rc.started_by
cross join lateral (
  select
    count(*) as total,
    count(*) filter (where s.mark_id is null) as unmarked,
    coalesce((
      select jsonb_object_agg(m.mark_id::text, m.n)
      from (
        select mark_id, count(*) as n from public.roll_call_students
        where roll_call_id = rc.id and mark_id is not null group by mark_id
      ) m
    ), '{}'::jsonb) as counts
  from public.roll_call_students s
  where s.roll_call_id = rc.id
) c;

revoke all on public.roll_call_summaries from anon, authenticated;
grant select on public.roll_call_summaries to authenticated;

-- 6. History. The snapshots live in the schema the API doesn't expose (see audit_students).
create function audit.roll_call_data(p_roll_call public.roll_calls)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('id', p_roll_call.id, 'title_id', p_roll_call.title_id, 'status', p_roll_call.status,
    'scope_kind', p_roll_call.scope_kind, 'scope_label', p_roll_call.scope_label,
    'started_at', p_roll_call.started_at, 'started_by', p_roll_call.started_by,
    'saved_at', p_roll_call.saved_at, 'saved_by', p_roll_call.saved_by)
$$;

create function audit.roll_call_student_data(p_row public.roll_call_students)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('id', p_row.id, 'roll_call_id', p_row.roll_call_id, 'student_id', p_row.student_id,
    'mark_id', p_row.mark_id, 'note', p_row.note)
$$;

revoke execute on function audit.roll_call_data(public.roll_calls) from public, anon, authenticated;
revoke execute on function audit.roll_call_student_data(public.roll_call_students) from public, anon, authenticated;

create function public.write_roll_call_audit()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_old   jsonb;
  v_new   jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := audit.roll_call_data(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := audit.roll_call_data(new);
  end if;
  if tg_op = 'UPDATE' then
    -- While open, only the start and the save are History.
    if v_old = v_new or new.status = 'open' then
      return null;
    end if;
    if old.status = 'open' then
      v_new := v_new || (select jsonb_build_object('counts', s.counts, 'unmarked', s.unmarked, 'total', s.total)
                         from public.roll_call_summaries s where s.id = new.id);
    end if;
  end if;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values ('roll_calls', (coalesce(v_new, v_old) ->> 'id')::bigint, lower(tg_op), v_actor,
    (select p.email from public.profiles p where p.id = v_actor), v_old, v_new);
  return null;
end;
$$;

create function public.write_roll_call_student_audit()
returns trigger
language plpgsql
security definer   -- staff have no insert rights on audit_log; only triggers write to it
set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_status text;
  v_old    jsonb;
  v_new    jsonb;
begin
  -- Gone: the Roll call is being deleted, and this is its cascade. Open: not History yet.
  select status into v_status from public.roll_calls
  where id = case when tg_op = 'DELETE' then old.roll_call_id else new.roll_call_id end;
  if v_status is distinct from 'saved' then
    return null;
  end if;

  if tg_op in ('UPDATE', 'DELETE') then
    v_old := audit.roll_call_student_data(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := audit.roll_call_student_data(new);
  end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;

  insert into public.audit_log (table_name, row_id, action, actor_id, actor_email, old_data, new_data)
  values ('roll_call_students', (coalesce(v_new, v_old) ->> 'id')::bigint, lower(tg_op), v_actor,
    (select p.email from public.profiles p where p.id = v_actor), v_old, v_new);
  return null;
end;
$$;

revoke execute on function public.write_roll_call_audit() from public, anon, authenticated;
revoke execute on function public.write_roll_call_student_audit() from public, anon, authenticated;

create trigger write_roll_call_audit after insert or update or delete on public.roll_calls
  for each row execute function public.write_roll_call_audit();
create trigger write_roll_call_student_audit after insert or update or delete on public.roll_call_students
  for each row execute function public.write_roll_call_student_audit();
