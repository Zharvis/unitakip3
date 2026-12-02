-- ─────────────────────────────────────────────────────────────
-- Roll call takers read Roll calls (docs/CONTEXT.md, "Roll call taker"; ADR 0008; #177).
--
-- A Roll call taker (is_roll_call_taker(): a Student account holding the grant, linked to an
-- active Student) reads the open Roll calls, anyone's, and nothing else of Attendance. Staff
-- keep everything. Writing stays staff-only here.
--
-- 1. can_take_roll_calls(): staff, or a Roll call taker. The check for whoever may use Roll calls.
-- 2. taker_may_read_roll_call(): which Roll calls a taker reads, from a Roll call's own columns
--    (open ones). The one place that rule lives: the policies and can_read_roll_call() use it.
--    can_read_roll_call(): whether the caller may read one Roll call (staff: any).
-- 3. RLS: takers read those Roll calls and their students' rows; and the titles and marks.
-- 4. Blocks never reach a taker: no client may select a row's block_* columns any more (column
--    privileges, so it holds whatever rows RLS lets through). Staff read them through
--    roll_call_blocks(), which returns rows to staff only.
-- 5. roll_call_roster(): the names, active state and Group of the students in a Roll call the
--    caller may read. Takers can't read the students tables (RLS stays as narrow as before), so
--    the Roll call page reads its students' names here, staff too.
-- 6. roll_call_groups(): every Group and Club by name and colour, for whoever can take Roll calls.
-- 7. attendance_report() answers staff only, whatever Roll calls RLS lets a caller read.
-- ─────────────────────────────────────────────────────────────

-- 1.
create function public.can_take_roll_calls()
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_staff() or public.is_roll_call_taker();
$$;

revoke execute on function public.can_take_roll_calls() from public, anon;
grant execute on function public.can_take_roll_calls() to authenticated;

-- 2. The columns are those a later rule may need (who started it, and when).
create function public.taker_may_read_roll_call(p_status text, p_started_by uuid, p_started_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_status = 'open';
$$;

revoke execute on function public.taker_may_read_roll_call(text, uuid, timestamptz) from public, anon;
grant execute on function public.taker_may_read_roll_call(text, uuid, timestamptz) to authenticated;

create function public.can_read_roll_call(p_roll_call_id bigint)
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
           or (public.is_roll_call_taker() and public.taker_may_read_roll_call(rc.status, rc.started_by, rc.started_at)))
  );
$$;

revoke execute on function public.can_read_roll_call(bigint) from public, anon;
grant execute on function public.can_read_roll_call(bigint) to authenticated;

-- 3.
create policy "taker read" on public.roll_calls
  for select to authenticated
  using ((select public.is_roll_call_taker()) and public.taker_may_read_roll_call(status, started_by, started_at));

-- The Roll call's own policies decide: a row is readable with its Roll call.
create policy "taker read" on public.roll_call_students
  for select to authenticated
  using ((select public.is_roll_call_taker()) and exists (select 1 from public.roll_calls rc where rc.id = roll_call_id));

create policy "taker read" on public.roll_call_titles
  for select to authenticated using ((select public.is_roll_call_taker()));
create policy "taker read" on public.roll_call_marks
  for select to authenticated using ((select public.is_roll_call_taker()));

-- 4. Every column but the Block snapshot stays selectable (insert and update are unchanged).
revoke select on public.roll_call_students from authenticated;
grant select (id, roll_call_id, student_id, mark_id, note, marked_by, marked_at) on public.roll_call_students to authenticated;

-- Filtered by Roll call, by student, or both; staff only.
create function public.roll_call_blocks(p_roll_call_id bigint default null, p_student_id bigint default null)
returns table (
  roll_call_id bigint,
  student_id bigint,
  block_label text,
  block_source text,
  block_detail text,
  block_location_name text,
  block_location_color text
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.roll_call_id, s.student_id, s.block_label, s.block_source, s.block_detail, s.block_location_name, s.block_location_color
  from public.roll_call_students s
  where public.is_staff()
    and (p_roll_call_id is null or s.roll_call_id = p_roll_call_id)
    and (p_student_id is null or s.student_id = p_student_id);
$$;

revoke execute on function public.roll_call_blocks(bigint, bigint) from public, anon;
grant execute on function public.roll_call_blocks(bigint, bigint) to authenticated;

-- 5. group_id is the student's Group (kind group; Clubs don't count), null for none.
create function public.roll_call_roster(p_roll_call_id bigint)
returns table (student_id bigint, first_name text, last_name text, is_active boolean, group_id bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select st.id, st.first_name, st.last_name, st.is_active,
    (select gm.group_id from public.group_members gm where gm.student_id = st.id and gm.group_kind = 'group' limit 1)
  from public.roll_call_students s
  join public.students st on st.id = s.student_id
  where s.roll_call_id = p_roll_call_id
    and public.can_read_roll_call(p_roll_call_id);
$$;

revoke execute on function public.roll_call_roster(bigint) from public, anon;
grant execute on function public.roll_call_roster(bigint) to authenticated;

-- 6.
create function public.roll_call_groups()
returns table (id bigint, name text, color text, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, g.name, g.color, g.kind::text
  from public.groups g
  where public.can_take_roll_calls();
$$;

revoke execute on function public.roll_call_groups() from public, anon;
grant execute on function public.roll_call_groups() to authenticated;

-- 7. Same as before, plus the staff check.
create or replace function public.attendance_report(
  p_from timestamptz,
  p_until timestamptz,
  p_title_id bigint default null,
  p_group_id bigint default null
)
returns table (
  student_id bigint,
  first_name text,
  last_name text,
  is_active boolean,
  roll_calls integer,
  unmarked integer,
  counts jsonb
)
language sql
stable
set search_path = ''
as $$
  with counted as (
    select s.student_id, s.mark_id, count(*)::integer as n
    from public.roll_call_students s
    join public.roll_calls rc on rc.id = s.roll_call_id
    where (select public.is_staff())
      and rc.status = 'saved'
      and rc.started_at >= p_from
      and rc.started_at < p_until
      and (p_title_id is null or rc.title_id = p_title_id)
      and (p_group_id is null or exists (
        select 1 from public.group_members gm where gm.group_id = p_group_id and gm.student_id = s.student_id
      ))
    group by s.student_id, s.mark_id
  )
  select
    st.id,
    st.first_name,
    st.last_name,
    st.is_active,
    sum(c.n)::integer,
    coalesce(sum(c.n) filter (where c.mark_id is null), 0)::integer,
    coalesce(jsonb_object_agg(c.mark_id::text, c.n) filter (where c.mark_id is not null), '{}'::jsonb)
  from counted c
  join public.students st on st.id = c.student_id
  group by st.id, st.first_name, st.last_name, st.is_active
$$;
