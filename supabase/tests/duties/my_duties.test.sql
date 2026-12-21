-- Student-account Duties RPCs (ADR 0006; Issue #220):
-- - my_duties() resolves the caller strictly via current_student_id() and returns only the
--   caller's own active Duty ids and names on the single `active` Duty plan, in canonical order.
-- - duty_plan_overview() resolves the caller strictly via current_student_id() and returns every
--   active Duty type on the active Duty plan with active Student assignees exposing ONLY
--   { first_name, last_name, is_me }.
-- - Draft and archived plans, inactive Students, and retired Duty types never leak.
-- - anon cannot execute either RPC; pending, unlinked student, inactive student, staff, and
--   admin callers receive zero rows.
-- - Direct SELECTs on public.students (other Students), duty_plans, duty_assignments, and
--   duty_types remain strictly closed for Student accounts.

-- Clear any seeded duty plans in this test's rolled-back transaction so singleton slots start empty.
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

-- Fixtures: four active Duty types in explicit display order (10, 20, 30, 40).
select pg_temp.unique_name('Kitchen') as kitchen_name \gset
select pg_temp.unique_name('Tea')     as tea_name     \gset
select pg_temp.unique_name('Hallway') as hallway_name \gset
select pg_temp.unique_name('Garden')  as garden_name  \gset

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), :'kitchen_name', 'KM1', E'Wipe counters\nTake out bins', 10);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), :'tea_name', 'TM1', null, 20);
select pg_temp.remember('tea', (select max(id) from public.duty_types));

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), :'hallway_name', 'HM1', 'Sweep stairs', 30);
select pg_temp.remember('hallway', (select max(id) from public.duty_types));

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), :'garden_name', 'GM1', 'Water plants', 40);
select pg_temp.remember('garden', (select max(id) from public.duty_types));

-- Fixtures: five Students (all active initially) and linked Student accounts.
select pg_temp.remember('ada',  pg_temp.create_student('Ada',  'Lovelace'));
select pg_temp.remember('ben',  pg_temp.create_student('Ben',  'Parker'));
select pg_temp.remember('cem',  pg_temp.create_student('Cem',  'Yilmaz'));
select pg_temp.remember('dana', pg_temp.create_student('Dana', 'Scully'));
select pg_temp.remember('eve',  pg_temp.create_student('Eve',  'Adams'));

select pg_temp.create_student_account(pg_temp.fx('ada'))  as ada_user  \gset
select pg_temp.create_student_account(pg_temp.fx('dana')) as dana_user \gset
select pg_temp.create_student_account(pg_temp.fx('eve'))  as eve_user  \gset

-- 1. Before any active plan exists: even with an open draft assigning Ada, both RPCs are empty.
select pg_temp.act_as_staff() as staff1 \gset
select pg_temp.remember('plan1', public.create_duty_plan_draft(null, 'Autumn Rota'));
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id) values
  (pg_temp.fx('plan1'), pg_temp.fx('tea'),     pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('cem')),
  (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('ben')),
  (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('dana')),
  (pg_temp.fx('plan1'), pg_temp.fx('hallway'), pg_temp.fx('eve'));

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'draft plan is invisible to Student account via my_duties()'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_plan_overview()),
  0::bigint,
  'draft plan is invisible to Student account via duty_plan_overview()'
);

-- 2. Publish Plan 1:
--    - my_duties() returns ONLY Ada's own Duties (id + name) in display order.
--    - duty_plan_overview() returns active assignees with ONLY { first_name, last_name, is_me }.
select pg_temp.act_as(:'staff1'::uuid);
select public.publish_duty_plan_draft();

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id, duty_name from public.my_duties() $$,
  format(
    'values (%s, %L), (%s, %L)',
    pg_temp.fx('kitchen'), :'kitchen_name',
    pg_temp.fx('tea'),     :'tea_name'
  ),
  'my_duties() returns only the caller''s own active Duties (id and name) in display order'
);

-- Verify duty_plan_overview() assignee objects expose strictly first_name, is_me, last_name.
select pg_temp.assert_rows(
  $$
    select distinct k
    from public.duty_plan_overview() d,
         jsonb_array_elements(d.assignees) elem,
         jsonb_object_keys(elem) k
    where d.duty_type_id in (pg_temp.fx('kitchen'), pg_temp.fx('tea'), pg_temp.fx('hallway'), pg_temp.fx('garden'))
    order by k
  $$,
  $$ values ('first_name'), ('is_me'), ('last_name') $$,
  'duty_plan_overview() assignees expose only first_name, is_me, and last_name keys'
);

select pg_temp.assert_eq(
  (select assignees from public.duty_plan_overview() where duty_type_id = pg_temp.fx('kitchen')),
  '[
    {"first_name": "Ada",  "last_name": "Lovelace", "is_me": true},
    {"first_name": "Ben",  "last_name": "Parker",   "is_me": false},
    {"first_name": "Dana", "last_name": "Scully",   "is_me": false},
    {"first_name": "Cem",  "last_name": "Yilmaz",   "is_me": false}
  ]'::jsonb,
  'duty_plan_overview() returns active assignees on Kitchen with caller flagged is_me'
);

-- Eve sees only Hallway in my_duties().
select pg_temp.act_as(:'eve_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id, duty_name from public.my_duties() $$,
  format('values (%s, %L)', pg_temp.fx('hallway'), :'hallway_name'),
  'other Student sees only their own Duty in my_duties()'
);

-- 3. Direct table RLS remains strictly closed for Student accounts.
select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.students),
  1::bigint,
  'students RLS still exposes only the Student account''s own row'
);
select pg_temp.assert_eq(
  (select id from public.students),
  pg_temp.fx('ada'),
  'students RLS row is strictly the caller''s own Student'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_plans),
  0::bigint,
  'Student account cannot read duty_plans directly'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments),
  0::bigint,
  'Student account cannot read duty_assignments directly'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_types),
  0::bigint,
  'Student account cannot read duty_types directly'
);

-- 4. Deactivating Dana hides Dana from duty_plan_overview() assignees immediately,
--    and Dana's own account receives zero rows from both RPCs.
select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('dana');

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_eq(
  (select assignees from public.duty_plan_overview() where duty_type_id = pg_temp.fx('kitchen')),
  '[
    {"first_name": "Ada", "last_name": "Lovelace", "is_me": true},
    {"first_name": "Ben", "last_name": "Parker",   "is_me": false},
    {"first_name": "Cem", "last_name": "Yilmaz",   "is_me": false}
  ]'::jsonb,
  'inactive Student is excluded from duty_plan_overview() assignees'
);

select pg_temp.act_as(:'dana_user'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'inactive Student account receives zero rows from my_duties()'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_plan_overview()),
  0::bigint,
  'inactive Student account receives zero rows from duty_plan_overview()'
);

-- 5. An open draft modifying assignments does not affect my_duties() until published.
select pg_temp.act_as(:'staff1'::uuid);
select pg_temp.remember('plan2', public.create_duty_plan_draft(null, 'Winter Rota'));
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id) values
  (pg_temp.fx('plan2'), pg_temp.fx('hallway'), pg_temp.fx('ada')),
  (pg_temp.fx('plan2'), pg_temp.fx('garden'),  pg_temp.fx('ada')),
  (pg_temp.fx('plan2'), pg_temp.fx('kitchen'), pg_temp.fx('ben'));

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('kitchen')), (pg_temp.fx('tea')) $$,
  'open draft does not leak into my_duties() before publish'
);

-- 6. Publishing Plan 2 archives Plan 1: Ada sees only Plan 2, never archived Plan 1;
--    Eve now has zero duties on the active plan and gets zero rows from my_duties().
select pg_temp.act_as(:'staff1'::uuid);
select public.publish_duty_plan_draft();

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('hallway')), (pg_temp.fx('garden')) $$,
  'after publishing Plan 2, my_duties() returns only Plan 2 and never archived Plan 1'
);

select pg_temp.act_as(:'eve_user'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'active Student with no assignments on the active plan gets zero rows from my_duties()'
);

-- 7. Reordering Duty types updates the ordering returned by my_duties().
select pg_temp.act_as_facility_admin() as admin1 \gset
select public.move_duty_type(pg_temp.fx('garden'), true);

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('garden')), (pg_temp.fx('hallway')) $$,
  'my_duties() follows updated Duty type display order'
);

-- 8. Retiring a Duty type removes it from both my_duties() and duty_plan_overview().
select pg_temp.act_as(:'admin1'::uuid);
select public.retire_duty_type(pg_temp.fx('garden'), true);

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('hallway')) $$,
  'retiring a Duty type removes it from my_duties()'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_plan_overview() where duty_type_id = pg_temp.fx('garden')),
  0::bigint,
  'retiring a Duty type removes it from duty_plan_overview()'
);

-- 9. Role boundaries: anon cannot execute; pending, unlinked student, staff, and admin get 0 rows.
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  'select * from public.my_duties()',
  'anon cannot execute my_duties()',
  '42501'
);
select pg_temp.assert_raises(
  'select * from public.duty_plan_overview()',
  'anon cannot execute duty_plan_overview()',
  '42501'
);

select pg_temp.act_as_pending();
select pg_temp.assert_eq((select count(*) from public.my_duties()), 0::bigint, 'pending user receives zero rows from my_duties()');
select pg_temp.assert_eq((select count(*) from public.duty_plan_overview()), 0::bigint, 'pending user receives zero rows from duty_plan_overview()');

select pg_temp.act_as_student_role();
select pg_temp.assert_eq((select count(*) from public.my_duties()), 0::bigint, 'unlinked student user receives zero rows from my_duties()');
select pg_temp.assert_eq((select count(*) from public.duty_plan_overview()), 0::bigint, 'unlinked student user receives zero rows from duty_plan_overview()');

select pg_temp.act_as(:'staff1'::uuid);
select pg_temp.assert_eq((select count(*) from public.my_duties()), 0::bigint, 'staff user receives zero rows from my_duties()');
select pg_temp.assert_eq((select count(*) from public.duty_plan_overview()), 0::bigint, 'staff user receives zero rows from duty_plan_overview()');

select pg_temp.act_as(:'admin1'::uuid);
select pg_temp.assert_eq((select count(*) from public.my_duties()), 0::bigint, 'admin user receives zero rows from my_duties()');
select pg_temp.assert_eq((select count(*) from public.duty_plan_overview()), 0::bigint, 'admin user receives zero rows from duty_plan_overview()');

-- 10. Reps (#367): both RPCs return the kind; a Rep has no Duty area and comes after every Duty
--     area whatever its position, and Student accounts still see only the same columns.
select pg_temp.act_as_owner();
select pg_temp.unique_name('Class rep') as rep_name \gset
insert into public.duty_types (facility_id, name, code, kind, position)
  values (pg_temp.default_facility_id(), :'rep_name', 'CR1', 'rep', 1);
select pg_temp.remember('rep', (select max(id) from public.duty_types));

select pg_temp.act_as(:'staff1'::uuid);
select pg_temp.remember('plan3', public.create_duty_plan_draft(null, 'Spring Rota'));
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id) values
  (pg_temp.fx('plan3'), pg_temp.fx('rep'),     pg_temp.fx('ada')),
  (pg_temp.fx('plan3'), pg_temp.fx('hallway'), pg_temp.fx('ada'));
select public.publish_duty_plan_draft();

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_eq(
  (select array_agg(format('%s:%s', duty_type_id, kind)) from public.my_duties()),
  array[format('%s:duty', pg_temp.fx('hallway')), format('%s:rep', pg_temp.fx('rep'))],
  'my_duties() returns the kind, the Rep after every Duty'
);
select pg_temp.assert_eq(
  (select (array_agg(duty_type_id))[count(*)] from public.duty_plan_overview()),
  pg_temp.fx('rep'),
  'duty_plan_overview() puts the Rep after every Duty area'
);
select pg_temp.assert_eq(
  (select count(*) from public.duty_plan_overview() where kind = 'duty'),
  (select count(*) from public.duty_plan_overview() where area_id is not null),
  'duty_plan_overview() returns every Duty with kind duty and its Duty area'
);
select pg_temp.assert_rows(
  $$ select kind, area_id, area_name, assignees from public.duty_plan_overview() where duty_type_id = pg_temp.fx('rep') $$,
  $$ values ('rep', null::bigint, null::text, '[{"first_name": "Ada", "last_name": "Lovelace", "is_me": true}]'::jsonb) $$,
  'duty_plan_overview() returns the Rep with its kind, no Duty area, and its holders'
);
