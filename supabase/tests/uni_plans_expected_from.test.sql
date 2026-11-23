-- "Uni plans expected from" (see docs/CONTEXT.md, "Out of date"): one nullable date on the app
-- settings. Only admins set and clear it; staff and a Student account read it. Setting or
-- clearing it leaves a settings entry in History with its actor.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Semester'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

update public.app_settings set uni_plans_expected_from = null where id;
delete from public.audit_log where table_name = 'app_settings';

-- ─────────────────────────────────────────────────────────────
-- Staff and Student accounts read it but can't change it.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
update public.app_settings set uni_plans_expected_from = '2026-10-01' where id;
select pg_temp.assert_eq((select uni_plans_expected_from from public.app_settings), null::date,
  'staff: cannot set the date');

select pg_temp.act_as(:'ada_user');
update public.app_settings set uni_plans_expected_from = '2026-10-01' where id;
select pg_temp.assert_eq((select count(*) from public.app_settings where uni_plans_expected_from is null), 1::bigint,
  'student: reads the date, cannot set it');

-- ─────────────────────────────────────────────────────────────
-- Admins set and clear it; each change is one settings entry with its actor.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as admin \gset
update public.app_settings set uni_plans_expected_from = '2026-10-01' where id;
select pg_temp.assert_eq((select uni_plans_expected_from from public.app_settings), '2026-10-01'::date,
  'admin: sets the date');

select pg_temp.act_as_staff();
select pg_temp.assert_eq((select uni_plans_expected_from from public.app_settings), '2026-10-01'::date,
  'staff: read the date');
update public.app_settings set uni_plans_expected_from = null where id;
select pg_temp.assert_eq((select uni_plans_expected_from from public.app_settings), '2026-10-01'::date,
  'staff: cannot clear the date');

select pg_temp.act_as(:'admin');
update public.app_settings set uni_plans_expected_from = null where id;
select pg_temp.assert_eq((select uni_plans_expected_from from public.app_settings), null::date,
  'admin: clears the date');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select actor_id, old_data ->> 'uni_plans_expected_from', new_data ->> 'uni_plans_expected_from'
     from public.audit_log where table_name = 'app_settings' order by id $$,
  format($$ values (%1$L::uuid, null::text, '2026-10-01'::text), (%1$L::uuid, '2026-10-01'::text, null::text) $$,
    :'admin'),
  'audit: setting and clearing the date are logged with the admin as actor'
);
