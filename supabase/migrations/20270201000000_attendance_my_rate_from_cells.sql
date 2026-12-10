-- ─────────────────────────────────────────────────────────────
-- My attendance computes its Attendance rate in the app's one rate module (#251; ADR 0010):
-- the database hands over the caller's own cells with their current Mark weights, and the
-- module counts and divides exactly as it does for staff.
--
-- Student accounts still read no Roll call rows, Mark weights or Attendance settings through
-- RLS. Both functions stay `security definer` and resolve the caller via current_student_id()
-- (null for staff, pending users, unlinked accounts and inactive Students, who get no rows).
--
-- 1. my_attendance(p_from) gains `weight`: the current Mark weight of each of the caller's own
--    marks (null for Not counted). The return type changes, so it is dropped and recreated.
-- 2. my_attendance_rate(p_from, p_until) is replaced by my_rate_levels(): only the Rate band
--    levels, for an active, linked Student account, and no row for anyone else. "No row" is the
--    app's "not a Student account" signal.
-- ─────────────────────────────────────────────────────────────

-- 1.
drop function public.my_attendance(timestamptz);

create function public.my_attendance(p_from timestamptz default null)
returns table (
  roll_call_id bigint,
  title        text,
  started_at   timestamptz,
  mark_id      bigint,
  mark_key     text,
  mark_name    text,
  mark_code    text,
  mark_color   text,
  weight       smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.current_student_id() as student_id
  )
  select
    rc.id as roll_call_id,
    t.name as title,
    rc.started_at,
    m.id as mark_id,
    m.key as mark_key,
    m.name as mark_name,
    m.code as mark_code,
    m.color as mark_color,
    m.weight
  from me
  join public.roll_call_students rcs
    on me.student_id is not null
   and rcs.student_id = me.student_id
   and rcs.mark_id is not null
  join public.roll_calls rc
    on rc.id = rcs.roll_call_id
   and rc.status = 'saved'
   and (p_from is null or rc.started_at >= p_from)
  join public.roll_call_titles t
    on t.id = rc.title_id
  join public.roll_call_marks m
    on m.id = rcs.mark_id
  order by rc.started_at desc, rc.id desc;
$$;

revoke execute on function public.my_attendance(timestamptz) from public, anon;
grant execute on function public.my_attendance(timestamptz) to authenticated;

comment on function public.my_attendance(timestamptz) is
  'Attendance: the signed-in active Student account''s own marked rows of saved Roll calls (title, start, current mark and its current Mark weight) started from p_from on (all when null), newest first; no notes, marker or Prefilled flag. Empty for anyone else.';

-- 2.
drop function public.my_attendance_rate(timestamptz, timestamptz);

create function public.my_rate_levels()
returns table (
  yellow_from smallint,
  green_from  smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.yellow_from, s.green_from
  from public.attendance_settings s
  where public.current_student_id() is not null;
$$;

revoke execute on function public.my_rate_levels() from public, anon;
grant execute on function public.my_rate_levels() to authenticated;

comment on function public.my_rate_levels() is
  'Attendance: the Rate band levels for the signed-in active, linked Student account. No row for anyone else.';
