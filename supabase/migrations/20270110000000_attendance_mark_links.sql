-- ─────────────────────────────────────────────────────────────
-- Prefilled marks from Exceptions at linked Locations (docs/CONTEXT.md, "Prefilled mark" and
-- "Mark link"; ADR 0009; issue #189).
--
-- 1. roll_call_mark_locations: the Mark links. Admins tie Locations to a Roll call mark; one mark
--    may have several Locations, a Location at most one mark (unique). The link is Attendance's
--    (ADR 0003): Schedules knows nothing about it. Deleting the Location or the mark removes its
--    links (cascade). Staff read, admins write, History logs every change (write_audit_log).
-- 2. roll_call_students gains the Block's Location id (block_location_id, a value like the rest
--    of the snapshot, so no foreign key) and mark_prefilled: whether the current mark is a
--    Prefilled mark. A client can't set it; it is readable like the mark (takers too).
-- 3. roll_call_student_marking(): when a write stores a row's Block (on insert, or the server's
--    store_roll_call_blocks() into a row with none) and the row has no mark, an Exception Block at
--    a Location linked to an active mark gives the row that mark. It records no person (marked_by
--    null), only when. It is set once: later changes to the Exception or the link never reach it.
--    Changing the mark makes it the staff member's own (mark_prefilled false, marked_by set).
-- 4. start_roll_call(), set_roll_call_students() and store_roll_call_blocks() store the Location
--    id with the rest of the Block, as in 20270106000000.
-- 5. History: a student row's entry says when its mark is a Prefilled mark.
-- ─────────────────────────────────────────────────────────────

-- 1.
create table public.roll_call_mark_locations (
  id          bigint primary key generated always as identity,
  mark_id     bigint not null references public.roll_call_marks (id) on delete cascade,
  location_id bigint not null unique references public.locations (id) on delete cascade,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null
);

create index roll_call_mark_locations_mark_idx on public.roll_call_mark_locations (mark_id);

comment on table public.roll_call_mark_locations is
  'Attendance: a Mark link. A student added to a Roll call while at an Exception at this Location gets this mark.';

alter table public.roll_call_mark_locations enable row level security;

revoke all on public.roll_call_mark_locations from anon, authenticated;
grant select, insert, update, delete on public.roll_call_mark_locations to authenticated;

create policy "staff read" on public.roll_call_mark_locations
  for select to authenticated using ((select public.is_staff()));
create policy "admin write" on public.roll_call_mark_locations
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create trigger set_authorship
  before insert or update on public.roll_call_mark_locations
  for each row execute function public.set_authorship();
create trigger write_audit_log
  after insert or update or delete on public.roll_call_mark_locations
  for each row execute function public.write_audit_log();

-- Sets the Locations of one mark to exactly p_location_ids. A Location linked to another mark is
-- refused (unique_violation) and nothing changes. Admins only (RLS: the caller's rights apply).
create function public.set_roll_call_mark_locations(p_mark_id bigint, p_location_ids bigint[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can link Locations to a Roll call mark.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.roll_call_marks where id = p_mark_id) then
    raise exception 'No Roll call mark with this id.' using errcode = 'invalid_parameter_value';
  end if;

  delete from public.roll_call_mark_locations
  where mark_id = p_mark_id and not (location_id = any (coalesce(p_location_ids, '{}')));

  insert into public.roll_call_mark_locations (mark_id, location_id)
  select p_mark_id, l from unnest(coalesce(p_location_ids, '{}')) as l
  where not exists (select 1 from public.roll_call_mark_locations m where m.mark_id = p_mark_id and m.location_id = l);
end;
$$;

revoke execute on function public.set_roll_call_mark_locations(bigint, bigint[]) from public, anon;
grant execute on function public.set_roll_call_mark_locations(bigint, bigint[]) to authenticated;

-- The mark a Block prefills: an Exception's, at a Location linked to an active mark; else null.
-- Security definer: whoever stores the Block needn't read the links. The trigger runs as the
-- caller, so whoever writes a row (staff, a taker, the service role) must be able to call it; it
-- tells no more than which mark a Location is linked to.
create function public.roll_call_prefill_mark(p_block_source text, p_location_id bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.roll_call_mark_locations l
  join public.roll_call_marks m on m.id = l.mark_id
  where p_block_source = 'exception'
    and l.location_id = p_location_id
    and m.retired_at is null;
$$;

revoke execute on function public.roll_call_prefill_mark(text, bigint) from public, anon;
grant execute on function public.roll_call_prefill_mark(text, bigint) to authenticated, service_role;

-- 2.
alter table public.roll_call_students
  add column block_location_id bigint,
  add column mark_prefilled boolean not null default false;

comment on column public.roll_call_students.block_location_id is
  'The Location id of the Block when the student was added, as a value (no foreign key).';
comment on column public.roll_call_students.mark_prefilled is
  'Whether the mark is a Prefilled mark: given by the schedule (an Exception at a linked Location), not a person.';

-- The Block stays staff-only (roll_call_blocks()); whether the mark was prefilled is readable.
grant select (mark_prefilled) on public.roll_call_students to authenticated;

-- 3. As in 20270106000000, plus the Location id in the Block and the Prefilled mark.
create or replace function public.roll_call_student_marking()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Whether this write stores the row's Block: an insert, or the server filling a row with none.
  v_storing boolean := tg_op = 'INSERT';
  v_prefill bigint;
begin
  if tg_op = 'INSERT' then
    -- An unknown id (null) is left to the foreign key.
    if public.student_is_active(new.student_id) = false then
      raise exception 'Only active Students can be added to a Roll call.' using errcode = 'invalid_parameter_value';
    end if;
    if public.is_roll_call_taker() then
      new.block_label := null;
      new.block_source := null;
      new.block_detail := null;
      new.block_location_name := null;
      new.block_location_color := null;
      new.block_location_id := null;
    end if;
    new.mark_prefilled := false;
  else
    new.roll_call_id := old.roll_call_id;
    new.student_id := old.student_id;
    v_storing := current_user = 'service_role' and old.block_label is null and old.block_source is null;
    if not v_storing then
      new.block_label := old.block_label;
      new.block_source := old.block_source;
      new.block_detail := old.block_detail;
      new.block_location_name := old.block_location_name;
      new.block_location_color := old.block_location_color;
      new.block_location_id := old.block_location_id;
    end if;
    -- Still the schedule's mark until someone changes it.
    new.mark_prefilled := old.mark_prefilled and new.mark_id is not distinct from old.mark_id;
  end if;

  -- A Prefilled mark: the Block this write stores decides, once, for a row with no mark.
  if v_storing and new.mark_id is null then
    v_prefill := public.roll_call_prefill_mark(new.block_source, new.block_location_id);
    if v_prefill is not null then
      new.mark_id := v_prefill;
      new.mark_prefilled := true;
    end if;
  end if;

  if new.mark_id is not null
     and (tg_op = 'INSERT' or new.mark_id is distinct from old.mark_id)
     and exists (select 1 from public.roll_call_marks where id = new.mark_id and retired_at is not null) then
    raise exception 'A retired Roll call mark can''t be given.' using errcode = 'invalid_parameter_value';
  end if;

  if new.mark_prefilled and (tg_op = 'INSERT' or not old.mark_prefilled) then
    -- Given by the schedule: no person.
    new.marked_by := null;
    new.marked_at := now();
  elsif tg_op = 'INSERT' then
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

-- 4. As in 20270106000000, with block_location_id.
create or replace function public.start_roll_call(p_title_id bigint, p_scope_kind text, p_scope_label text, p_students jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id   bigint;
  v_rows jsonb := public.roll_call_new_rows(p_scope_kind, p_students);
begin
  if p_title_id is not null
     and not exists (select 1 from public.roll_call_titles where id = p_title_id and retired_at is null) then
    raise exception 'No active Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.roll_calls (title_id, scope_kind, scope_label)
  values (p_title_id, p_scope_kind, nullif(btrim(p_scope_label), ''))
  returning id into v_id;

  insert into public.roll_call_students
    (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
  select v_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

create or replace function public.set_roll_call_students(
  p_roll_call_id bigint,
  p_scope_kind text,
  p_scope_label text,
  p_students jsonb
)
returns bigint[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows  jsonb := public.roll_call_new_rows(p_scope_kind, p_students);
  v_added bigint[];
begin
  if not public.can_use_roll_call(p_roll_call_id) then
    raise exception 'No Roll call with this id.' using errcode = 'invalid_parameter_value';
  end if;

  update public.roll_calls
  set scope_kind = p_scope_kind,
      scope_label = nullif(btrim(p_scope_label), '')
  where id = p_roll_call_id;

  delete from public.roll_call_students
  where roll_call_id = p_roll_call_id
    and student_id not in (
      select r.student_id from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
    );

  with added as (
    insert into public.roll_call_students
      (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color, block_location_id)
    select p_roll_call_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color, r.block_location_id
    from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
    on conflict (roll_call_id, student_id) do nothing
    returning student_id
  )
  select coalesce(array_agg(student_id), '{}') into v_added from added;
  return v_added;
end;
$$;

create or replace function public.store_roll_call_blocks(p_roll_call_id bigint, p_students jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.roll_call_students s
  set block_label = r.block_label,
      block_source = r.block_source,
      block_detail = r.block_detail,
      block_location_name = r.block_location_name,
      block_location_color = r.block_location_color,
      block_location_id = r.block_location_id
  from jsonb_populate_recordset(null::public.roll_call_students, p_students) r
  where s.roll_call_id = p_roll_call_id
    and s.student_id = r.student_id
    and s.block_label is null
    and s.block_source is null;
$$;

-- 5. Only a Prefilled mark carries the key, so older entries read the same.
create or replace function audit.roll_call_student_data(p_row public.roll_call_students)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('id', p_row.id, 'roll_call_id', p_row.roll_call_id, 'student_id', p_row.student_id,
    'mark_id', p_row.mark_id, 'note', p_row.note)
    || case when p_row.mark_prefilled then jsonb_build_object('mark_prefilled', true) else '{}'::jsonb end
$$;
