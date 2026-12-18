-- Attendance's settings (attendance_settings; docs/CONTEXT.md, "Rate band"): one row per Facility
-- with the two Rate band levels, 75 and 90 to start. Staff read it, only Facility admins change it,
-- nobody adds or removes the row, and no Student account or anonymous caller sees it. (Validation,
-- the data layer: modules/attendance/lists.int.test.ts.)

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Rate bands'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

select pg_temp.assert_eq(
  (select count(*) from public.attendance_settings where facility_id = pg_temp.default_facility_id()),
  1::bigint,
  'one row'
);
select pg_temp.assert_raises(
  format('insert into public.attendance_settings (facility_id) values (%s)', pg_temp.default_facility_id()),
  'a second row for the same Facility is refused', '23505');

-- A known starting point.
update public.attendance_settings set yellow_from = 75, green_from = 90 where facility_id = pg_temp.default_facility_id();

select pg_temp.act_as_staff();
select pg_temp.assert_rows('select yellow_from, green_from from public.attendance_settings',
  'select 75::smallint, 90::smallint', 'staff: read the levels');
update public.attendance_settings set yellow_from = 50 where facility_id = pg_temp.default_facility_id();

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select count(*) from public.attendance_settings), 0::bigint, 'student: no levels');
update public.attendance_settings set yellow_from = 50 where facility_id = pg_temp.default_facility_id();

select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.attendance_settings', 'anon: cannot read the levels', '42501');

select pg_temp.act_as_facility_admin();
select pg_temp.assert_raises('delete from public.attendance_settings', 'admin: cannot remove the row', '42501');
select pg_temp.assert_raises(
  format('insert into public.attendance_settings (facility_id) values (%s)', pg_temp.default_facility_id()),
  'admin: cannot add a row', '42501');
select pg_temp.assert_raises(
  format('update public.attendance_settings set yellow_from = 90 where facility_id = %s', pg_temp.default_facility_id()),
  'admin: the lower level stays below the upper', '23514');
select pg_temp.assert_raises(
  format('update public.attendance_settings set green_from = 92 where facility_id = %s', pg_temp.default_facility_id()),
  'admin: levels go in steps of 5', '23514');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select yellow_from, green_from from public.attendance_settings where facility_id = %s',
    pg_temp.default_facility_id()),
  'select 75::smallint, 90::smallint', 'staff, student: cannot change the levels');

select pg_temp.act_as_facility_admin();
update public.attendance_settings set yellow_from = 60, green_from = 85 where facility_id = pg_temp.default_facility_id();
select pg_temp.assert_rows('select yellow_from, green_from from public.attendance_settings',
  'select 60::smallint, 85::smallint', 'admin: changes the levels');
