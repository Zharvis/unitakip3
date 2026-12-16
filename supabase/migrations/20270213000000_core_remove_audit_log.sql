-- ─────────────────────────────────────────────────────────────
-- Core: drop remaining audit triggers, audit functions, audit schema, and public.audit_log.
-- ─────────────────────────────────────────────────────────────

drop trigger if exists write_student_audit on public.students;
drop trigger if exists write_travel_time_audit_insert on public.students;
drop trigger if exists write_travel_time_audit on public.students;
drop trigger if exists write_audit_log on public.groups;
drop trigger if exists remember_deleting_group on public.groups;
drop trigger if exists write_membership_audit on public.group_members;
drop trigger if exists write_roll_call_taker_audit on public.profiles;
drop trigger if exists write_announcement_audit on public.announcements;
drop trigger if exists write_audit_log on public.cycles;

drop function if exists public.write_audit_log();
drop function if exists public.write_student_audit();
drop function if exists public.write_travel_time_audit();
drop function if exists public.write_membership_audit();
drop function if exists public.write_roll_call_taker_audit();
drop function if exists public.write_announcement_audit();
drop function if exists public.write_settings_audit();

drop function if exists audit.student_data(public.students);
drop function if exists audit.membership_data(public.group_members);
drop function if exists audit.announcement_data(public.announcements, text, text);
drop function if exists audit.remember_deleting_group();

drop schema audit;
drop table public.audit_log;
