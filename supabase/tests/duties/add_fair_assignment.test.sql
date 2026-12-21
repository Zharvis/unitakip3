-- Coverage's + (#365): add_duty_fair_assignment gives a Student with no Duty in the open draft one
-- Duty, and refuses with unique_violation once the Student holds any assignment there, whichever
-- Duty type it is, so two presses on different Duty types never both land on one Student.

select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Kitchen'), 'AK1', null, 1);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));
insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Hallway'), 'AH1', null, 2);
select pg_temp.remember('hallway', (select max(id) from public.duty_types));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Plus'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Plus'));

select pg_temp.act_as_staff() as staff1 \gset
select pg_temp.remember('draft', public.create_duty_plan_draft(null, 'Draft'));

-- Ada has no Duty: Kitchen lands.
select public.add_duty_fair_assignment(pg_temp.fx('draft'), pg_temp.fx('ada'), pg_temp.fx('kitchen'));
select pg_temp.assert_rows(
  $$ select student_id, duty_type_id from public.duty_assignments where duty_plan_id = pg_temp.fx('draft') $$,
  format($$ values (%s::bigint, %s::bigint) $$, pg_temp.fx('ada'), pg_temp.fx('kitchen')),
  'a Student with no Duty gets the pressed Duty type'
);

-- Ada now holds Kitchen: a press on Hallway that picked her too is refused.
select pg_temp.assert_raises(
  format($$ select public.add_duty_fair_assignment(%s, %s, %s) $$,
    pg_temp.fx('draft'), pg_temp.fx('ada'), pg_temp.fx('hallway')),
  'a Student who already holds a Duty in the draft is refused on another Duty type',
  '23505'
);

-- Only the open draft takes it.
select public.schedule_duty_plan_draft('2099-05-01 00:00+00');
select pg_temp.assert_raises(
  format($$ select public.add_duty_fair_assignment(%s, %s, %s) $$,
    pg_temp.fx('draft'), pg_temp.fx('ben'), pg_temp.fx('kitchen')),
  'a plan that is not the open draft is refused',
  'P0002'
);

-- Signed-out callers can't run it.
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  $$ select public.add_duty_fair_assignment(1, 1, 1) $$,
  'anon cannot call add_duty_fair_assignment',
  '42501'
);
