-- Reps (#366, ADR 0020): a Duty type is created as a Duty or a Rep and can't switch afterwards.
-- A Duty has a Duty area and a Rep has none; codes stay unique across both kinds; Reps reorder
-- among Reps; deleting a Duty area leaves Reps alone; a Rep in a plan keeps its place in the
-- per-Student snapshots publishing diffs.

select pg_temp.act_as_facility_admin();

insert into public.duty_types (name, code, kind, position)
  values (pg_temp.unique_name('Floor rep'), 'FR', 'rep', 1);
select pg_temp.remember('floor', (select max(id) from public.duty_types));
insert into public.duty_types (name, code, kind, position)
  values (pg_temp.unique_name('Class rep'), 'CR', 'rep', 2);
select pg_temp.remember('class', (select max(id) from public.duty_types));
insert into public.duty_types (name, code, position)
  values (pg_temp.unique_name('Hall sweep'), 'HSW', 1);
select pg_temp.remember('hall', (select max(id) from public.duty_types));

-- Kind defaults to Duty, and a Duty lands in the default Duty area; a Rep has no Duty area.
select pg_temp.assert_eq(
  (select kind || ':' || (area_id is not null)::text from public.duty_types where id = pg_temp.fx('hall')),
  'duty:true', 'a Duty type defaults to kind duty in the default Duty area'
);
select pg_temp.assert_eq(
  (select kind || ':' || (area_id is null)::text from public.duty_types where id = pg_temp.fx('floor')),
  'rep:true', 'a Rep is stored without a Duty area'
);

-- The kind can't change after insert, either way.
select pg_temp.assert_raises(
  format('update public.duty_types set kind = %L, area_id = (select id from public.duty_areas where is_default and facility_id = pg_temp.default_facility_id()) where id = %s', 'duty', pg_temp.fx('floor')),
  'a Rep cannot become a Duty', '55000'
);
select pg_temp.assert_raises(
  format('update public.duty_types set kind = %L, area_id = null where id = %s', 'rep', pg_temp.fx('hall')),
  'a Duty cannot become a Rep', '55000'
);

-- A Duty must have a Duty area and a Rep must have none.
select pg_temp.assert_raises(
  format('update public.duty_types set area_id = null where id = %s', pg_temp.fx('hall')),
  'a Duty cannot drop its Duty area', '23514'
);
select pg_temp.assert_raises(
  format('update public.duty_types set area_id = (select area_id from public.duty_types where id = %s) where id = %s', pg_temp.fx('hall'), pg_temp.fx('floor')),
  'a Rep cannot get a Duty area', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_types (name, code, kind) values ('Bad kind', 'BK', 'boss') $$,
  'kind is duty or rep', '23514'
);

-- Codes are unique across Duties and Reps.
select pg_temp.assert_raises(
  $$ insert into public.duty_types (name, code, kind) values ('Another rep', 'HSW', 'rep') $$,
  'a Rep cannot reuse a Duty code', '23505'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_types (name, code) values ('Another duty', 'FR') $$,
  'a Duty cannot reuse a Rep code', '23505'
);

-- Reps reorder among Reps.
select pg_temp.assert(public.move_duty_type(pg_temp.fx('class'), true), 'a Rep moves up among Reps');
select pg_temp.assert_eq(
  (select array_agg(id order by position, name, id) from public.duty_types
   where kind = 'rep' and id in (pg_temp.fx('floor'), pg_temp.fx('class'))),
  array[pg_temp.fx('class'), pg_temp.fx('floor')]::bigint[],
  'Class rep now comes before Floor rep'
);
select pg_temp.assert(not public.move_duty_type(pg_temp.fx('class'), true), 'the first Rep moves up no further');

-- Deleting a Duty area leaves Reps untouched.
insert into public.duty_areas (name, position) values (pg_temp.unique_name('Garden'), 99);
select pg_temp.remember('garden', (select max(id) from public.duty_areas));
insert into public.duty_types (name, code, area_id, position)
  values (pg_temp.unique_name('Weeding'), 'WDG', pg_temp.fx('garden'), 1);
create temporary table reps_before on commit drop as
  select id, area_id, position from public.duty_types where kind = 'rep';
select public.delete_duty_area(pg_temp.fx('garden'));
select pg_temp.assert_rows(
  'select id, area_id, position from public.duty_types where kind = ''rep'' order by id',
  'select id, area_id, position from reps_before order by id',
  'deleting a Duty area leaves every Rep where it was'
);

-- A Rep in a plan stays in the per-Student snapshot that publishing diffs, after the Duties.
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Rep'));
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_staff();
select pg_temp.remember('plan', public.create_duty_plan_draft(null, 'Reps week'));
select public.set_draft_student_duties(pg_temp.fx('plan'), pg_temp.fx('ada'), array[pg_temp.fx('floor'), pg_temp.fx('hall')]::bigint[]);
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select (e -> 'duty_type_ids')::text from jsonb_array_elements(public.duty_plan_student_sets(pg_temp.fx('plan'))) e
   where (e ->> 'student_id')::bigint = pg_temp.fx('ada')),
  format('[%s, %s]', pg_temp.fx('hall'), pg_temp.fx('floor')),
  'the snapshot lists the Duty first and the Rep last'
);

-- Retiring a Duty type from the active plan keeps a Rep its holder still has in their snapshot,
-- so the notice to them lists what remains.
select pg_temp.act_as_staff();
select public.publish_duty_plan_draft();
select pg_temp.act_as_facility_admin();
select pg_temp.assert_eq(
  (select (e -> 'duty_type_ids')::text from jsonb_array_elements(
     public.retire_duty_type(pg_temp.fx('hall'), true) -> 'affected_students') e
   where (e ->> 'student_id')::bigint = pg_temp.fx('ada')),
  format('[%s]', pg_temp.fx('floor')),
  'a Student who loses a retired Duty keeps their Rep in the affected snapshot'
);
