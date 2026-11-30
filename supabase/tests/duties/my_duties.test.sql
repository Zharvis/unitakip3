-- Student My duties RPC (Spec #134, Ticket #138):
-- - my_duties() resolves the caller strictly via current_student_id() and returns only the
--   caller's own Duties on the single `active` Duty plan, ordered by Duty type (position, name, id).
-- - Draft and archived plans, other Students' Duties, and unassigned Duties are never returned.
-- - Co-assigned partners include ONLY active Students on the same Duty in the active plan,
--   excluding self and inactive Students, and exposing ONLY { first_name, last_name }.
-- - anon cannot execute my_duties(); pending, unlinked student, inactive student, staff, and
--   admin callers receive zero rows.
-- - Direct SELECTs on public.students (other Students), duty_plans, duty_assignments, and
--   duty_types remain strictly closed for Student accounts.

-- Clear any seeded duty plans in this test's rolled-back transaction so singleton slots start empty.
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

-- Fixtures: four active Duty types in explicit display order (10, 20, 30, 40).
insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Kitchen'), 'KM1', E'Wipe counters\nTake out bins', 10);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));

insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Tea'), 'TM1', null, 20);
select pg_temp.remember('tea', (select max(id) from public.duty_types));

insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Hallway'), 'HM1', 'Sweep stairs', 30);
select pg_temp.remember('hallway', (select max(id) from public.duty_types));

insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Garden'), 'GM1', 'Water plants', 40);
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

-- 1. Before any active plan exists: even with an open draft assigning Ada, my_duties() is empty.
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

-- 2. Publish Plan 1: Ada sees Kitchen (with partners Ben, Cem, Dana) then Tea (solo),
--    ordered by Duty type (position, name, id). Hallway (Eve) and Garden (unassigned) are hidden.
select pg_temp.act_as(:'staff1'::uuid);
select public.publish_duty_plan_draft();

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$
    select
      duty_type_id,
      duty_description,
      duty_position,
      plan_id,
      plan_title,
      published_at is not null as has_published_at,
      partners
    from public.my_duties()
  $$,
  $$
    values
      (
        pg_temp.fx('kitchen'),
        E'Wipe counters\nTake out bins',
        10,
        pg_temp.fx('plan1'),
        'Autumn Rota',
        true,
        '[
          {"first_name": "Ben", "last_name": "Parker"},
          {"first_name": "Cem", "last_name": "Yilmaz"},
          {"first_name": "Dana", "last_name": "Scully"}
        ]'::jsonb
      ),
      (
        pg_temp.fx('tea'),
        null::text,
        20,
        pg_temp.fx('plan1'),
        'Autumn Rota',
        true,
        '[]'::jsonb
      )
  $$,
  'active Student sees only own active Duties in display order with active partners excluding self'
);

-- Verify partner objects contain strictly first_name and last_name keys (no ids, notes, etc.).
select pg_temp.assert_rows(
  $$
    select distinct k
    from public.my_duties() d,
         jsonb_array_elements(d.partners) elem,
         jsonb_object_keys(elem) k
    order by k
  $$,
  $$ values ('first_name'), ('last_name') $$,
  'partner objects expose only first_name and last_name keys'
);

-- Eve sees only Hallway solo (no partners, does not see Kitchen or Tea).
select pg_temp.act_as(:'eve_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id, partners from public.my_duties() $$,
  $$ values (pg_temp.fx('hallway'), '[]'::jsonb) $$,
  'other Student sees only their own Duty with empty partners when solo'
);

-- 3. Direct table RLS remains strictly closed for Student accounts.
select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.students),
  1::bigint,
  'students RLS still exposes only the Student account''s own row (partners stay hidden)'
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

-- 4. Deactivating a co-assigned partner hides them immediately from active partners,
--    and the deactivated Student's own account receives zero rows.
select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('dana');

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_eq(
  (select partners from public.my_duties() where duty_type_id = pg_temp.fx('kitchen')),
  '[{"first_name": "Ben", "last_name": "Parker"}, {"first_name": "Cem", "last_name": "Yilmaz"}]'::jsonb,
  'inactive co-assigned partner is excluded from partners list'
);

select pg_temp.act_as(:'dana_user'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'inactive Student account receives zero rows from my_duties()'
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
  $$ select duty_type_id, plan_id from public.my_duties() $$,
  $$ values (pg_temp.fx('kitchen'), pg_temp.fx('plan1')), (pg_temp.fx('tea'), pg_temp.fx('plan1')) $$,
  'open draft does not leak into my_duties() before publish'
);

-- 6. Publishing Plan 2 archives Plan 1: Ada sees only Plan 2, never archived Plan 1;
--    Eve now has zero duties on the active plan and gets zero rows.
select pg_temp.act_as(:'staff1'::uuid);
select public.publish_duty_plan_draft();

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id, plan_id, plan_title from public.my_duties() $$,
  $$
    values
      (pg_temp.fx('hallway'), pg_temp.fx('plan2'), 'Winter Rota'),
      (pg_temp.fx('garden'),  pg_temp.fx('plan2'), 'Winter Rota')
  $$,
  'after publishing Plan 2, my_duties() returns only Plan 2 and never archived Plan 1'
);

select pg_temp.act_as(:'eve_user'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'active Student with no assignments on the active plan gets zero rows'
);

-- 7. Reordering Duty types updates the ordering returned by my_duties().
select pg_temp.act_as_admin() as admin1 \gset
select public.move_duty_type(pg_temp.fx('garden'), true);

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('garden')), (pg_temp.fx('hallway')) $$,
  'my_duties() follows updated Duty type display order'
);

-- 8. Retiring a Duty type removes it from my_duties().
select pg_temp.act_as(:'admin1'::uuid);
select public.retire_duty_type(pg_temp.fx('garden'), true);

select pg_temp.act_as(:'ada_user'::uuid);
select pg_temp.assert_rows(
  $$ select duty_type_id from public.my_duties() $$,
  $$ values (pg_temp.fx('hallway')) $$,
  'retiring a Duty type removes it from my_duties()'
);

-- 9. Role boundaries: anon cannot execute; pending, unlinked student, staff, and admin get 0 rows.
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  'select * from public.my_duties()',
  'anon cannot execute my_duties()',
  '42501'
);

select pg_temp.act_as_pending();
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'pending user receives zero rows from my_duties()'
);

select pg_temp.act_as_student_role();
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'unlinked student user receives zero rows from my_duties()'
);

select pg_temp.act_as(:'staff1'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'staff user receives zero rows from my_duties()'
);

select pg_temp.act_as(:'admin1'::uuid);
select pg_temp.assert_eq(
  (select count(*) from public.my_duties()),
  0::bigint,
  'admin user receives zero rows from my_duties()'
);
