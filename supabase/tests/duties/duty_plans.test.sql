-- Standing Duty plans and assignments (Spec #134, Ticket #136):
-- - RLS restricts duty_plans and duty_assignments strictly to Staff (is_staff()); anon, pending,
--   and Student accounts have zero direct access and cannot call RPCs.
-- - Partial unique constraints enforce at most one draft and at most one active Duty plan.
-- - Direct writes to active and archived Duty plans/assignments are blocked by RLS and triggers.
-- - duty_assignments enforces active Student & non-retired Duty type on insert, unique per
--   (plan, duty_type, student), on delete restrict on duty_types, and on delete cascade on students.
-- - create_duty_plan_draft creates empty or copied drafts (filtering inactive Students and retired
--   Duty types) and rejects concurrent drafts.
-- - publish_duty_plan_draft blocks if an inactive Student sits in the draft, atomically archives
--   the previous active plan and promotes the draft, and returns exact changed active Students.
-- - retire_duty_type clears active and draft assignments while leaving archived plans intact, and
--   returns cleared counts + affected active Students with their remaining active Duty names.

-- Verify pre-existing (seeded) duty_plans all have valid, unique backfilled public_ids.
select pg_temp.assert(
  (select count(*) > 0 and bool_and(public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$') and count(*) = count(distinct public_id)
   from public.duty_plans),
  'existing duty_plans have unique, valid public_ids'
);

-- Clear any seeded duty plans in this test's rolled-back transaction so singleton slots start empty.
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

-- Fixtures: three Duty types (two active, one retired) and three Students (two active, one inactive).
insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Kitchen'), 'KP1', 'Wipe counters', 1);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Tea'), 'TP1', 'Make tea', 2);
select pg_temp.remember('tea', (select max(id) from public.duty_types));

insert into public.duty_types (facility_id, name, code, description, position, retired_at)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Old Chore'), 'OP1', null, 3, now());
select pg_temp.remember('old_chore', (select max(id) from public.duty_types));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Active'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Active'));
select pg_temp.remember('cy', pg_temp.create_student('Cy', 'Active'));
select pg_temp.remember('inactive_s', pg_temp.create_student('Inactive', 'Student', false));
select pg_temp.create_student_account(pg_temp.fx('ada')) as student_account \gset

-- Staff creates an initial draft, assigns Ada -> Kitchen and Ben -> Tea, and publishes it.
select pg_temp.act_as_staff() as staff1 \gset
select pg_temp.remember('plan1', public.create_duty_plan_draft(null, '  Week 1  '));
select pg_temp.assert_eq(
  (select title from public.duty_plans where id = pg_temp.fx('plan1')),
  'Week 1',
  'create_duty_plan_draft trims title'
);
select pg_temp.assert_eq(
  (select status::text from public.duty_plans where id = pg_temp.fx('plan1')),
  'draft',
  'new plan starts in draft status'
);

-- Second concurrent draft is rejected (23505 unique_violation).
select pg_temp.assert_raises(
  $$ select public.create_duty_plan_draft(null, 'Second') $$,
  'cannot create a second concurrent draft',
  '23505'
);

-- Guards on duty_assignments insert: inactive Student and retired Duty type are rejected.
select pg_temp.assert_raises(
  $$ insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
     values (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('inactive_s')) $$,
  'inactive student cannot be assigned to a draft',
  '22023'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
     values (pg_temp.fx('plan1'), pg_temp.fx('old_chore'), pg_temp.fx('ada')) $$,
  'retired duty type cannot be assigned to a draft',
  '22023'
);

-- Assign Ada to Kitchen & Tea (multiple duties allowed), Ben to Tea.
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id) values
  (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('tea'), pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('tea'), pg_temp.fx('ben'));

-- Duplicate (plan, duty_type, student) is rejected.
select pg_temp.assert_raises(
  $$ insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
     values (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('ada')) $$,
  'duplicate assignment in same plan is rejected',
  '23505'
);

-- Direct updates to duty_assignments are blocked.
select pg_temp.assert_raises(
  $$ update public.duty_assignments set duty_type_id = pg_temp.fx('kitchen')
     where duty_plan_id = pg_temp.fx('plan1') and student_id = pg_temp.fx('ben') $$,
  'staff cannot update duty_assignments rows (RLS/trigger)',
  '42501'
);
-- Note: RLS has no UPDATE policy so authenticated gets 0 rows; verify trigger directly as owner.
select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  $$ update public.duty_assignments set duty_type_id = pg_temp.fx('kitchen')
     where duty_plan_id = pg_temp.fx('plan1') and student_id = pg_temp.fx('ben') $$,
  'owner cannot update duty_assignments rows (guard trigger)',
  '22023'
);

-- Direct promotion of draft -> active without publish_duty_plan_draft() is rejected.
select pg_temp.assert_raises(
  $$ update public.duty_plans set status = 'active', published_at = now()
     where id = pg_temp.fx('plan1') $$,
  'direct promotion of draft to active is rejected by guard trigger',
  '22023'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (facility_id, status, published_at) values (pg_temp.default_facility_id(), 'active', now()) $$,
  'direct insert of active plan is rejected by guard trigger',
  '22023'
);

-- RLS checks: anon, pending, unlinked student, and linked active Student account see zero rows
-- and cannot invoke RPCs.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.duty_plans', 'anon cannot read duty_plans', '42501');
select pg_temp.assert_raises('select * from public.duty_assignments', 'anon cannot read duty_assignments', '42501');
select pg_temp.assert_raises($$ select public.create_duty_plan_draft() $$, 'anon cannot create draft', '42501');
select pg_temp.assert_raises($$ select public.publish_duty_plan_draft() $$, 'anon cannot publish draft', '42501');

select pg_temp.act_as_pending();
select pg_temp.assert_eq((select count(*) from public.duty_plans), 0::bigint, 'pending sees no duty_plans');
select pg_temp.assert_eq((select count(*) from public.duty_assignments), 0::bigint, 'pending sees no duty_assignments');
select pg_temp.assert_raises($$ select public.create_duty_plan_draft() $$, 'pending cannot create draft', '42501');
select pg_temp.assert_raises($$ select public.publish_duty_plan_draft() $$, 'pending cannot publish draft', '42501');

select pg_temp.act_as_student_role();
select pg_temp.assert_eq((select count(*) from public.duty_plans), 0::bigint, 'unlinked student sees no duty_plans');
select pg_temp.assert_eq((select count(*) from public.duty_assignments), 0::bigint, 'unlinked student sees no duty_assignments');

select pg_temp.act_as(:'student_account');
select pg_temp.assert_eq((select count(*) from public.duty_plans), 0::bigint, 'linked student sees no duty_plans');
select pg_temp.assert_eq((select count(*) from public.duty_assignments), 0::bigint, 'linked student sees no duty_assignments');
select pg_temp.assert_raises($$ insert into public.duty_plans (status) values ('draft') $$, 'linked student cannot insert duty_plans', '42501');
select pg_temp.assert_raises($$ select public.create_duty_plan_draft() $$, 'linked student cannot create draft', '42501');
select pg_temp.assert_raises($$ select public.publish_duty_plan_draft() $$, 'linked student cannot publish draft', '42501');

-- Publish plan1 as staff1.
select pg_temp.act_as(:'staff1');
select public.publish_duty_plan_draft() as pub1 \gset

select pg_temp.assert_eq((:'pub1'::jsonb ->> 'plan_id')::bigint, pg_temp.fx('plan1'), 'publish returns new active plan_id');
select pg_temp.assert((:'pub1'::jsonb -> 'archived_plan_id') = 'null'::jsonb, 'first publish has null archived_plan_id');
select pg_temp.assert_eq(
  (select status::text from public.duty_plans where id = pg_temp.fx('plan1')),
  'active',
  'plan1 is now active'
);
select pg_temp.assert(
  (select published_at is not null and published_by = :'staff1'::uuid from public.duty_plans where id = pg_temp.fx('plan1')),
  'publish records published_at and published_by'
);

-- Verify changed_students in pub1 includes Ada (Kitchen, Tea) and Ben (Tea), not Cy (unchanged empty).
select pg_temp.assert_rows(
  format($$ select (e ->> 'student_id')::bigint, e -> 'duty_type_ids'
            from jsonb_array_elements(%L::jsonb -> 'changed_students') e $$, :'pub1'),
  format($$ values (%s::bigint, jsonb_build_array(%s, %s)),
                   (%s::bigint, jsonb_build_array(%s)) $$,
         pg_temp.fx('ada'), pg_temp.fx('kitchen'), pg_temp.fx('tea'),
         pg_temp.fx('ben'), pg_temp.fx('tea')),
  'first publish reports exact changed active students in duty display order'
);

-- Publishing with no open draft fails with P0002.
select pg_temp.assert_raises(
  $$ select public.publish_duty_plan_draft() $$,
  'publish fails when no draft is open',
  'P0002'
);

-- Active plan immutability: staff cannot update/delete active plan or mutate its assignments.
update public.duty_plans set title = 'Tampered' where id = pg_temp.fx('plan1');
delete from public.duty_plans where id = pg_temp.fx('plan1');
select pg_temp.assert_eq(
  (select title from public.duty_plans where id = pg_temp.fx('plan1')),
  'Week 1',
  'staff cannot update or delete active plan'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
     values (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('cy')) $$,
  'staff cannot insert assignment into active plan',
  '22023'
);

-- Even as owner (bypassing RLS), active plan and its assignments are protected by guard triggers.
select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  $$ update public.duty_plans set title = 'Tampered' where id = pg_temp.fx('plan1') $$,
  'guard trigger blocks updating active plan',
  '22023'
);
select pg_temp.assert_raises(
  $$ delete from public.duty_plans where id = pg_temp.fx('plan1') $$,
  'guard trigger blocks deleting active plan',
  '22023'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id)
     values (pg_temp.default_facility_id(), pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('cy')) $$,
  'guard trigger blocks inserting into active plan',
  '22023'
);
select pg_temp.assert_raises(
  $$ delete from public.duty_assignments
     where duty_plan_id = pg_temp.fx('plan1') and student_id = pg_temp.fx('ada') $$,
  'guard trigger blocks deleting from active plan',
  '22023'
);

-- Now deactivate Ben while Ben is on active plan1.
-- Copying plan1 to a new draft MUST automatically omit inactive Ben.
update public.students set is_active = false where id = pg_temp.fx('ben');

select pg_temp.act_as_staff() as staff2 \gset
select pg_temp.remember('plan2', public.create_duty_plan_draft(pg_temp.fx('plan1'), 'Week 2'));

select pg_temp.assert_rows(
  format($$ select duty_type_id, student_id from public.duty_assignments where duty_plan_id = %s $$, pg_temp.fx('plan2')),
  format($$ values (%s::bigint, %s::bigint), (%s::bigint, %s::bigint) $$,
         pg_temp.fx('kitchen'), pg_temp.fx('ada'),
         pg_temp.fx('tea'), pg_temp.fx('ada')),
  'copying active plan omits inactive students'
);

-- Add Cy to Kitchen in draft plan2, then deactivate Cy to verify publish blocks on inactive Student.
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  values (pg_temp.fx('plan2'), pg_temp.fx('kitchen'), pg_temp.fx('cy'));

select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('cy');

select pg_temp.act_as(:'staff2');
select pg_temp.assert_raises(
  $$ select public.publish_duty_plan_draft() $$,
  'publish blocks when draft contains a now-inactive Student',
  '23514'
);

-- Remove inactive Cy from draft, reactivate Cy, add Cy -> Kitchen, remove Ada from Tea (so Ada changes, Cy changes).
delete from public.duty_assignments
  where duty_plan_id = pg_temp.fx('plan2') and student_id = pg_temp.fx('cy');
select pg_temp.act_as_owner();
update public.students set is_active = true where id = pg_temp.fx('cy');
update public.students set is_active = true where id = pg_temp.fx('ben');

select pg_temp.act_as(:'staff2');
-- In plan2: Ada has Kitchen only (had Kitchen + Tea -> changed), Ben has none (had Tea -> cleared), Cy has Kitchen (had none -> changed).
delete from public.duty_assignments
  where duty_plan_id = pg_temp.fx('plan2') and student_id = pg_temp.fx('ada') and duty_type_id = pg_temp.fx('tea');
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  values (pg_temp.fx('plan2'), pg_temp.fx('kitchen'), pg_temp.fx('cy'));

select public.publish_duty_plan_draft() as pub2 \gset
select pg_temp.assert_eq((:'pub2'::jsonb ->> 'plan_id')::bigint, pg_temp.fx('plan2'), 'plan2 becomes active');
select pg_temp.assert_eq((:'pub2'::jsonb ->> 'archived_plan_id')::bigint, pg_temp.fx('plan1'), 'plan1 becomes archived');
select pg_temp.assert_eq(
  (select status::text from public.duty_plans where id = pg_temp.fx('plan1')),
  'archived',
  'previous active plan is atomically archived'
);
select pg_temp.assert_rows(
  format($$ select (e ->> 'student_id')::bigint, e -> 'duty_type_ids'
            from jsonb_array_elements(%L::jsonb -> 'changed_students') e $$, :'pub2'),
  format($$ values (%s::bigint, jsonb_build_array(%s)),
                   (%s::bigint, '[]'::jsonb),
                   (%s::bigint, jsonb_build_array(%s)) $$,
         pg_temp.fx('ada'), pg_temp.fx('kitchen'),
         pg_temp.fx('ben'),
         pg_temp.fx('cy'), pg_temp.fx('kitchen')),
  'second publish diffs accurately including cleared student Ben'
);

-- Archived plan is immutable (for staff via RLS/triggers and even as owner via guard triggers).
select pg_temp.act_as(:'staff2');
update public.duty_plans set title = 'Staff Tamper' where id = pg_temp.fx('plan1');
delete from public.duty_plans where id = pg_temp.fx('plan1');
select pg_temp.assert_eq(
  (select title from public.duty_plans where id = pg_temp.fx('plan1')),
  'Week 1',
  'staff cannot update or delete archived plan'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
     values (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('cy')) $$,
  'staff cannot insert assignment into archived plan',
  '22023'
);
delete from public.duty_assignments where duty_plan_id = pg_temp.fx('plan1');
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('plan1')),
  3::bigint,
  'staff cannot delete assignments from archived plan'
);

select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  $$ update public.duty_plans set title = 'Tampered' where id = pg_temp.fx('plan1') $$,
  'archived plan cannot be updated',
  '22023'
);
select pg_temp.assert_raises(
  $$ delete from public.duty_plans where id = pg_temp.fx('plan1') $$,
  'archived plan cannot be deleted',
  '22023'
);
select pg_temp.assert_raises(
  $$ delete from public.duty_assignments
     where duty_plan_id = pg_temp.fx('plan1') and student_id = pg_temp.fx('ada') $$,
  'guard trigger blocks deleting assignments from archived plan',
  '22023'
);

-- Deleting a Duty type referenced by an archived or active plan fails with 23503 (on delete restrict).
select pg_temp.act_as_facility_admin() as admin \gset
select pg_temp.assert_raises(
  $$ delete from public.duty_types where id = pg_temp.fx('tea') $$,
  'cannot delete duty_type referenced by archived plan',
  '23503'
);
select pg_temp.assert_raises(
  $$ delete from public.duty_types where id = pg_temp.fx('kitchen') $$,
  'cannot delete duty_type referenced by active plan',
  '23503'
);

-- Open a draft copying plan2 (Ada -> Kitchen, Cy -> Kitchen), also add Ada -> Tea to draft.
-- Then retire Kitchen as admin:
-- - active plan2 loses Ada->Kitchen & Cy->Kitchen (active_cleared = 2)
-- - open draft3 loses Ada->Kitchen & Cy->Kitchen (draft_cleared = 2), keeps Ada->Tea
-- - archived plan1 keeps Ada->Kitchen untouched!
select pg_temp.remember('plan3', public.create_duty_plan_draft(pg_temp.fx('plan2'), 'Week 3'));
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  values (pg_temp.fx('plan3'), pg_temp.fx('tea'), pg_temp.fx('ada'));

select public.retire_duty_type(pg_temp.fx('kitchen'), true) as retire_res \gset
select pg_temp.assert_eq((:'retire_res'::jsonb ->> 'active_cleared')::int, 2, 'retire clears 2 active assignments');
select pg_temp.assert_eq((:'retire_res'::jsonb ->> 'draft_cleared')::int, 2, 'retire clears 2 draft assignments');
select pg_temp.assert_rows(
  format($$ select (e ->> 'student_id')::bigint, e -> 'duty_type_ids'
            from jsonb_array_elements(%L::jsonb -> 'affected_students') e $$, :'retire_res'),
  format($$ values (%s::bigint, '[]'::jsonb), (%s::bigint, '[]'::jsonb) $$,
         pg_temp.fx('ada'), pg_temp.fx('cy')),
  'retire returns affected active students with remaining duties'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('plan1') and duty_type_id = pg_temp.fx('kitchen')),
  1::bigint,
  'archived plan assignments are untouched when retiring a duty type'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('plan3') and duty_type_id = pg_temp.fx('tea')),
  1::bigint,
  'unrelated draft assignments remain when retiring another duty type'
);

-- Staff can discard (delete) the open draft cleanly.
delete from public.duty_plans where id = pg_temp.fx('plan3');
select pg_temp.assert(
  not exists (select 1 from public.duty_plans where id = pg_temp.fx('plan3')),
  'staff can discard open draft'
);

-- Copying an archived plan omits BOTH retired Duty types and inactive Students simultaneously.
-- Kitchen is retired, and we deactivate Ben before copying plan1 (which had Ada->Kitchen, Ada->Tea, Ben->Tea).
select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('ben');
select pg_temp.act_as(:'staff2');

select pg_temp.remember('plan4', public.create_duty_plan_draft(pg_temp.fx('plan1'), null));
select pg_temp.assert_rows(
  format($$ select duty_type_id, student_id from public.duty_assignments where duty_plan_id = %s $$, pg_temp.fx('plan4')),
  format($$ values (%s::bigint, %s::bigint) $$,
         pg_temp.fx('tea'), pg_temp.fx('ada')),
  'copying archived plan omits both retired duty types and inactive students'
);

-- Cannot copy an archived plan when a draft (plan4) is already open (23505).
select pg_temp.assert_raises(
  $$ select public.create_duty_plan_draft(pg_temp.fx('plan1'), null) $$,
  'cannot copy archived plan while another draft is open',
  '23505'
);

-- Student account still sees zero archived plans even after plans are archived.
select pg_temp.act_as(:'student_account');
select pg_temp.assert_eq(
  (select count(*) from public.duty_plans where status = 'archived'),
  0::bigint,
  'linked student sees zero archived duty_plans'
);

-- Reactivate Ben before cascade-delete check below.
select pg_temp.act_as_owner();
update public.students set is_active = true where id = pg_temp.fx('ben');

-- Deleting a Student cascades their duty_assignments even on archived/active plans.
select pg_temp.act_as_owner();
delete from public.students where id = pg_temp.fx('ben');
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where student_id = pg_temp.fx('ben')),
  0::bigint,
  'deleting a student cascades duty_assignments across all plans'
);

-- Deleting a Staff user who published an archived plan nulls published_by without violating
-- the publish_state CHECK constraint or immutability trigger.
delete from auth.users where id = :'staff1';
select pg_temp.assert(
  (select published_by is null and published_at is not null from public.duty_plans where id = pg_temp.fx('plan1')),
  'deleting publisher profile sets published_by to null cleanly on archived plan'
);

-- The `duties.privileged_op` guard bypass is trusted only in the table owner's context (the
-- security-definer publish/retire RPCs): a Staff session that sets the flag itself stays guarded.
select set_config('duties.privileged_op', 'publish', true);
select pg_temp.act_as_staff();
select pg_temp.assert(
  not public.duties_privileged_op('publish', 'public.duty_plans'::regclass),
  'a Staff session setting duties.privileged_op is not trusted by the guards'
);
select pg_temp.act_as_owner();
select pg_temp.assert(
  public.duties_privileged_op('publish', 'public.duty_plans'::regclass),
  'the table owner (security-definer RPC context) is trusted by the guards'
);
select set_config('duties.privileged_op', '', true);

-- ─────────────────────────────────────────────────────────────
-- Atomic set_draft_student_duties RPC (Spec #147, Ticket #152):
-- ─────────────────────────────────────────────────────────────
-- Setup: plan4 is currently an open draft (Ada -> Tea), plan2 is active, plan1 is archived,
-- Kitchen is retired, Tea is active, Ada & Cy are active, inactive_s is inactive.
-- Add a fresh active Duty type 'Hallway' so we can test replace & multi-duty cleanly.
select pg_temp.act_as_owner();
insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Hallway'), 'HP1', 'Sweep hallway', 4);
select pg_temp.remember('hallway', (select max(id) from public.duty_types));

-- Authorization: anon, pending, unlinked student, and linked active Student account are rejected.
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('tea')]) $$,
  'anon cannot call set_draft_student_duties',
  '42501'
);

select pg_temp.act_as_pending();
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('tea')]) $$,
  'pending user cannot call set_draft_student_duties',
  '42501'
);

select pg_temp.act_as_student_role();
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('tea')]) $$,
  'unlinked student cannot call set_draft_student_duties',
  '42501'
);

select pg_temp.act_as(:'student_account');
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('tea')]) $$,
  'linked student cannot call set_draft_student_duties',
  '42501'
);

-- Staff atomic replace (single), multi-duty with duplicates, and clear ({}).
select pg_temp.act_as(:'staff2');

-- Replace Ada's Tea with Hallway atomically in one call.
select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('hallway')]);
select pg_temp.assert_rows(
  format($$ select duty_type_id from public.duty_assignments where duty_plan_id = %s and student_id = %s $$,
         pg_temp.fx('plan4'), pg_temp.fx('ada')),
  format($$ values (%s::bigint) $$, pg_temp.fx('hallway')),
  'set_draft_student_duties atomically replaces single duty'
);

-- Set multiple duties with duplicate IDs -> deduplicated cleanly.
select public.set_draft_student_duties(
  pg_temp.fx('plan4'),
  pg_temp.fx('ada'),
  array[pg_temp.fx('tea'), pg_temp.fx('hallway'), pg_temp.fx('tea')]
);
select pg_temp.assert_rows(
  format($$ select duty_type_id from public.duty_assignments where duty_plan_id = %s and student_id = %s $$,
         pg_temp.fx('plan4'), pg_temp.fx('ada')),
  format($$ values (%s::bigint), (%s::bigint) $$, pg_temp.fx('tea'), pg_temp.fx('hallway')),
  'set_draft_student_duties sets multiple duties and deduplicates input IDs'
);

-- Assign Cy to Tea as well to ensure setting Ada does not disturb other Students.
select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('cy'), array[pg_temp.fx('tea')]);

-- Clear Ada via empty array ({}), leaving Cy untouched.
select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), '{}'::bigint[]);
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('plan4') and student_id = pg_temp.fx('ada')),
  0::bigint,
  'set_draft_student_duties clears all assignments with empty array'
);
select pg_temp.assert_rows(
  format($$ select duty_type_id from public.duty_assignments where duty_plan_id = %s and student_id = %s $$,
         pg_temp.fx('plan4'), pg_temp.fx('cy')),
  format($$ values (%s::bigint) $$, pg_temp.fx('tea')),
  'clearing one student leaves other students in the draft untouched'
);

-- Clearing a now-inactive Student is allowed! Deactivate Cy while Cy is on plan4, then clear Cy.
select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('cy');
select pg_temp.act_as(:'staff2');

-- Non-empty set for now-inactive Cy is rejected (22023) without deleting Cy's existing row.
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('cy'), array[pg_temp.fx('hallway')]) $$,
  'non-empty set rejects inactive student without partial delete',
  '22023'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('plan4') and student_id = pg_temp.fx('cy')),
  1::bigint,
  'rejected set_draft_student_duties leaves existing assignments intact (atomic)'
);

-- Empty array clears now-inactive Cy cleanly.
select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('cy'), '{}'::bigint[]);
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('plan4') and student_id = pg_temp.fx('cy')),
  0::bigint,
  'empty array clears a now-inactive student from the draft'
);

-- Reject inactive_s on non-empty set (22023).
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('inactive_s'), array[pg_temp.fx('tea')]) $$,
  'cannot assign duties to an inactive student',
  '22023'
);

-- Reject retired Duty type (Kitchen) on non-empty set (22023), leaving Ada's prior assignment intact.
select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('tea')]);
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('hallway'), pg_temp.fx('kitchen')]) $$,
  'retired duty type in array is rejected atomically',
  '22023'
);
select pg_temp.assert_rows(
  format($$ select duty_type_id from public.duty_assignments where duty_plan_id = %s and student_id = %s $$,
         pg_temp.fx('plan4'), pg_temp.fx('ada')),
  format($$ values (%s::bigint) $$, pg_temp.fx('tea')),
  'retired duty rejection does not alter prior draft assignments'
);

-- Reject missing Duty type (23503), NULL element in array (23503), and missing Student (23503).
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[999999999::bigint]) $$,
  'missing duty type id is rejected',
  '23503'
);
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), pg_temp.fx('ada'), array[pg_temp.fx('tea'), null::bigint]) $$,
  'null duty type id element is rejected',
  '23503'
);
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan4'), 999999999::bigint, '{}'::bigint[]) $$,
  'missing student id is rejected',
  '23503'
);

-- Reject non-draft plans: active (plan2), archived (plan1), and missing plan (P0002).
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan2'), pg_temp.fx('ada'), array[pg_temp.fx('tea')]) $$,
  'active plan cannot be edited via set_draft_student_duties',
  'P0002'
);
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(pg_temp.fx('plan1'), pg_temp.fx('ada'), '{}'::bigint[]) $$,
  'archived plan cannot be edited via set_draft_student_duties',
  'P0002'
);
select pg_temp.assert_raises(
  $$ select public.set_draft_student_duties(999999999::bigint, pg_temp.fx('ada'), '{}'::bigint[]) $$,
  'missing plan id is rejected',
  'P0002'
);

-- ─────────────────────────────────────────────────────────────
-- public_id on duty_plans: draft/past-round/publish/edit RPCs, direct insert, constraints, immutability, and link rewriting.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

insert into public.duty_types (facility_id, name, code, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Duty PublicId'), 'DPID', 1)
  returning pg_temp.remember('dp_type', id);
select pg_temp.remember('dp_stu', pg_temp.create_student('Duty', 'PublicId'));

select pg_temp.act_as_staff() as dp_staff \gset
select pg_temp.remember('dp_draft_1', public.create_duty_plan_draft(null, 'Draft PublicId'));

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.duty_plans where id = pg_temp.fx('dp_draft_1')),
  'create_duty_plan_draft auto-populates a valid public_id'
);

insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
values (pg_temp.fx('dp_draft_1'), pg_temp.fx('dp_type'), pg_temp.fx('dp_stu'));

do $$
declare
  v_draft_pub text := (select public_id from public.duty_plans where id = pg_temp.fx('dp_draft_1'));
  v_past_id   bigint;
  v_past_pub  text;
  v_updated   timestamptz;
begin
  perform public.publish_duty_plan_draft();
  perform pg_temp.assert_eq(
    (select public_id from public.duty_plans where id = pg_temp.fx('dp_draft_1')),
    v_draft_pub,
    'publish_duty_plan_draft preserves public_id'
  );

  v_past_id := public.record_duty_plan_past_round(
    'Past Round PublicId',
    now() - interval '7 days',
    jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('dp_stu'), 'duty_type_id', pg_temp.fx('dp_type')))
  );
  perform pg_temp.remember('dp_past', v_past_id);
  v_past_pub := (select public_id from public.duty_plans where id = v_past_id);
  perform pg_temp.assert(
    v_past_pub ~ '^[0-9a-hjkmnp-tv-z]{6}$' and v_past_pub <> v_draft_pub,
    'record_duty_plan_past_round auto-populates a valid, distinct public_id'
  );

  select updated_at into v_updated from public.duty_plans where id = v_past_id;
  perform public.edit_published_duty_plan(
    v_past_id,
    v_updated,
    'Past Round Edited',
    now() - interval '8 days',
    jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('dp_stu'), 'duty_type_id', pg_temp.fx('dp_type')))
  );
  perform pg_temp.assert_eq(
    (select public_id from public.duty_plans where id = v_past_id),
    v_past_pub,
    'edit_published_duty_plan preserves public_id'
  );
end $$;

-- Direct draft insert: preserves explicit valid public_id, rejects invalid/duplicate, and prevents update.
select pg_temp.act_as_owner();
insert into public.duty_plans (facility_id, status, title, public_id)
values (pg_temp.default_facility_id(), 'draft', 'Explicit Draft', 'd7x2m8')
  returning pg_temp.remember('dp_explicit', id);

select pg_temp.assert_eq(
  (select public_id from public.duty_plans where id = pg_temp.fx('dp_explicit')), 'd7x2m8',
  'duty_plans direct insert preserves valid explicit public_id'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (facility_id, status, title, public_id) values (pg_temp.default_facility_id(), 'draft', 'Bad Upper', 'D7X2M8') $$,
  'duty_plans uppercase public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (facility_id, status, title, public_id) values (pg_temp.default_facility_id(), 'draft', 'Bad Char', 'i12345') $$,
  'duty_plans disallowed char in public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (facility_id, status, title, public_id) values (pg_temp.default_facility_id(), 'draft', 'Bad Short', 'abc12') $$,
  'duty_plans short public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (facility_id, status, title, public_id) values (pg_temp.default_facility_id(), 'draft', 'Dup Id', 'd7x2m8') $$,
  'duty_plans duplicate public_id fails UNIQUE constraint', '23505'
);

-- Updating other draft columns succeeds; updating duty_plans.public_id is rejected.
select pg_temp.act_as(:'dp_staff');
update public.duty_plans set title = 'Updated Draft' where id = pg_temp.fx('dp_explicit');
select pg_temp.assert_eq(
  (select title from public.duty_plans where id = pg_temp.fx('dp_explicit')), 'Updated Draft',
  'updating other duty_plans columns succeeds with immutability trigger'
);
select pg_temp.assert_raises(
  format($$ update public.duty_plans set public_id = 'm8n7p6' where id = %s $$, pg_temp.fx('dp_explicit')),
  'updating duty_plans.public_id is rejected', '23514'
);

-- Notification and scheduled_notification link rewriting for /duties/<id>.
select pg_temp.act_as_owner();
do $$
declare
  v_plan_id  bigint := pg_temp.fx('dp_past');
  v_plan_pub text := (select public_id from public.duty_plans where id = v_plan_id);
  v_staff    uuid := pg_temp.create_user('staff');
  v_n1       bigint;
  v_n2       bigint;
  v_n3       bigint;
  v_n4       bigint;
  v_n5       bigint;
  v_s1       bigint;
  v_s2       bigint;
begin
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/' || v_plan_id) returning id into v_n1;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/' || v_plan_id || '/edit?tab=1#top') returning id into v_n2;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/999999999') returning id into v_n3;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/archive') returning id into v_n4;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/draft') returning id into v_n5;

  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('duties', 'test', 'user', v_staff, '/duties/' || v_plan_id || '/edit', now()) returning id into v_s1;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('duties', 'test', 'user', v_staff, '/duties/999999999', now()) returning id into v_s2;

  perform public.rewrite_entity_notification_links('/duties', 'public.duty_plans');

  perform pg_temp.assert_eq((select link from public.notifications where id = v_n1),
    '/duties/' || v_plan_pub, 'rewrites exact /duties/<id> notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n2),
    '/duties/' || v_plan_pub || '/edit?tab=1#top', 'preserves subpath, query, and hash on /duties/<id>/edit');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n3),
    '/duties/999999999', 'leaves missing target /duties/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n4),
    '/duties/archive', 'leaves /duties/archive untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n5),
    '/duties/draft', 'leaves /duties/draft untouched');

  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s1),
    '/duties/' || v_plan_pub || '/edit', 'rewrites scheduled_notifications /duties/<id>/edit');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s2),
    '/duties/999999999', 'leaves scheduled_notifications missing target untouched');
end $$;
