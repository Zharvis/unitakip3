-- Undoing a fair-assign (#337): undo_duty_fair_assign removes exactly the given pairs from the
-- open draft, however many there are, and nothing from any other plan.

select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Kitchen'), 'UK1', null, 1);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));
insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Hallway'), 'UH1', null, 2);
select pg_temp.remember('hallway', (select max(id) from public.duty_types));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Undo'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Undo'));
select pg_temp.remember('cy', pg_temp.create_student('Cy', 'Undo'));

-- A Planned round holding Ada on Kitchen, then the open draft with all three.
select pg_temp.act_as_staff() as staff1 \gset
select pg_temp.remember('planned', public.create_duty_plan_draft(null, 'Planned'));
select public.set_draft_student_duties(pg_temp.fx('planned'), pg_temp.fx('ada'), array[pg_temp.fx('kitchen')]::bigint[]);
select public.schedule_duty_plan_draft('2099-05-01 00:00+00');

select pg_temp.remember('draft', public.create_duty_plan_draft(null, 'Draft'));
select public.set_draft_student_duties(pg_temp.fx('draft'), pg_temp.fx('ada'), array[pg_temp.fx('kitchen'), pg_temp.fx('hallway')]::bigint[]);
select public.set_draft_student_duties(pg_temp.fx('draft'), pg_temp.fx('ben'), array[pg_temp.fx('kitchen')]::bigint[]);
select public.set_draft_student_duties(pg_temp.fx('draft'), pg_temp.fx('cy'), array[pg_temp.fx('hallway')]::bigint[]);

-- Ada's Kitchen and Ben's Kitchen go, among thousands of pairs that match nothing; Ada's Hallway
-- (given since) and Cy's stay.
select public.undo_duty_fair_assign(
  pg_temp.fx('draft'),
  array[pg_temp.fx('ada'), pg_temp.fx('ben')] || array(select 900000000 + g from generate_series(1, 5000) g)::bigint[],
  array[pg_temp.fx('kitchen'), pg_temp.fx('kitchen')] || array(select pg_temp.fx('kitchen') from generate_series(1, 5000))::bigint[]
);
select pg_temp.assert_rows(
  $$ select student_id, duty_type_id from public.duty_assignments where duty_plan_id = pg_temp.fx('draft') order by 1, 2 $$,
  format($$ values (%s::bigint, %s::bigint), (%s, %s) $$,
    pg_temp.fx('ada'), pg_temp.fx('hallway'), pg_temp.fx('cy'), pg_temp.fx('hallway')),
  'undo removes exactly the given pairs from the draft'
);

-- The Planned round is not the draft: the same call on it changes nothing.
select public.undo_duty_fair_assign(pg_temp.fx('planned'), array[pg_temp.fx('ada')]::bigint[], array[pg_temp.fx('kitchen')]::bigint[]);
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('planned')),
  1::bigint,
  'undo leaves a plan that is not the draft alone'
);

-- A Guest's call on the draft changes nothing.
select pg_temp.create_guest() as guest \gset
select pg_temp.act_as(:'guest');
select public.undo_duty_fair_assign(pg_temp.fx('draft'), array[pg_temp.fx('ada')]::bigint[], array[pg_temp.fx('hallway')]::bigint[]);
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('draft')),
  2::bigint,
  'a Guest cannot undo a fair-assign'
);

-- Signed-out callers can't run it.
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  $$ select public.undo_duty_fair_assign(1, array[1]::bigint[], array[1]::bigint[]) $$,
  'anon cannot call undo_duty_fair_assign',
  '42501'
);
