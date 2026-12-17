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

-- The scheduler publishes a Planned round once its time has come, like a manual publish, and
-- queues the Duties Notifications for the Students whose Duties changed.
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  public.publish_due_planned_rounds('2099-01-31 23:59+00'),
  0,
  'nothing publishes before its time'
);
select pg_temp.assert_eq(
  (select status::text from public.duty_plans where id = pg_temp.fx('draft1')),
  'planned',
  'a Planned round waits for its publish time'
);
select pg_temp.assert_eq(
  public.publish_due_planned_rounds('2099-02-01 00:03+00'),
  1,
  'the due Planned round is published'
);
select pg_temp.assert_eq(
  (select status::text || ' ' || published_at::text from public.duty_plans where id = pg_temp.fx('draft1')),
  'active ' || '2099-02-01 00:00+00'::timestamptz::text,
  'it becomes active with its scheduled publish time'
);
select pg_temp.assert_rows(
  $$ select kind, audience_entity_id, params->'dutyNames', link, settle_key, send_at
     from public.scheduled_notifications where module = 'duties' $$,
  format(
    $$ values ('duties_updated', %s::bigint, jsonb_build_array((select name from public.duty_types where id = %s)),
               '/me/duties', 'duties:student:%s', '2099-02-01 00:03+00'::timestamptz) $$,
    pg_temp.fx('ada'), pg_temp.fx('kitchen'), pg_temp.fx('ada')
  ),
  'Ada is notified of her new Duty when the scheduler publishes'
);

-- Catching up: two overdue Planned rounds publish in order, the earlier one ends up archived, and
-- Students are notified once, comparing the plan before the catch-up with the final one.
insert into public.duty_types (facility_id, name, code, description, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Tea'), 'TP1', null, 2);
select pg_temp.remember('tea', (select max(id) from public.duty_types));
select pg_temp.remember('cy', pg_temp.create_student('Cy', 'Active'));
delete from public.scheduled_notifications where module = 'duties';

select pg_temp.act_as(:'staff1');
delete from public.duty_plans where id = pg_temp.fx('draft2');
select pg_temp.remember('round_a', public.create_duty_plan_draft(null, 'March'));
select public.set_draft_student_duties(pg_temp.fx('round_a'), pg_temp.fx('ada'), array[pg_temp.fx('tea')]::bigint[]);
select public.schedule_duty_plan_draft('2099-03-01 00:00+00');
select pg_temp.remember('round_b', public.create_duty_plan_draft(null, 'April'));
select public.set_draft_student_duties(pg_temp.fx('round_b'), pg_temp.fx('ada'), array[pg_temp.fx('kitchen')]::bigint[]);
select public.set_draft_student_duties(pg_temp.fx('round_b'), pg_temp.fx('cy'), array[pg_temp.fx('tea')]::bigint[]);
select public.schedule_duty_plan_draft('2099-04-01 00:00+00');

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  public.publish_due_planned_rounds('2099-04-02 00:00+00'),
  2,
  'both overdue Planned rounds are published'
);
select pg_temp.assert_rows(
  format($$ select id, status::text from public.duty_plans where id in (%s, %s, %s) $$,
    pg_temp.fx('draft1'), pg_temp.fx('round_a'), pg_temp.fx('round_b')),
  format($$ values (%s::bigint, 'archived'), (%s, 'archived'), (%s, 'active') $$,
    pg_temp.fx('draft1'), pg_temp.fx('round_a'), pg_temp.fx('round_b')),
  'the earlier rounds are archived and the latest is active'
);
select pg_temp.assert_rows(
  $$ select audience_entity_id, kind from public.scheduled_notifications where module = 'duties' $$,
  format($$ values (%s::bigint, 'duties_updated') $$, pg_temp.fx('cy')),
  'only Cy is notified: Ada ends with the Duty she started with'
);

-- Retiring a Duty type clears it from Planned rounds straight away, as from the draft.
select pg_temp.act_as(:'staff1');
select pg_temp.remember('round_c', public.create_duty_plan_draft(null, 'May'));
select public.set_draft_student_duties(pg_temp.fx('round_c'), pg_temp.fx('ada'), array[pg_temp.fx('kitchen')]::bigint[]);
select public.set_draft_student_duties(pg_temp.fx('round_c'), pg_temp.fx('cy'), array[pg_temp.fx('tea')]::bigint[]);
select public.schedule_duty_plan_draft('2099-05-01 00:00+00');
select pg_temp.act_as_facility_admin();
select public.retire_duty_type(pg_temp.fx('tea'), true);
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select student_id, duty_type_id from public.duty_assignments where duty_plan_id = %s $$, pg_temp.fx('round_c')),
  format($$ values (%s::bigint, %s::bigint) $$, pg_temp.fx('ada'), pg_temp.fx('kitchen')),
  'the retired Duty type is gone from the Planned round, the rest stays'
);

-- A Student deactivated while on a Planned round is published as is, flagged like on the active plan.
update public.students set is_active = false where id = pg_temp.fx('ada');
select pg_temp.assert_eq(
  public.publish_due_planned_rounds('2099-05-01 00:00+00'),
  1,
  'a Planned round with a deactivated Student still publishes'
);
select pg_temp.assert(
  exists (select 1 from public.duty_assignments
          where duty_plan_id = pg_temp.fx('round_c') and student_id = pg_temp.fx('ada')),
  'the deactivated Student stays on the published plan'
);
update public.students set is_active = true where id = pg_temp.fx('ada');

-- Only staff schedule, and only the scheduler (never a signed-in User) publishes due rounds.
select pg_temp.act_as_student_role();
select pg_temp.assert_raises(
  $$ select public.schedule_duty_plan_draft('2099-06-01 00:00+00') $$,
  'a Student account cannot schedule a Duty plan',
  '42501'
);
select pg_temp.act_as(:'staff1');
select pg_temp.assert_raises(
  $$ select public.publish_due_planned_rounds() $$,
  'staff cannot run the scheduler themselves',
  '42501'
);

-- Staff edit a Planned round in place: a new future publish time is kept, a past one refused,
-- and a stale edit refused. Editing it notifies nobody.
select pg_temp.remember('round_d', public.create_duty_plan_draft(null, 'June'));
select public.set_draft_student_duties(pg_temp.fx('round_d'), pg_temp.fx('cy'), array[pg_temp.fx('kitchen')]::bigint[]);
select public.schedule_duty_plan_draft('2099-06-01 00:00+00');
select updated_at as round_d_loaded from public.duty_plans where id = pg_temp.fx('round_d') \gset

select pg_temp.assert_eq(
  public.edit_published_duty_plan(pg_temp.fx('round_d'), :'round_d_loaded', 'June (moved)', '2099-06-02 00:00+00', null)
    -> 'changed_students',
  '[]'::jsonb,
  'editing a Planned round notifies nobody'
);
select pg_temp.assert_eq(
  (select title || ' ' || published_at::text from public.duty_plans where id = pg_temp.fx('round_d')),
  'June (moved) ' || '2099-06-02 00:00+00'::timestamptz::text,
  'a Planned round can be renamed and moved to another future time'
);
select pg_temp.assert_raises(
  $$ select public.edit_published_duty_plan(pg_temp.fx('round_d'),
       (select updated_at from public.duty_plans where id = pg_temp.fx('round_d')),
       null, now() - interval '1 day', null) $$,
  'a Planned round cannot be moved into the past',
  '22023'
);
select pg_temp.assert_raises(
  -- An editor opened before the last save holds an older updated_at (now() is fixed in this transaction).
  format($$ select public.edit_published_duty_plan(%s, %L::timestamptz - interval '1 second', 'Stale', null, null) $$,
    pg_temp.fx('round_d'), :'round_d_loaded'),
  'a stale edit of a Planned round is refused',
  'DP409'
);

-- Unscheduling turns a Planned round back into the shared draft, but only when no draft is open.
select pg_temp.remember('blocking_draft', public.create_duty_plan_draft(null, 'Blocking'));
select pg_temp.assert_raises(
  format($$ select public.unschedule_planned_round(%s, %L) $$,
    pg_temp.fx('round_d'), (select updated_at from public.duty_plans where id = pg_temp.fx('round_d'))),
  'a Planned round cannot be unscheduled while a draft is open',
  '23505'
);
delete from public.duty_plans where id = pg_temp.fx('blocking_draft');
select public.unschedule_planned_round(
  pg_temp.fx('round_d'), (select updated_at from public.duty_plans where id = pg_temp.fx('round_d'))
);
select pg_temp.assert_eq(
  (select status::text || ' ' || coalesce(published_at::text, '-') || ' ' || coalesce(published_by::text, '-')
   from public.duty_plans where id = pg_temp.fx('round_d')),
  'draft - -',
  'the unscheduled round is the shared draft again, with no publish time'
);

-- Publish now: a Planned round is published at once like a manual publish, notifying changed Students.
select public.schedule_duty_plan_draft('2099-06-01 00:00+00');
select pg_temp.act_as_owner();
delete from public.scheduled_notifications where module = 'duties';
select pg_temp.act_as(:'staff1');
select pg_temp.assert_eq(
  (select array_agg((e ->> 'student_id')::bigint order by (e ->> 'student_id')::bigint)
   from jsonb_array_elements(public.publish_planned_round_now(
     pg_temp.fx('round_d'), (select updated_at from public.duty_plans where id = pg_temp.fx('round_d'))
   ) -> 'changed_students') e),
  array[pg_temp.fx('ada'), pg_temp.fx('cy')]::bigint[],
  'Publish now returns the Students whose Duties changed (Ada loses Kitchen, Cy gains it), for the app to notify'
);
select pg_temp.assert_eq(
  (select status::text || ' ' || (published_at >= now())::text from public.duty_plans where id = pg_temp.fx('round_d')),
  'active true',
  'Publish now makes the round active with the current time as its publish time'
);
select pg_temp.assert_eq(
  (select status::text from public.duty_plans where id = pg_temp.fx('round_c')),
  'archived',
  'the previously active plan is archived'
);

-- Deleting a Planned round removes it and its assignments; nobody is notified.
select pg_temp.remember('round_e', public.create_duty_plan_draft(null, 'July'));
select public.set_draft_student_duties(pg_temp.fx('round_e'), pg_temp.fx('cy'), array[pg_temp.fx('kitchen')]::bigint[]);
select public.schedule_duty_plan_draft('2099-07-01 00:00+00');
select public.delete_planned_round(
  pg_temp.fx('round_e'), (select updated_at from public.duty_plans where id = pg_temp.fx('round_e'))
);
select pg_temp.act_as_owner();
select pg_temp.assert(
  not exists (select 1 from public.duty_plans where id = pg_temp.fx('round_e'))
  and not exists (select 1 from public.duty_assignments where duty_plan_id = pg_temp.fx('round_e')),
  'the deleted Planned round and its assignments are gone'
);

-- Staff can't change a Planned round directly, only through these commands.
select pg_temp.act_as(:'staff1');
select pg_temp.remember('round_f', public.create_duty_plan_draft(null, 'August'));
select public.set_draft_student_duties(pg_temp.fx('round_f'), pg_temp.fx('cy'), array[pg_temp.fx('kitchen')]::bigint[]);
select public.schedule_duty_plan_draft('2099-08-01 00:00+00');
update public.duty_plans set title = 'Sneaky' where id = pg_temp.fx('round_f');
delete from public.duty_assignments where duty_plan_id = pg_temp.fx('round_f');
select pg_temp.assert_eq(
  (select title || ' ' || (select count(*) from public.duty_assignments where duty_plan_id = pg_temp.fx('round_f'))
   from public.duty_plans where id = pg_temp.fx('round_f')),
  'August 1',
  'direct writes to a Planned round change nothing'
);

-- pg_cron publishes due Planned rounds every minute.
select pg_temp.act_as_owner();
select pg_temp.assert(
  exists (select 1 from cron.job
          where jobname = 'publish-due-planned-rounds'
            and schedule = '* * * * *'
            and command = 'select public.publish_due_planned_rounds()'),
  'the publish-due-planned-rounds pg_cron job runs every minute'
);
