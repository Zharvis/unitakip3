-- Settings in History (see docs/CONTEXT.md, "Authorship"): turning Holiday mode on or off and
-- switching the Active season each leave one audit entry with who and before/after; an update
-- that changes nothing leaves none. Staff read the entries, a Student account can't.
-- ("Uni plans expected from" is logged the same way: schedules/uni_plans_expected_from.test.sql.)

select pg_temp.remember('autumn', pg_temp.create_season('Autumn'));
select pg_temp.remember('spring', pg_temp.create_season('Spring'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Settings'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

-- A known starting point, then forget the entries it left.
select pg_temp.set_settings(p_active_season => pg_temp.fx('autumn'), p_holiday_mode => false);
delete from public.audit_log where table_name = 'app_settings';

-- ─────────────────────────────────────────────────────────────
-- Admins change the settings; each change is one entry with its actor.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as holiday_admin \gset
update public.app_settings set holiday_mode = true where id;

select pg_temp.act_as_admin() as season_admin \gset
update public.app_settings set active_season_id = pg_temp.fx('spring') where id;
update public.app_settings set active_season_id = null where id;

-- Updates that change nothing (same values, or only the bookkeeping column) leave no entry.
update public.app_settings set holiday_mode = true where id;
update public.app_settings set updated_at = now() - interval '1 day' where id;

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'app_settings' $$,
  format($$ values
    (1::bigint, 'update'::text, %1$L::uuid,
      jsonb_build_object('holiday_mode', false, 'active_season_id', %3$s, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true,  'active_season_id', %3$s, 'uni_plans_expected_from', null)),
    (1::bigint, 'update'::text, %2$L::uuid,
      jsonb_build_object('holiday_mode', true, 'active_season_id', %3$s, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true, 'active_season_id', %4$s, 'uni_plans_expected_from', null)),
    (1::bigint, 'update'::text, %2$L::uuid,
      jsonb_build_object('holiday_mode', true, 'active_season_id', %4$s, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true, 'active_season_id', null, 'uni_plans_expected_from', null)) $$,
    :'holiday_admin', :'season_admin', pg_temp.fx('autumn'), pg_temp.fx('spring')),
  'audit: each settings change is logged once under app_settings, with its actor and before/after; no-ops are not'
);

-- ─────────────────────────────────────────────────────────────
-- Staff read the entries; a Student account reads none.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'app_settings'), 3::bigint,
  'staff: read the settings entries');

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'app_settings'), 0::bigint,
  'student: reads no settings entries');

-- ─────────────────────────────────────────────────────────────
-- Deleting the Active season's Season clears the Active season (on delete set null); that is
-- logged too, credited to whoever deleted the Season.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.remember('winter', pg_temp.create_season('Winter'));
select pg_temp.set_settings(p_active_season => pg_temp.fx('winter'));
delete from public.audit_log where table_name = 'app_settings';

select pg_temp.act_as_admin() as season_deleter \gset
delete from public.seasons where id = pg_temp.fx('winter');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'app_settings' $$,
  format($$ values
    (1::bigint, 'update'::text, %1$L::uuid,
      jsonb_build_object('holiday_mode', true, 'active_season_id', %2$s, 'uni_plans_expected_from', null),
      jsonb_build_object('holiday_mode', true, 'active_season_id', null, 'uni_plans_expected_from', null)) $$,
    :'season_deleter', pg_temp.fx('winter')),
  'cascade: deleting the Active season''s Season logs clearing it, by the deleting user'
);
