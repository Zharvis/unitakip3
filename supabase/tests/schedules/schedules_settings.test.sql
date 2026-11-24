-- Schedules' settings (ADR 0004, "Settings"): the Active season, Holiday mode and "Uni plans
-- expected from" live in Schedules' own one-row table, schedules_settings, no longer on the
-- facility settings row (app_settings, the Core's). Staff and Student accounts read it as they
-- read app_settings before; only admins change it. Each change leaves one History entry with who
-- and before/after (the standard audit trigger); an update that changes nothing leaves none. The
-- board follows the new table.
-- ("Uni plans expected from" in detail: uni_plans_expected_from.test.sql.)

select pg_temp.remember('autumn', pg_temp.create_season('Autumn'));
select pg_temp.remember('spring', pg_temp.create_season('Spring'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Settings'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

-- ─────────────────────────────────────────────────────────────
-- One row, holding the three values; none of them is left on app_settings.
-- ─────────────────────────────────────────────────────────────
select pg_temp.assert_eq((select count(*) from public.schedules_settings), 1::bigint,
  'carry-over: schedules_settings has its one row');
select pg_temp.assert_rows(
  $$ select column_name::text from information_schema.columns
     where table_schema = 'public' and table_name = 'app_settings'
       and column_name in ('active_season_id', 'holiday_mode', 'uni_plans_expected_from') $$,
  $$ select null::text where false $$,
  'carry-over: app_settings keeps none of Schedules'' settings'
);
select pg_temp.assert_raises($$ insert into public.schedules_settings (id) values (2) $$,
  'one row: a second row is refused', '23514');

-- A known starting point, then forget the entries it left.
select pg_temp.set_settings(p_active_season => pg_temp.fx('autumn'), p_holiday_mode => false);
update public.schedules_settings set uni_plans_expected_from = null where id = 1;
delete from public.audit_log where table_name = 'schedules_settings';

-- ─────────────────────────────────────────────────────────────
-- Reads: staff and a linked Student account read it; a pending user, the bare Student role and an
-- inactive Student's account don't.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_eq((select active_season_id from public.schedules_settings), pg_temp.fx('autumn'),
  'staff: read the settings');

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select active_season_id from public.schedules_settings), pg_temp.fx('autumn'),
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
update public.schedules_settings set holiday_mode = true, active_season_id = pg_temp.fx('spring'),
  uni_plans_expected_from = '2026-10-01' where id = 1;

select pg_temp.act_as(:'ada_user');
update public.schedules_settings set holiday_mode = true where id = 1;

select pg_temp.act_as_admin();
select pg_temp.assert_raises('delete from public.schedules_settings', 'admin: cannot remove the row', '42501');
select pg_temp.assert_raises('insert into public.schedules_settings default values', 'admin: cannot add a row', '42501');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  'select holiday_mode, active_season_id, uni_plans_expected_from from public.schedules_settings',
  format('select false, %s::bigint, null::date', pg_temp.fx('autumn')),
  'staff, student: cannot change the settings'
);
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'schedules_settings'), 0::bigint,
  'refused writes leave no entry');

-- ─────────────────────────────────────────────────────────────
-- Admins change the settings; each change is one entry with its actor.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as holiday_admin \gset
update public.schedules_settings set holiday_mode = true where id = 1;

select pg_temp.act_as_admin() as season_admin \gset
update public.schedules_settings set active_season_id = pg_temp.fx('spring') where id = 1;
update public.schedules_settings set active_season_id = null where id = 1;

select pg_temp.act_as_admin() as date_admin \gset
update public.schedules_settings set uni_plans_expected_from = '2026-10-01' where id = 1;

-- Updates that change nothing (same values, or only the bookkeeping column) leave no entry.
update public.schedules_settings set holiday_mode = true where id = 1;
update public.schedules_settings set updated_at = now() - interval '1 day' where id = 1;

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id,
            old_data - 'id' - 'updated_at', new_data - 'id' - 'updated_at'
     from public.audit_log where table_name = 'schedules_settings' order by id $$,
  format($$ values
    (1::bigint, 'update'::text, %1$L::uuid,
      jsonb_build_object('holiday_mode', false, 'active_season_id', %4$s, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true,  'active_season_id', %4$s, 'uni_plans_expected_from', null)),
    (1::bigint, 'update'::text, %2$L::uuid,
      jsonb_build_object('holiday_mode', true, 'active_season_id', %4$s, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true, 'active_season_id', %5$s, 'uni_plans_expected_from', null)),
    (1::bigint, 'update'::text, %2$L::uuid,
      jsonb_build_object('holiday_mode', true, 'active_season_id', %5$s, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true, 'active_season_id', null, 'uni_plans_expected_from', null)),
    (1::bigint, 'update'::text, %3$L::uuid,
      jsonb_build_object('holiday_mode', true, 'active_season_id', null, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true, 'active_season_id', null, 'uni_plans_expected_from', '2026-10-01')) $$,
    :'holiday_admin', :'season_admin', :'date_admin', pg_temp.fx('autumn'), pg_temp.fx('spring')),
  'audit: each settings change is logged once under schedules_settings, with its actor and before/after; no-ops are not'
);

-- Staff read the entries; a Student account reads none.
select pg_temp.act_as_staff();
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'schedules_settings'), 4::bigint,
  'staff: read the settings entries');
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'schedules_settings'), 0::bigint,
  'student: reads no settings entries');

-- ─────────────────────────────────────────────────────────────
-- Deleting the Active season's Season clears the Active season (on delete set null); that is
-- logged too, credited to whoever deleted the Season.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.remember('winter', pg_temp.create_season('Winter'));
select pg_temp.set_settings(p_active_season => pg_temp.fx('winter'));
delete from public.audit_log where table_name = 'schedules_settings';

select pg_temp.act_as_admin() as season_deleter \gset
delete from public.seasons where id = pg_temp.fx('winter');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select actor_id, old_data ->> 'active_season_id', new_data ->> 'active_season_id'
     from public.audit_log where table_name = 'schedules_settings' $$,
  format($$ values (%1$L::uuid, %2$L::text, null::text) $$, :'season_deleter', pg_temp.fx('winter')),
  'cascade: deleting the Active season''s Season logs clearing it, by the deleting user'
);

-- ─────────────────────────────────────────────────────────────
-- The board follows the new table: the Active season picks the Group plans, Holiday mode
-- suspends the Uni plans. Monday 2026-11-16, 10:00 facility time.
-- ─────────────────────────────────────────────────────────────
select pg_temp.remember('hall', pg_temp.create_location('Hall'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Settings'));
select pg_temp.remember('football', pg_temp.create_group('Football', array[pg_temp.fx('ben')]));
select pg_temp.add_group_entry(pg_temp.fx('football'), pg_temp.fx('spring'), 1, '09:00', '11:00', pg_temp.fx('hall'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Settings'));
select pg_temp.add_uni_entry(pg_temp.fx('cem'), 1, '08:00', '12:00');

update public.schedules_settings set active_season_id = pg_temp.fx('autumn'), holiday_mode = false where id = 1;
select pg_temp.assert_eq(
  (select source from public.board_at('2026-11-16 10:00 Europe/Berlin') where student_id = pg_temp.fx('ben')),
  'default', 'board: a plan in another Season than the Active season is ignored');

update public.schedules_settings set active_season_id = pg_temp.fx('spring') where id = 1;
select pg_temp.assert_eq(
  (select source from public.board_at('2026-11-16 10:00 Europe/Berlin') where student_id = pg_temp.fx('ben')),
  'group', 'board: follows the Active season in schedules_settings');
select pg_temp.assert_eq(
  (select count(*) from public.board_week('2026-11-16 10:00 Europe/Berlin')
   where student_id = pg_temp.fx('ben') and source = 'group'),
  1::bigint, 'board week: follows the Active season in schedules_settings');

select pg_temp.assert_eq(
  (select source from public.board_at('2026-11-16 10:00 Europe/Berlin') where student_id = pg_temp.fx('cem')),
  'uni_plan', 'board: the Uni plan applies outside Holiday mode');

update public.schedules_settings set holiday_mode = true where id = 1;
select pg_temp.assert_eq(
  (select source from public.board_at('2026-11-16 10:00 Europe/Berlin') where student_id = pg_temp.fx('cem')),
  'default', 'board: Holiday mode in schedules_settings suspends the Uni plan');
select pg_temp.assert_eq((select manual from public.holiday_at('2026-11-16 10:00 Europe/Berlin')), true,
  'holiday_at: reads Holiday mode from schedules_settings');
