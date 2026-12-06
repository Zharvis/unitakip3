-- ─────────────────────────────────────────────────────────────
-- My attendance: a Student account's own attendance (docs/CONTEXT.md, "My attendance",
-- "Attendance rate", "Rate band"; ADR 0010, ADR 0012; #226).
--
-- Student accounts read no Roll call rows, Mark weights or Attendance settings through RLS, and
-- that stays so: two narrow `security definer` reads resolve the caller via current_student_id()
-- (null for staff, pending users, unlinked accounts and inactive Students, who get no rows), as
-- Duties' my_duties() does. Roll call takers get only their own rows here too.
--
-- 1. my_attendance(p_from): the caller's marked rows of saved Roll calls, newest first: Roll call
--    title, start time and the current mark (a corrected mark is simply the current one). Never
--    notes, who marked, the Prefilled flag, unmarked rows, open Roll calls or another student's
--    rows. With p_from, only Roll calls started from then on (Home's 4-week calendar); without it
--    (null, the default), the whole history (the My attendance page).
-- 2. my_attendance_rate(p_from, p_until): the two sides of the caller's Attendance rate over saved
--    Roll calls started in [p_from, p_until): the sum of the current Mark weights of their counted
--    marks and how many there are, Not counted marks and unmarked rows left out of both (ADR 0010).
--    The app divides them with the staff Report's own rate function (rate.ts#rateOf), so both
--    agree to the last bit; weights themselves stay with staff (20270113000000). The Rate band
--    levels come along for banding the rate.
-- ─────────────────────────────────────────────────────────────

-- 1.
create function public.my_attendance(p_from timestamptz default null)
returns table (
  roll_call_id bigint,
  title        text,
  started_at   timestamptz,
  mark_id      bigint,
  mark_key     text,
  mark_name    text,
  mark_code    text,
  mark_color   text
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
    m.color as mark_color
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
  'Attendance: the signed-in active Student account''s own marked rows of saved Roll calls (title, start, current mark) started from p_from on (all when null), newest first; no notes, marker or Prefilled flag. Empty for anyone else.';

-- 2.
create function public.my_attendance_rate(p_from timestamptz, p_until timestamptz)
returns table (
  weight_sum  bigint,
  counted     integer,
  yellow_from smallint,
  green_from  smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.current_student_id() as student_id
  ),
  counted as (
    select m.weight
    from me
    join public.roll_call_students rcs
      on rcs.student_id = me.student_id
     and rcs.mark_id is not null
    join public.roll_calls rc
      on rc.id = rcs.roll_call_id
     and rc.status = 'saved'
     and rc.started_at >= p_from
     and rc.started_at < p_until
    join public.roll_call_marks m
      on m.id = rcs.mark_id
     and m.weight is not null
  )
  select
    coalesce(sum(c.weight), 0)::bigint as weight_sum,
    count(c.weight)::integer as counted,
    s.yellow_from,
    s.green_from
  from me
  join public.attendance_settings s on me.student_id is not null
  left join counted c on true
  group by s.yellow_from, s.green_from;
$$;

revoke execute on function public.my_attendance_rate(timestamptz, timestamptz) from public, anon;
grant execute on function public.my_attendance_rate(timestamptz, timestamptz) to authenticated;

comment on function public.my_attendance_rate(timestamptz, timestamptz) is
  'Attendance: the signed-in active Student account''s own Attendance rate parts (sum of current Mark weights of counted marks, their number; ADR 0010) over saved Roll calls started in [p_from, p_until), plus the Rate band levels. No row for anyone else.';
