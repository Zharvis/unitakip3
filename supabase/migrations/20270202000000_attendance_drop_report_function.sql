-- ─────────────────────────────────────────────────────────────
-- The Attendance Report loads once (#252): the app reads the saved Roll calls' cells through its
-- one shared cell fetch and counts rows, unmarked and per-mark counts from those same cells, so
-- attendance_report() has no caller left.
--
-- Its is_staff() guard moves to the app: the Report read returns an empty Report when the caller
-- can't read attendance_settings (staff only under RLS).
-- ─────────────────────────────────────────────────────────────

drop function public.attendance_report(timestamptz, timestamptz, bigint, bigint);
