-- Planned rounds (ADR 0018): scheduling the shared draft to publish itself at a future time.

select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Kitchen'), 'KP1', null, 1);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Active'));

-- Staff schedules the shared draft: it becomes a Planned round and the draft slot is free again.
select pg_temp.act_as_staff() as staff1 \gset
select pg_temp.remember('draft1', public.create_duty_plan_draft(null, 'February'));
select public.set_draft_student_duties(pg_temp.fx('draft1'), pg_temp.fx('ada'), array[pg_temp.fx('kitchen')]::bigint[]);

select public.schedule_duty_plan_draft('2099-02-01 00:00+00');

select pg_temp.assert_eq(
  (select status::text from public.duty_plans where id = pg_temp.fx('draft1')),
  'planned',
  'scheduling the draft makes it a Planned round'
);
select pg_temp.assert_eq(
  (select published_at from public.duty_plans where id = pg_temp.fx('draft1')),
  '2099-02-01 00:00+00'::timestamptz,
  'the Planned round keeps the chosen publish time'
);
select pg_temp.assert(
  public.create_duty_plan_draft(null, 'March') is not null,
  'a new draft can be started once the previous one is scheduled'
);

-- Scheduling refuses what publishing would refuse, a time not in the future, and a taken publish time.
-- (The 'March' draft from above is now the open draft.)
select pg_temp.remember('draft2', (select id from public.duty_plans where status = 'draft'));
select pg_temp.assert_raises(
  $$ select public.schedule_duty_plan_draft(now() - interval '1 minute') $$,
  'a publish time in the past is refused',
  '22023'
);
select pg_temp.assert_raises(
  $$ select public.schedule_duty_plan_draft('2099-02-01 00:00+00') $$,
  'two Planned rounds cannot share a publish time',
  '23505'
);
select pg_temp.act_as_owner();
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Active'));
select pg_temp.act_as(:'staff1');
select public.set_draft_student_duties(pg_temp.fx('draft2'), pg_temp.fx('ben'), array[pg_temp.fx('kitchen')]::bigint[]);
select pg_temp.act_as_owner();
update public.students set is_active = false where id = pg_temp.fx('ben');
select pg_temp.act_as(:'staff1');
select pg_temp.assert_raises(
  $$ select public.schedule_duty_plan_draft('2099-03-01 00:00+00') $$,
  'a draft with an inactive Student cannot be scheduled',
  '23514'
);
