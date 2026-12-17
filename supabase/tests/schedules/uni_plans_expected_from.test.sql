-- "Uni plans expected from" (see docs/CONTEXT.md, "Out of date"): one nullable date in Schedules'
-- settings (schedules_settings). Only admins set and clear it; staff and a Student account read it.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Semester'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

update public.schedules_settings set uni_plans_expected_from = null where facility_id = pg_temp.default_facility_id();

-- ─────────────────────────────────────────────────────────────
-- Staff and Student accounts read it but can't change it.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
update public.schedules_settings set uni_plans_expected_from = '2026-10-01' where facility_id = pg_temp.default_facility_id();
select pg_temp.assert_eq((select uni_plans_expected_from from public.schedules_settings), null::date,
  'staff: cannot set the date');

select pg_temp.act_as(:'ada_user');
update public.schedules_settings set uni_plans_expected_from = '2026-10-01' where facility_id = pg_temp.default_facility_id();
select pg_temp.assert_eq((select count(*) from public.schedules_settings where uni_plans_expected_from is null), 1::bigint,
  'student: reads the date, cannot set it');

-- ─────────────────────────────────────────────────────────────
-- Admins set and clear it.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_facility_admin() as admin \gset
update public.schedules_settings set uni_plans_expected_from = '2026-10-01' where facility_id = pg_temp.default_facility_id();
select pg_temp.assert_eq((select uni_plans_expected_from from public.schedules_settings), '2026-10-01'::date,
  'admin: sets the date');

select pg_temp.act_as_staff();
select pg_temp.assert_eq((select uni_plans_expected_from from public.schedules_settings), '2026-10-01'::date,
  'staff: read the date');
update public.schedules_settings set uni_plans_expected_from = null where facility_id = pg_temp.default_facility_id();
select pg_temp.assert_eq((select uni_plans_expected_from from public.schedules_settings), '2026-10-01'::date,
  'staff: cannot clear the date');

select pg_temp.act_as(:'admin');
update public.schedules_settings set uni_plans_expected_from = null where facility_id = pg_temp.default_facility_id();
select pg_temp.assert_eq((select uni_plans_expected_from from public.schedules_settings), null::date,
  'admin: clears the date');
