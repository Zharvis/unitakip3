-- ─────────────────────────────────────────────────────────────
-- What a Roll call taker can't reach (docs/CONTEXT.md, "Roll call taker"; ADR 0008), closing the
-- gaps the _read and _write migrations left.
--
-- 1. taker_may_use_roll_call(status, scope_kind) replaces taker_may_read_roll_call(): the Roll calls
--    a taker reads and changes are the open ones not scoped to a Location (a Location's scope and
--    roster tell who the board expects there). can_use_roll_call(id) replaces can_read_roll_call():
--    staff any, a taker those. The policies, the roster and save_roll_call() all use it.
-- 2. A taker starts and refilters Roll calls only through start_roll_call() and
--    set_roll_call_students(), now security definer with their checks in roll_call_new_rows();
--    their plain insert on roll_calls goes. A plain update by a taker can't change how a Roll
--    call's students were chosen (scope_kind, scope_label).
-- 3. A taker never writes a Block: their rows are inserted without one, whatever they send, by
--    any path. The server stores the board's Blocks for those rows afterwards with
--    store_roll_call_blocks(), which only the service role may call, and only into rows with none.
-- 4. student_is_active() answers only whoever can take Roll calls.
-- 5. student_group_id(): a student's Group, shared by the roster and the candidates.
-- ─────────────────────────────────────────────────────────────

-- 1.
drop policy "taker read" on public.roll_calls;
drop policy "taker insert" on public.roll_calls;
drop policy "taker update" on public.roll_calls;

create function public.taker_may_use_roll_call(p_status text, p_scope_kind text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_status = 'open' and p_scope_kind <> 'location';
$$;

comment on function public.taker_may_use_roll_call(text, text) is
  'Which Roll calls a Roll call taker reads and changes (never deletes), from the Roll call''s own columns.';

revoke execute on function public.taker_may_use_roll_call(text, text) from public, anon;
grant execute on function public.taker_may_use_roll_call(text, text) to authenticated;

create function public.can_use_roll_call(p_roll_call_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.roll_calls rc
    where rc.id = p_roll_call_id
      and (public.is_staff()
           or (public.is_roll_call_taker() and public.taker_may_use_roll_call(rc.status, rc.scope_kind)))
  );
$$;

revoke execute on function public.can_use_roll_call(bigint) from public, anon;
grant execute on function public.can_use_roll_call(bigint) to authenticated;

create policy "taker read" on public.roll_calls
  for select to authenticated
  using ((select public.is_roll_call_taker()) and public.taker_may_use_roll_call(status, scope_kind));

create policy "taker update" on public.roll_calls
  for update to authenticated
  using ((select public.is_roll_call_taker()) and public.taker_may_use_roll_call(status, scope_kind))
  with check ((select public.is_roll_call_taker()) and public.taker_may_use_roll_call(status, scope_kind));

-- 5. (before the reads below use it) Clubs don't count; null for none.
create function public.student_group_id(p_student_id bigint)
returns bigint
language sql
stable
set search_path = ''
as $$
  select gm.group_id from public.group_members gm where gm.student_id = p_student_id and gm.group_kind = 'group' limit 1;
$$;

revoke execute on function public.student_group_id(bigint) from public, anon, authenticated;

create or replace function public.roll_call_roster(p_roll_call_id bigint)
returns table (student_id bigint, first_name text, last_name text, is_active boolean, group_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select st.id, st.first_name, st.last_name, st.is_active, public.student_group_id(st.id)
  from public.roll_call_students s
  join public.students st on st.id = s.student_id
  where s.roll_call_id = p_roll_call_id
    and public.can_use_roll_call(p_roll_call_id);
$$;

create or replace function public.roll_call_candidates()
returns table (id bigint, first_name text, last_name text, group_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select st.id, st.first_name, st.last_name, public.student_group_id(st.id)
  from public.students st
  where st.is_active and public.can_take_roll_calls();
$$;

create or replace function public.save_roll_call(p_roll_call_id bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.roll_calls rc
  set status = 'saved'
  where rc.id = p_roll_call_id
    and rc.status = 'open'
    and public.can_use_roll_call(rc.id);
  return found;
end;
$$;

drop function public.can_read_roll_call(bigint);
drop function public.taker_may_read_roll_call(text, uuid, timestamptz);

-- 4. Called by the checks that run as the caller (roll_call_student_marking()) and the RPCs below.
create or replace function public.student_is_active(p_student_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.is_active from public.students s where s.id = p_student_id and public.can_take_roll_calls();
$$;

-- 2. The rows a start or a refilter puts in, from p_students: each student once (first occurrence
--    wins), inactive ones left out, an unknown id kept for the foreign key. Refuses whoever can't
--    take Roll calls, and the Location scope to anyone but staff. Only the RPCs below call it.
create function public.roll_call_new_rows(p_scope_kind text, p_students jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not public.can_take_roll_calls() then
    raise exception 'Only staff and Roll call takers can take Roll calls.' using errcode = 'insufficient_privilege';
  end if;
  if p_scope_kind = 'location' and not public.is_staff() then
    raise exception 'Only staff can choose students by Location.' using errcode = 'insufficient_privilege';
  end if;

  select jsonb_agg(r.row) into v_rows
  from (
    select distinct on ((t.e ->> 'student_id')::bigint) t.e as row
    from jsonb_array_elements(coalesce(p_students, '[]')) with ordinality as t(e, ord)
    where public.student_is_active((t.e ->> 'student_id')::bigint) is distinct from false
    order by (t.e ->> 'student_id')::bigint, t.ord
  ) r;
  if v_rows is null then
    raise exception 'A Roll call needs at least one active student.' using errcode = 'no_data_found';
  end if;
  return v_rows;
end;
$$;

revoke execute on function public.roll_call_new_rows(text, jsonb) from public, anon, authenticated;

-- Security definer: the checks above stand in for RLS. The triggers still record the caller.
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
    (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color)
  select v_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r;

  return v_id;
end;
$$;

-- Now returns the students it added (the server stores their Blocks for a taker, see 3).
drop function public.set_roll_call_students(bigint, text, text, jsonb);

create function public.set_roll_call_students(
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
      (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color)
    select p_roll_call_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color
    from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
    on conflict (roll_call_id, student_id) do nothing
    returning student_id
  )
  select coalesce(array_agg(student_id), '{}') into v_added from added;
  return v_added;
end;
$$;

revoke execute on function public.set_roll_call_students(bigint, text, text, jsonb) from public, anon;
grant execute on function public.set_roll_call_students(bigint, text, text, jsonb) to authenticated;

-- A plain update: the scope changes only through set_roll_call_students() (or as staff).
create function public.roll_call_scope_kept()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and not public.is_staff()
     and (new.scope_kind is distinct from old.scope_kind or new.scope_label is distinct from old.scope_label) then
    raise exception 'Only staff can change how a Roll call''s students were chosen.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

revoke execute on function public.roll_call_scope_kept() from public, anon, authenticated;

create trigger roll_call_scope_kept before update on public.roll_calls
  for each row execute function public.roll_call_scope_kept();

-- 3. As before (20270105000000), plus: a taker's row gets no Block on insert; after insert, only
--    the service role writes one, into a row that has none.
create or replace function public.roll_call_student_marking()
returns trigger
language plpgsql
set search_path = ''
as $$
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
    end if;
  else
    new.roll_call_id := old.roll_call_id;
    new.student_id := old.student_id;
    if not (current_user = 'service_role' and old.block_label is null and old.block_source is null) then
      new.block_label := old.block_label;
      new.block_source := old.block_source;
      new.block_detail := old.block_detail;
      new.block_location_name := old.block_location_name;
      new.block_location_color := old.block_location_color;
    end if;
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

-- The server's half of a taker's new rows: the Blocks it read from the board, by student, stored
-- into the rows of p_roll_call_id that have none. Runs as the caller: the service role only.
create function public.store_roll_call_blocks(p_roll_call_id bigint, p_students jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.roll_call_students s
  set block_label = r.block_label,
      block_source = r.block_source,
      block_detail = r.block_detail,
      block_location_name = r.block_location_name,
      block_location_color = r.block_location_color
  from jsonb_populate_recordset(null::public.roll_call_students, p_students) r
  where s.roll_call_id = p_roll_call_id
    and s.student_id = r.student_id
    and s.block_label is null
    and s.block_source is null;
$$;

revoke execute on function public.store_roll_call_blocks(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.store_roll_call_blocks(bigint, jsonb) to service_role;
