-- ─────────────────────────────────────────────────────────────
-- Mark weights stay with staff (docs/CONTEXT.md, "Mark weight" and "Roll call taker"; ADR 0010;
-- #193 story 33).
--
-- A Roll call taker reads the marks to mark with (20270104000000_attendance_roll_call_takers_read),
-- but never their weights. As for the Block snapshot there:
--
-- 1. No client may select roll_call_marks.weight any more (column privileges, so it holds whatever
--    rows RLS lets through). Insert and update are unchanged: admins still set weights.
-- 2. roll_call_mark_weights(): every mark's weight, to staff only (no rows for anyone else).
-- ─────────────────────────────────────────────────────────────

-- 1. Every column but the weight stays selectable.
revoke select on public.roll_call_marks from authenticated;
grant select (id, key, name, code, color, position, retired_at, created_at, created_by, updated_at, updated_by)
  on public.roll_call_marks to authenticated;

-- 2.
create function public.roll_call_mark_weights()
returns table (id bigint, weight smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.weight from public.roll_call_marks m where public.is_staff();
$$;

revoke execute on function public.roll_call_mark_weights() from public, anon;
grant execute on function public.roll_call_mark_weights() to authenticated;
