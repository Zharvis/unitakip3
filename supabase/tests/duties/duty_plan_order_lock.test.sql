-- Duty plan round order lock (Spec #244, ADR 0014):
-- Publishing a draft, recording a past round, editing a published plan and deleting an archived
-- plan all take the same transaction-scoped advisory lock before they read the active plan's
-- publish time, so a past round or a new archived publish time can never end up dated after the
-- active plan, even when no plan is active yet (there is no row to lock `for update`).
-- Publishing takes its publish time after that lock (clock time, not the transaction start), so
-- a publish that waited for a concurrent past round is dated after it.
--
-- Each command runs inside a savepoint that is rolled back, which also releases the lock again.

select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Kitchen'), 'KL1', 'Wipe counters', 1);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Lock'));

create function pg_temp.holds_round_order_lock(p_facility_id bigint default pg_temp.default_facility_id())
returns boolean
language sql
as $$
  select exists (
    select 1 from pg_locks
    where locktype = 'advisory'
      and pid = pg_backend_pid()
      and granted
      and objsubid = 2
      and classid = hashtext('public.duty_plans')::oid
      and objid = hashtext('round_sequence:' || p_facility_id::text)::oid
  );
$$;

-- Fixtures written directly (as service_role), so no fixture step takes the lock: an archived plan,
-- an active plan and an open draft, each with Ada -> Kitchen.
select pg_temp.act_as_service_role();
insert into public.duty_plans (facility_id, status, title) values (pg_temp.default_facility_id(), 'draft', 'Archived lock');
select pg_temp.remember('archived', (select max(id) from public.duty_plans));
insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
  values (pg_temp.default_facility_id(), pg_temp.fx('archived'), pg_temp.fx('kitchen'), pg_temp.fx('ada'));
update public.duty_plans set status = 'archived', published_at = now() - interval '2 days'
  where id = pg_temp.fx('archived');

insert into public.duty_plans (facility_id, status, title) values (pg_temp.default_facility_id(), 'draft', 'Active lock');
select pg_temp.remember('active', (select max(id) from public.duty_plans));
insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
  values (pg_temp.default_facility_id(), pg_temp.fx('active'), pg_temp.fx('kitchen'), pg_temp.fx('ada'));
update public.duty_plans set status = 'active', published_at = now() - interval '1 day'
  where id = pg_temp.fx('active');

insert into public.duty_plans (facility_id, status, title) values (pg_temp.default_facility_id(), 'draft', 'Draft lock');
select pg_temp.remember('draft', (select max(id) from public.duty_plans));
insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
  values (pg_temp.default_facility_id(), pg_temp.fx('draft'), pg_temp.fx('kitchen'), pg_temp.fx('ada'));

select pg_temp.act_as_staff();
select pg_temp.assert(not pg_temp.holds_round_order_lock(), 'the round order lock starts free');

savepoint cmd;
select public.publish_duty_plan_draft();
select pg_temp.assert(pg_temp.holds_round_order_lock(), 'publish_duty_plan_draft takes the round order lock');
select pg_temp.assert(
  (select published_at from public.duty_plans where id = pg_temp.fx('draft')) > now(),
  'publish_duty_plan_draft dates the plan when it publishes (after the lock), not at the transaction start'
);
rollback to savepoint cmd;
select pg_temp.assert(not pg_temp.holds_round_order_lock(), 'rolling back the savepoint frees the lock');

savepoint cmd;
select public.record_duty_plan_past_round(
  'Past lock',
  now() - interval '3 days',
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada'), 'duty_type_id', pg_temp.fx('kitchen')))
);
select pg_temp.assert(pg_temp.holds_round_order_lock(), 'record_duty_plan_past_round takes the round order lock');
rollback to savepoint cmd;

savepoint cmd;
select public.edit_published_duty_plan(
  pg_temp.fx('archived'),
  (select updated_at from public.duty_plans where id = pg_temp.fx('archived')),
  null, null, null
);
select pg_temp.assert(pg_temp.holds_round_order_lock(), 'edit_published_duty_plan takes the round order lock');
rollback to savepoint cmd;

savepoint cmd;
select public.delete_archived_duty_plan(
  pg_temp.fx('archived'),
  (select updated_at from public.duty_plans where id = pg_temp.fx('archived'))
);
select pg_temp.assert(pg_temp.holds_round_order_lock(), 'delete_archived_duty_plan takes the round order lock');
rollback to savepoint cmd;

select pg_temp.assert(
  not has_function_privilege('authenticated', 'public.lock_duty_plan_round_order(bigint)', 'execute'),
  'the round order lock helper is internal'
);
