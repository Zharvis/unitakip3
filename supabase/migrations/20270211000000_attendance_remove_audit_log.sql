-- ─────────────────────────────────────────────────────────────
-- Attendance: remove all audit triggers and audit helper functions.
-- ─────────────────────────────────────────────────────────────

drop trigger if exists write_roll_call_audit on public.roll_calls;
drop trigger if exists write_roll_call_student_audit on public.roll_call_students;
drop trigger if exists write_audit_log on public.roll_call_titles;
drop trigger if exists write_audit_log on public.roll_call_marks;
drop trigger if exists write_audit_log on public.roll_call_mark_locations;
drop trigger if exists write_audit_log on public.attendance_settings;

drop function if exists public.write_roll_call_audit();
drop function if exists public.write_roll_call_student_audit();
drop function if exists audit.roll_call_data(public.roll_calls);
drop function if exists audit.roll_call_student_data(public.roll_call_students);
