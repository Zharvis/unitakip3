-- ─────────────────────────────────────────────────────────────
-- Attendance's managed lists (docs/CONTEXT.md, "Roll call title" and "Roll call mark"; spec #102).
--
-- The first tables of the Attendance Module (ADR 0003, ADR 0004): the Roll call titles a Roll
-- call is started under, and the Roll call marks staff give each student. Both are lists that
-- admins manage in Settings and staff read; Student accounts and pending users see nothing.
--
-- 1. roll_call_titles: a name and a place in the list. A title can be retired (hidden from the
--    pickers, kept for old Roll calls) and brought back.
-- 2. roll_call_marks: a name, a colour and a place in the list, retirable the same way. Present,
--    absent and excused are seeded with a fixed `key`: they can be renamed, recoloured and
--    reordered, never deleted or retired, and their key never changes.
-- 3. A used title or mark can't be deleted, only retired. The Roll call tables that use them
--    (a later migration) reference them `on delete restrict`, so the database refuses the delete.
-- 4. Admins reorder either list with move_roll_call_title() / move_roll_call_mark(), which swap an
--    entry with its neighbour, as move_season() does.
-- 5. Every change is audited (History: Attendance, "Roll call lists").
-- ─────────────────────────────────────────────────────────────

-- 1. Titles.
create table public.roll_call_titles (
  id          bigint primary key generated always as identity,
  name        text not null unique check (btrim(name) <> ''),
  position    integer not null default 0,
  retired_at  timestamptz,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

comment on table public.roll_call_titles is
  'Attendance: what a Roll call is called, picked from this list. Retired titles are hidden from the picker.';

-- 2. Marks.
create table public.roll_call_marks (
  id          bigint primary key generated always as identity,
  key         text unique check (key in ('present', 'absent', 'excused')),
  name        text not null unique check (btrim(name) <> ''),
  color       text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position    integer not null default 0,
  retired_at  timestamptz,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  constraint roll_call_marks_seeded_not_retired check (key is null or retired_at is null)
);

comment on table public.roll_call_marks is
  'Attendance: what staff record per student in a Roll call. Seeded marks (key set) can''t be deleted or retired.';
comment on column public.roll_call_marks.key is
  'Set for the three seeded marks (present, absent, excused), which always exist; null for added marks.';

insert into public.roll_call_marks (key, name, color, position) values
  ('present', 'Present', '#16a34a', 1),
  ('absent',  'Absent',  '#dc2626', 2),
  ('excused', 'Excused', '#d97706', 3);

-- The seeded marks keep their key and can't be deleted. (Retiring one is refused by the check.)
create function public.protect_seeded_roll_call_marks()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.key is not null then
      raise exception 'The % mark always exists and can''t be deleted.', old.name using errcode = 'check_violation';
    end if;
    return old;
  end if;
  if new.key is distinct from old.key then
    raise exception 'A Roll call mark''s key can''t be changed.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger roll_call_marks_protect before update or delete on public.roll_call_marks
  for each row execute function public.protect_seeded_roll_call_marks();

-- No one adds a seeded mark: only the migration above sets a key.
create function public.refuse_roll_call_mark_key()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key is not null then
    raise exception 'Only the seeded Roll call marks have a key.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger roll_call_marks_no_key before insert on public.roll_call_marks
  for each row execute function public.refuse_roll_call_mark_key();

-- Access: staff read, admins write.
alter table public.roll_call_titles enable row level security;
alter table public.roll_call_marks enable row level security;

revoke all on public.roll_call_titles, public.roll_call_marks from anon, authenticated;
grant select, insert, update, delete on public.roll_call_titles, public.roll_call_marks to authenticated;

create policy "staff read" on public.roll_call_titles
  for select to authenticated using ((select public.is_staff()));
create policy "admin write" on public.roll_call_titles
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "staff read" on public.roll_call_marks
  for select to authenticated using ((select public.is_staff()));
create policy "admin write" on public.roll_call_marks
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 4. Reordering. The list's current order (position, name, id) with the entry swapped with its
--    neighbour, written back as 1..n; only rows whose position changes are updated. Returns false
--    when the entry is already first (up) or last (down).
create function public.move_roll_call_title(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_pos int;
  v_other int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder Roll call titles.' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.roll_call_titles for update;
  select array_agg(id order by position, name, id) into v_ids from public.roll_call_titles;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;
  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  if v_other < 1 or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.roll_call_titles t
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where t.id = o.id and t.position is distinct from o.pos;

  return true;
end;
$$;

create function public.move_roll_call_mark(p_id bigint, p_up boolean)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_ids bigint[];
  v_pos int;
  v_other int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder Roll call marks.' using errcode = 'insufficient_privilege';
  end if;

  perform 1 from public.roll_call_marks for update;
  select array_agg(id order by position, name, id) into v_ids from public.roll_call_marks;

  v_pos := array_position(v_ids, p_id);
  if v_pos is null then
    raise exception 'No Roll call mark with this id.' using errcode = 'invalid_parameter_value';
  end if;
  v_other := case when p_up then v_pos - 1 else v_pos + 1 end;
  if v_other < 1 or v_other > cardinality(v_ids) then
    return false;
  end if;

  v_ids[v_pos] := v_ids[v_other];
  v_ids[v_other] := p_id;

  update public.roll_call_marks m
  set position = o.pos
  from unnest(v_ids) with ordinality as o (id, pos)
  where m.id = o.id and m.position is distinct from o.pos;

  return true;
end;
$$;

revoke execute on function public.move_roll_call_title(bigint, boolean) from public, anon;
grant execute on function public.move_roll_call_title(bigint, boolean) to authenticated;
revoke execute on function public.move_roll_call_mark(bigint, boolean) from public, anon;
grant execute on function public.move_roll_call_mark(bigint, boolean) to authenticated;

-- 5. Authorship and History.
create trigger set_authorship
  before insert or update on public.roll_call_titles
  for each row execute function public.set_authorship();
create trigger write_audit_log
  after insert or update or delete on public.roll_call_titles
  for each row execute function public.write_audit_log();

create trigger set_authorship
  before insert or update on public.roll_call_marks
  for each row execute function public.set_authorship();
create trigger write_audit_log
  after insert or update or delete on public.roll_call_marks
  for each row execute function public.write_audit_log();
