-- ─────────────────────────────────────────────────────────────
-- The attendance report (spec #102, /attendance/report).
--
-- attendance_report(): one row per student who was in at least one counted Roll call, with how
-- many counted Roll calls they were in, how many of those left them unmarked, and their count per
-- mark. A Roll call counts when it is saved (open ones never do), it started in [p_from, p_until),
-- and it is under p_title_id when one is given. With p_group_id given, only that Group's or
-- Club's Members now are listed (membership as it is today, not at the Roll call). Inactive
-- Students are included; the app tags them.
--
-- Computed on read, nothing is stored. It runs as the caller, so RLS applies: staff see every
-- row, everyone else none. It is a function rather than a query from the app because a month of
-- Roll calls holds more student rows than one API response returns.
-- ─────────────────────────────────────────────────────────────

create function public.attendance_report(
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
    where rc.status = 'saved'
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

revoke execute on function public.attendance_report(timestamptz, timestamptz, bigint, bigint) from public, anon;
grant execute on function public.attendance_report(timestamptz, timestamptz, bigint, bigint) to authenticated;
