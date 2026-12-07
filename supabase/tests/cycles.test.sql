-- Core Cycles (#233): schema constraints (date order, non-overlapping inclusive ranges),
-- RLS across all roles (anon, pending, unlinked student, inactive student, active student, staff,
-- admin), authorship triggers, and audit_log entries.

-- Seed a test Cycle as owner and prepare one active and one deactivated Student account.
insert into public.cycles (first_day, last_day) values ('2099-01-05', '2099-01-31');
select pg_temp.remember('jan', (select id from public.cycles where first_day = '2099-01-05'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Cycle'));
select pg_temp.remember('inactive_s', pg_temp.create_student('Inactive', 'Cycle'));

select pg_temp.create_student_account(pg_temp.fx('ada')) as active_student \gset
select pg_temp.create_student_account(pg_temp.fx('inactive_s')) as inactive_student \gset
update public.students set is_active = false where id = pg_temp.fx('inactive_s');

create function pg_temp.sees_jan() returns boolean language sql stable
as $$ select exists (select 1 from public.cycles where id = pg_temp.fx('jan')) $$;

-- Anonymous users cannot read or write cycles.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.cycles', 'anon cannot read cycles', '42501');
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-01', '2099-02-28') $$,
  'anon cannot insert cycles', '42501'
);

-- Pending users, unlinked student-role users, and inactive linked Student accounts see 0 rows and cannot write.
select pg_temp.act_as_pending();
select pg_temp.assert(not pg_temp.sees_jan(), 'pending sees no cycles');
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-01', '2099-02-28') $$,
  'pending cannot insert cycles', '42501'
);
update public.cycles set last_day = '2099-02-01' where id = pg_temp.fx('jan');
delete from public.cycles where id = pg_temp.fx('jan');

select pg_temp.act_as_student_role();
select pg_temp.assert(not pg_temp.sees_jan(), 'unlinked student role sees no cycles');
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-01', '2099-02-28') $$,
  'unlinked student role cannot insert cycles', '42501'
);

select pg_temp.act_as(:'inactive_student');
select pg_temp.assert(not pg_temp.sees_jan(), 'inactive linked Student sees no cycles');
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-01', '2099-02-28') $$,
  'inactive linked Student cannot insert cycles', '42501'
);
update public.cycles set last_day = '2099-02-01' where id = pg_temp.fx('jan');
delete from public.cycles where id = pg_temp.fx('jan');

-- Active linked Student accounts read cycles (for My attendance) and cannot write.
select pg_temp.act_as(:'active_student');
select pg_temp.assert(pg_temp.sees_jan(), 'active linked Student reads cycles');
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-01', '2099-02-28') $$,
  'active linked Student cannot insert cycles', '42501'
);
update public.cycles set last_day = '2099-02-01' where id = pg_temp.fx('jan');
delete from public.cycles where id = pg_temp.fx('jan');

-- Non-admin staff read cycles and cannot write.
select pg_temp.act_as_staff();
select pg_temp.assert(pg_temp.sees_jan(), 'staff reads cycles');
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-01', '2099-02-28') $$,
  'staff cannot insert cycles', '42501'
);
update public.cycles set last_day = '2099-02-01' where id = pg_temp.fx('jan');
delete from public.cycles where id = pg_temp.fx('jan');

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select last_day from public.cycles where id = pg_temp.fx('jan')),
  date '2099-01-31',
  'neither pending, Student accounts, nor non-admin staff changed or deleted jan cycle'
);

-- Admins add (multi-day, single-day, gaps, adjacent days), edit in place without self-collision, and delete.
select pg_temp.act_as_admin() as admin \gset
select pg_temp.act_as_staff() as other_user \gset
select pg_temp.act_as(:'admin');

-- Spoofed created_by is overwritten by set_authorship().
insert into public.cycles (first_day, last_day, created_by)
values ('2099-02-02', '2099-02-20', :'other_user');
select pg_temp.remember('feb', (select id from public.cycles where first_day = '2099-02-02'));

-- Single-day cycle with a gap before and after is allowed, as is an adjacent cycle starting the next day.
insert into public.cycles (first_day, last_day) values ('2099-02-25', '2099-02-25');
select pg_temp.remember('single', (select id from public.cycles where first_day = '2099-02-25'));
insert into public.cycles (first_day, last_day) values ('2099-02-26', '2099-03-10');
select pg_temp.remember('mar', (select id from public.cycles where first_day = '2099-02-26'));

-- In-place edit extends/shifts without colliding with itself; preserves created_by.
update public.cycles set first_day = '2099-02-01', last_day = '2099-02-24' where id = pg_temp.fx('feb');
select pg_temp.assert_eq(
  (select created_by from public.cycles where id = pg_temp.fx('feb')),
  :'admin'::uuid,
  'set_authorship sets and preserves created_by from auth.uid()'
);
select pg_temp.assert_eq(
  (select updated_by from public.cycles where id = pg_temp.fx('feb')),
  :'admin'::uuid,
  'set_authorship sets updated_by from auth.uid()'
);

-- Date-order constraint (23514) on insert and update.
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-04-10', '2099-04-09') $$,
  'cycle ending before it starts is refused on insert', '23514'
);
select pg_temp.assert_raises(
  format($$ update public.cycles set last_day = '2099-01-31' where id = %s $$, pg_temp.fx('feb')),
  'cycle ending before it starts is refused on update', '23514'
);

-- Non-overlap GiST exclusion constraint (23P01) on insert and update (including touching boundary day).
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-01-31', '2099-02-01') $$,
  'overlapping both boundary days is refused', '23P01'
);
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-25', '2099-02-25') $$,
  'overlapping single-day cycle is refused', '23P01'
);
select pg_temp.assert_raises(
  $$ insert into public.cycles (first_day, last_day) values ('2099-02-10', '2099-02-15') $$,
  'cycle inside another cycle is refused', '23P01'
);
select pg_temp.assert_raises(
  format($$ update public.cycles set last_day = '2099-02-25' where id = %s $$, pg_temp.fx('feb')),
  'in-place update overlapping another cycle is refused', '23P01'
);

-- Admin can delete a cycle; audit_log records insert, update, delete attributed to the admin.
delete from public.cycles where id = pg_temp.fx('feb');
select pg_temp.assert(
  not exists (select 1 from public.cycles where id = pg_temp.fx('feb')),
  'admin deletes a cycle'
);

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select action, actor_id, old_data ->> 'first_day', old_data ->> 'last_day', new_data ->> 'first_day', new_data ->> 'last_day'
            from public.audit_log
            where table_name = 'cycles' and row_id = %s $$, pg_temp.fx('feb')),
  format($$ values ('insert'::text, %1$L::uuid, null::text, null::text, '2099-02-02'::text, '2099-02-20'::text),
                   ('update', %1$L::uuid, '2099-02-02', '2099-02-20', '2099-02-01', '2099-02-24'),
                   ('delete', %1$L::uuid, '2099-02-01', '2099-02-24', null, null) $$, :'admin'),
  'every change to a cycle is audited under cycles and attributed to the admin'
);
