-- ─────────────────────────────────────────────────────────────
-- Roll call takers take Roll calls (docs/CONTEXT.md, "Roll call taker"; ADR 0008; #178).
--
-- A Roll call taker starts Roll calls, and marks, notes, adds and removes students in, titles and
-- saves the Roll calls they may read (taker_may_read_roll_call(): the open ones; the rule is the
-- same for reading and changing, so one function holds it). They never delete one, and they never
-- scope one to the students the board expects at a Location (that reads the board). Staff are
-- unchanged.
--
-- 1. RLS: takers insert Roll calls (not scoped by Location) and update the ones they may read;
--    insert, update and delete the rows of those. No delete on roll_calls.
-- 2. student_is_active(): whether a Student is active, for the checks below that ran as the
--    caller, who (as a taker) can't read the students table: null for an unknown id.
--    roll_call_student_marking() uses it to refuse inactive Students.
-- 3. start_roll_call() and set_roll_call_students() accept whoever can take Roll calls, and refuse
--    the Location scope to anyone but staff.
-- 4. save_roll_call(): saving as a command. A taker saving another User's open Roll call can't
--    read it once saved, so a plain update (whose new row must stay readable) would fail.
-- 5. roll_call_candidates(): every active Student by name and Group, and roll_call_groups() gains
--    each Group's and Club's active members, for the filter; staff and takers only. RLS on the
--    students, Groups and schedule tables stays as it was.
--
-- History needs nothing: its triggers record auth.uid(), the taker.
-- ─────────────────────────────────────────────────────────────

-- 1.
comment on function public.taker_may_read_roll_call(text, uuid, timestamptz) is
  'Which Roll calls a Roll call taker reads and changes (never deletes), from the Roll call''s own columns.';

create policy "taker insert" on public.roll_calls
  for insert to authenticated
  with check ((select public.is_roll_call_taker()) and scope_kind <> 'location');

create policy "taker update" on public.roll_calls
  for update to authenticated
  using ((select public.is_roll_call_taker()) and public.taker_may_read_roll_call(status, started_by, started_at))
  with check ((select public.is_roll_call_taker()) and public.taker_may_read_roll_call(status, started_by, started_at));

-- A row goes with its Roll call: the subquery sees only the Roll calls the taker may read.
create policy "taker insert" on public.roll_call_students
  for insert to authenticated
  with check ((select public.is_roll_call_taker()) and exists (select 1 from public.roll_calls rc where rc.id = roll_call_id));
create policy "taker update" on public.roll_call_students
  for update to authenticated
  using ((select public.is_roll_call_taker()) and exists (select 1 from public.roll_calls rc where rc.id = roll_call_id))
  with check ((select public.is_roll_call_taker()) and exists (select 1 from public.roll_calls rc where rc.id = roll_call_id));
create policy "taker delete" on public.roll_call_students
  for delete to authenticated
  using ((select public.is_roll_call_taker()) and exists (select 1 from public.roll_calls rc where rc.id = roll_call_id));

-- 2.
create function public.student_is_active(p_student_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.is_active from public.students s where s.id = p_student_id;
$$;

revoke execute on function public.student_is_active(bigint) from public, anon;
grant execute on function public.student_is_active(bigint) to authenticated;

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
  else
    new.roll_call_id := old.roll_call_id;
    new.student_id := old.student_id;
    new.block_label := old.block_label;
    new.block_source := old.block_source;
    new.block_detail := old.block_detail;
    new.block_location_name := old.block_location_name;
    new.block_location_color := old.block_location_color;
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

-- 3. As before, but for whoever can take Roll calls, the Location scope for staff only, and the
--    inactive check through student_is_active().
create or replace function public.start_roll_call(p_title_id bigint, p_scope_kind text, p_scope_label text, p_students jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id   bigint;
  v_rows jsonb;
begin
  if not public.can_take_roll_calls() then
    raise exception 'Only staff and Roll call takers can start a Roll call.' using errcode = 'insufficient_privilege';
  end if;
  if p_scope_kind = 'location' and not public.is_staff() then
    raise exception 'Only staff can choose students by Location.' using errcode = 'insufficient_privilege';
  end if;
  if p_title_id is not null
     and not exists (select 1 from public.roll_call_titles where id = p_title_id and retired_at is null) then
    raise exception 'No active Roll call title with this id.' using errcode = 'invalid_parameter_value';
  end if;

  -- Each student once (first occurrence wins), inactive ones left out. An unknown id stays in, for the foreign key.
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

create or replace function public.set_roll_call_students(
  p_roll_call_id bigint,
  p_scope_kind text,
  p_scope_label text,
  p_students jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rows jsonb;
begin
  if not public.can_take_roll_calls() then
    raise exception 'Only staff and Roll call takers can change a Roll call''s students.' using errcode = 'insufficient_privilege';
  end if;
  if p_scope_kind = 'location' and not public.is_staff() then
    raise exception 'Only staff can choose students by Location.' using errcode = 'insufficient_privilege';
  end if;
  -- RLS: a Roll call the caller can't read is no Roll call.
  if not exists (select 1 from public.roll_calls where id = p_roll_call_id) then
    raise exception 'No Roll call with this id.' using errcode = 'invalid_parameter_value';
  end if;

  -- Each student once (first occurrence wins), inactive ones left out. An unknown id stays in, for the foreign key.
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

  update public.roll_calls
  set scope_kind = p_scope_kind,
      scope_label = nullif(btrim(p_scope_label), '')
  where id = p_roll_call_id;

  delete from public.roll_call_students
  where roll_call_id = p_roll_call_id
    and student_id not in (
      select r.student_id from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
    );

  insert into public.roll_call_students
    (roll_call_id, student_id, block_label, block_source, block_detail, block_location_name, block_location_color)
  select p_roll_call_id, r.student_id, r.block_label, r.block_source, r.block_detail, r.block_location_name, r.block_location_color
  from jsonb_populate_recordset(null::public.roll_call_students, v_rows) r
  on conflict (roll_call_id, student_id) do nothing;
end;
$$;

-- 4. Saves an open Roll call the caller may change; false when there is none (unknown, saved, or
--    not theirs to change). Errors: check_violation (no title). Security definer for the reason
--    above; the triggers still record the caller as who saved it.
create function public.save_roll_call(p_roll_call_id bigint)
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
    and (public.is_staff()
         or (public.is_roll_call_taker() and public.taker_may_read_roll_call(rc.status, rc.started_by, rc.started_at)));
  return found;
end;
$$;

revoke execute on function public.save_roll_call(bigint) from public, anon;
grant execute on function public.save_roll_call(bigint) to authenticated;

-- 5.
create function public.roll_call_candidates()
returns table (id bigint, first_name text, last_name text, group_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select st.id, st.first_name, st.last_name,
    (select gm.group_id from public.group_members gm where gm.student_id = st.id and gm.group_kind = 'group' limit 1)
  from public.students st
  where st.is_active and public.can_take_roll_calls();
$$;

revoke execute on function public.roll_call_candidates() from public, anon;
grant execute on function public.roll_call_candidates() to authenticated;

drop function public.roll_call_groups();

create function public.roll_call_groups()
returns table (id bigint, name text, color text, kind text, member_ids bigint[])
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.name, g.color, g.kind::text,
    coalesce((
      select array_agg(gm.student_id order by gm.student_id)
      from public.group_members gm
      join public.students st on st.id = gm.student_id
      where gm.group_id = g.id and st.is_active
    ), '{}')
  from public.groups g
  where public.can_take_roll_calls();
$$;

revoke execute on function public.roll_call_groups() from public, anon;
grant execute on function public.roll_call_groups() to authenticated;
