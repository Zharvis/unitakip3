-- ─────────────────────────────────────────────────────────────
-- saved_mark_counts(p_from, p_until): how many Cells of each mark every saved Roll call started in
-- [p_from, p_until) has, for staff Home's Attendance rates (modules/attendance/home-rates.ts).
--
-- Home only needs the rates of whole days and of the week, so it no longer reads every Cell of
-- two weeks: one row per Roll call and mark (null for unmarked), with the Roll call's start and
-- the number of its Cells with that mark. That is the coarsest grain the app's rate module can
-- still count exactly as it counts Cells: which marks count and with which current Mark weight
-- (ADR 0010) stays there, not here, and the start stays an instant so placing a Roll call on its
-- facility-local day stays in the app too (lib/time.ts).
--
-- `security invoker`: RLS on roll_calls and roll_call_students still decides which rows are read.
-- Attendance rates are for staff only, and a Roll call taker can read some Roll calls (ADR 0008),
-- so anyone but staff gets no rows at all, as roll_call_mark_weights() does.
-- ─────────────────────────────────────────────────────────────

create function public.saved_mark_counts(p_from timestamptz, p_until timestamptz)
returns table (
  roll_call_id bigint,
  started_at   timestamptz,
  mark_id      bigint,
  cells        integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select rc.id as roll_call_id, rc.started_at, rcs.mark_id, count(*)::integer as cells
  from public.roll_calls rc
  join public.roll_call_students rcs on rcs.roll_call_id = rc.id
  where public.is_staff()
    and rc.status = 'saved'
    and rc.started_at >= p_from
    and rc.started_at < p_until
  group by rc.id, rcs.mark_id
  order by rc.started_at, rc.id, rcs.mark_id nulls first;
$$;

revoke execute on function public.saved_mark_counts(timestamptz, timestamptz) from public, anon;
grant execute on function public.saved_mark_counts(timestamptz, timestamptz) to authenticated;

comment on function public.saved_mark_counts(timestamptz, timestamptz) is
  'Attendance: per saved Roll call started in [p_from, p_until) and mark (null for unmarked), its start and how many of its Cells have that mark; staff Home''s rates are counted from these by the app''s rate module. No rows for anyone but staff (security invoker, so RLS applies as well).';
