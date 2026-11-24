-- Holiday periods: written by admins only, read by staff and Student accounts (see
-- docs/CONTEXT.md, "Permissions"). A period that ends before it starts is refused. Every change
-- is audited under holiday_periods, attributed to the admin.

insert into public.holiday_periods (first_day, last_day, name) values ('2026-12-21', '2027-01-03', 'Christmas break');
select pg_temp.remember('xmas', (select id from public.holiday_periods where name = 'Christmas break'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Access'));

create function pg_temp.sees_xmas() returns boolean language sql stable
as $$ select exists (select 1 from public.holiday_periods where id = pg_temp.fx('xmas')) $$;

-- Anonymous and pending users see nothing and can't write.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.holiday_periods', 'anon cannot read periods', '42501');
select pg_temp.assert_raises('select * from public.holiday_at()', 'anon cannot call holiday_at', '42501');

select pg_temp.act_as_pending();
select pg_temp.assert(not pg_temp.sees_xmas(), 'pending sees no periods');

select pg_temp.act_as_student_role();
select pg_temp.assert(not pg_temp.sees_xmas(), 'a student role without a Student sees no periods');

-- A Student account reads them (its week depends on them), and can't write.
select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('ada')) as account \gset
select pg_temp.act_as(:'account');
select pg_temp.assert(pg_temp.sees_xmas(), 'a Student account reads periods');
select pg_temp.assert_eq((select period_id from public.holiday_at('2026-12-24 12:00 Europe/Berlin')), pg_temp.fx('xmas'),
  'a Student account reads holiday_at');
select pg_temp.assert_raises($$ insert into public.holiday_periods (first_day, last_day) values ('2027-02-01', '2027-02-02') $$,
  'a Student account cannot add a period', '42501');
update public.holiday_periods set name = 'Hacked' where id = pg_temp.fx('xmas');
delete from public.holiday_periods where id = pg_temp.fx('xmas');

-- Staff read them and can't write.
select pg_temp.act_as_staff();
select pg_temp.assert(pg_temp.sees_xmas(), 'staff read periods');
select pg_temp.assert_raises($$ insert into public.holiday_periods (first_day, last_day) values ('2027-02-01', '2027-02-02') $$,
  'staff cannot add a period', '42501');
update public.holiday_periods set name = 'Hacked' where id = pg_temp.fx('xmas');
delete from public.holiday_periods where id = pg_temp.fx('xmas');
select pg_temp.assert_eq((select name from public.holiday_periods where id = pg_temp.fx('xmas')), 'Christmas break',
  'neither a Student account nor staff can change or delete a period');

-- Admins add, edit and delete them; each change is audited and attributed.
select pg_temp.act_as_admin() as admin \gset
insert into public.holiday_periods (first_day, last_day, name) values ('2027-02-01', '2027-02-05', 'Winter break');
select pg_temp.remember('winter', (select id from public.holiday_periods where name = 'Winter break'));
update public.holiday_periods set last_day = '2027-02-06' where id = pg_temp.fx('winter');
delete from public.holiday_periods where id = pg_temp.fx('winter');
select pg_temp.assert(not exists (select 1 from public.holiday_periods where id = pg_temp.fx('winter')),
  'admin adds, edits and deletes a period');
select pg_temp.assert_raises($$ insert into public.holiday_periods (first_day, last_day) values ('2027-02-05', '2027-02-04') $$,
  'a period that ends before it starts is refused', '23514');
select pg_temp.assert_raises($$ update public.holiday_periods set last_day = '2026-12-20' where id = pg_temp.fx('xmas') $$,
  'an edit that makes a period end before it starts is refused', '23514');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select action, actor_id, new_data ->> 'last_day', old_data ->> 'last_day' from public.audit_log
            where table_name = 'holiday_periods' and row_id = %s $$, pg_temp.fx('winter')),
  format($$ values ('insert'::text, %1$L::uuid, '2027-02-05'::text, null::text),
                   ('update', %1$L::uuid, '2027-02-06', '2027-02-05'),
                   ('delete', %1$L::uuid, null, '2027-02-06') $$, :'admin'),
  'every change to a period is audited, attributed to the admin'
);
