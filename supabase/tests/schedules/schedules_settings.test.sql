-- Schedules' settings (ADR 0004, "Settings", ADR 0007): Holiday mode and "Uni plans expected from"
-- live in Schedules' own one-row table, schedules_settings, no longer on the facility settings row
-- (app_settings, the Core's) and with Seasons / Active season removed. Staff and Student accounts
-- read it; only admins change it. The board follows the table and resolves active Group plans
-- directly without Seasons.
-- ("Uni plans expected from" in detail: uni_plans_expected_from.test.sql.)

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Settings'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

-- ─────────────────────────────────────────────────────────────
-- One row, holding Holiday mode and "Uni plans expected from"; Seasons are gone.
-- ─────────────────────────────────────────────────────────────
select pg_temp.assert_eq((select count(*) from public.schedules_settings where facility_id = pg_temp.default_facility_id()), 1::bigint,
  'carry-over: schedules_settings has its one row');
select pg_temp.assert_rows(
  $$ select column_name::text from information_schema.columns
     where table_schema = 'public' and table_name = 'app_settings'
       and column_name in ('active_season_id', 'holiday_mode', 'uni_plans_expected_from') $$,
  $$ select null::text where false $$,
  'carry-over: app_settings keeps none of Schedules'' settings'
);
select pg_temp.assert_rows(
  $$ select column_name::text from information_schema.columns
     where table_schema = 'public' and table_name = 'schedules_settings'
       and column_name = 'active_season_id' $$,
  $$ select null::text where false $$,
  'seasons removed: schedules_settings has no active_season_id column'
);
select pg_temp.assert(to_regclass('public.seasons') is null, 'seasons removed: seasons table is dropped');
select pg_temp.assert(
  not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('move_season', 'copy_group_plan')
  ),
  'seasons removed: move_season and copy_group_plan are dropped'
);
select pg_temp.assert_raises(
  format('insert into public.schedules_settings (facility_id) values (%s)', pg_temp.default_facility_id()),
  'one row per Facility: a second row for the same Facility is refused', '23505'
);

-- A known starting point.
select pg_temp.set_settings(p_holiday_mode => false);
update public.schedules_settings set uni_plans_expected_from = null where facility_id = pg_temp.default_facility_id();

-- ─────────────────────────────────────────────────────────────
-- Reads: staff and a linked Student account read it; a pending user, the bare Student role and an
-- inactive Student's account don't.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_eq((select holiday_mode from public.schedules_settings), false,
  'staff: read the settings');

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select holiday_mode from public.schedules_settings), false,
  'student: reads the settings');

select pg_temp.act_as_pending();
select pg_temp.assert_eq((select count(*) from public.schedules_settings), 0::bigint, 'pending: no settings');

select pg_temp.act_as_student_role();
select pg_temp.assert_eq((select count(*) from public.schedules_settings), 0::bigint,
  'student role without a Student: no settings');

select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('ada');
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select count(*) from public.schedules_settings), 0::bigint, 'inactive: no settings');
select pg_temp.act_as_owner();
update public.students set is_active = true where id = pg_temp.fx('ada');

select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.schedules_settings', 'anon: cannot read the settings', '42501');

-- ─────────────────────────────────────────────────────────────
-- Writes: staff and Student accounts change nothing, nobody adds or removes the row.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
update public.schedules_settings set holiday_mode = true,
  uni_plans_expected_from = '2026-10-01' where facility_id = pg_temp.default_facility_id();

select pg_temp.act_as(:'ada_user');
update public.schedules_settings set holiday_mode = true where facility_id = pg_temp.default_facility_id();

select pg_temp.act_as_facility_admin();
select pg_temp.assert_raises('delete from public.schedules_settings', 'admin: cannot remove the row', '42501');
select pg_temp.assert_raises(
  format('insert into public.schedules_settings (facility_id) values (%s)', pg_temp.default_facility_id()),
  'admin: cannot add a row', '42501'
);

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select holiday_mode, uni_plans_expected_from from public.schedules_settings where facility_id = %s', pg_temp.default_facility_id()),
  'select false, null::date',
  'staff, student: cannot change the settings'
);

-- ─────────────────────────────────────────────────────────────
-- Admins change the settings.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_facility_admin() as holiday_admin \gset
update public.schedules_settings set holiday_mode = true where facility_id = pg_temp.default_facility_id();

select pg_temp.act_as_facility_admin() as date_admin \gset
update public.schedules_settings set uni_plans_expected_from = '2026-10-01' where facility_id = pg_temp.default_facility_id();

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select holiday_mode, uni_plans_expected_from from public.schedules_settings where facility_id = %s', pg_temp.default_facility_id()),
  $$ select true, '2026-10-01'::date $$,
  'admin: changes holiday_mode and uni_plans_expected_from'
);

-- ─────────────────────────────────────────────────────────────
-- The board resolves active Group plans directly and follows Holiday mode in schedules_settings.
-- Monday 2026-11-16, 10:00 facility time.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.remember('hall', pg_temp.create_location('Hall'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Settings'));
select pg_temp.remember('football', pg_temp.create_group('Football', array[pg_temp.fx('ben')]));
select pg_temp.add_group_entry(pg_temp.fx('football'), 1, '09:00', '11:00', pg_temp.fx('hall'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Settings'));
select pg_temp.add_uni_entry(pg_temp.fx('cem'), 1, '08:00', '12:00');

update public.schedules_settings set holiday_mode = false where facility_id = pg_temp.default_facility_id();
select pg_temp.act_as_staff();
select pg_temp.assert_eq(
  (select source from public.board_at('2026-11-16 10:00 Europe/Berlin') where student_id = pg_temp.fx('ben')),
  'group', 'board: resolves active Group plans directly');
select pg_temp.assert_eq(
  (select count(*) from public.board_week('2026-11-16 10:00 Europe/Berlin')
   where student_id = pg_temp.fx('ben') and source = 'group'),
  1::bigint, 'board week: resolves active Group plans directly');

select pg_temp.assert_eq(
  (select source from public.board_at('2026-11-16 10:00 Europe/Berlin') where student_id = pg_temp.fx('cem')),
  'uni_plan', 'board: the Uni plan applies outside Holiday mode');

select pg_temp.act_as_owner();
update public.schedules_settings set holiday_mode = true where facility_id = pg_temp.default_facility_id();
select pg_temp.act_as_staff();
select pg_temp.assert_eq(
  (select source from public.board_at('2026-11-16 10:00 Europe/Berlin') where student_id = pg_temp.fx('cem')),
  'default', 'board: Holiday mode in schedules_settings suspends the Uni plan');
select pg_temp.assert_eq((select manual from public.holiday_at('2026-11-16 10:00 Europe/Berlin')), true,
  'holiday_at: reads Holiday mode from schedules_settings');
