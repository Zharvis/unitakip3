-- Duties Core History auditing (Spec #134, Ticket #139):
-- - Creating, editing (title, adding/removing assignments), and discarding an unpublished draft
--   write ZERO entries to audit_log.
-- - Publishing a Duty plan writes:
--   * one `duty_plans` insert entry (with title, published_at, covered/unassigned active Duty
--     type counts, and assigned Student count) attributed to the publishing Staff member;
--   * one `duty_assignments` entry per changed Student (insert for newly assigned, update with
--     before/after Duty type IDs and preserved names for changed, delete for cleared), storing
--     `student_id` as a JSON number so Student History filters and mentionedIds work;
--   * ZERO `duty_assignments` entries for unchanged Students.
-- - Retiring a Duty type writes:
--   * one `duty_assignments` delete entry per Student removed from the active plan, with
--     `student_id` as a JSON number and the retired Duty type's name snapshot preserved;
--   * ZERO `duty_assignments` entries for draft-only or unused Duty type retirements.
-- - Existing publish_duty_plan_draft() and retire_duty_type() return shapes stay intact.

-- Clear any seeded duty plans in this test's rolled-back transaction so singleton slots start empty.
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

-- Fixtures: three active Duty types (one will remain unassigned on plan 1) and three active Students.
insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Kitchen'), 'KA1', 'Wipe counters', 1);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));
select name as kitchen_name from public.duty_types where id = pg_temp.fx('kitchen') \gset

insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Tea'), 'TA1', 'Make tea', 2);
select pg_temp.remember('tea', (select max(id) from public.duty_types));
select name as tea_name from public.duty_types where id = pg_temp.fx('tea') \gset

insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Hallway'), 'HA1', 'Sweep hallway', 3);
select pg_temp.remember('hallway', (select max(id) from public.duty_types));
select name as hallway_name from public.duty_types where id = pg_temp.fx('hallway') \gset

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Audit'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Audit'));
select pg_temp.remember('cy', pg_temp.create_student('Cy', 'Audit'));

-- Baseline audit_log high-water mark so assertions isolate this test's rows cleanly.
select coalesce(max(id), 0) as mark0 from public.audit_log \gset

-- 1. Creating, editing, and discarding an unpublished draft write ZERO audit_log entries.
select pg_temp.act_as_staff() as staff1 \gset
select email as staff1_email from public.profiles where id = :'staff1' \gset

select pg_temp.remember('draft_discarded', public.create_duty_plan_draft(null, 'Temporary Draft'));
update public.duty_plans set title = 'Edited Draft' where id = pg_temp.fx('draft_discarded');
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id) values
  (pg_temp.fx('draft_discarded'), pg_temp.fx('kitchen'), pg_temp.fx('ada')),
  (pg_temp.fx('draft_discarded'), pg_temp.fx('tea'), pg_temp.fx('ben'));
select public.set_draft_student_duties(
  pg_temp.fx('draft_discarded'),
  pg_temp.fx('ada'),
  array[pg_temp.fx('hallway'), pg_temp.fx('tea')]
);
select public.set_draft_student_duties(
  pg_temp.fx('draft_discarded'),
  pg_temp.fx('ada'),
  '{}'::bigint[]
);
delete from public.duty_assignments
  where duty_plan_id = pg_temp.fx('draft_discarded') and student_id = pg_temp.fx('ben');
delete from public.duty_plans where id = pg_temp.fx('draft_discarded');

select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where id > :'mark0'::bigint and table_name in ('duty_plans', 'duty_assignments')),
  0::bigint,
  'creating, editing, and discarding an unpublished draft writes zero audit_log rows'
);

-- 2. First publish: Ada -> Kitchen & Tea, Ben -> Tea, Cy -> none, Hallway -> unassigned.
select pg_temp.remember('plan1', public.create_duty_plan_draft(null, 'December 2026'));
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id) values
  (pg_temp.fx('plan1'), pg_temp.fx('kitchen'), pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('tea'), pg_temp.fx('ada')),
  (pg_temp.fx('plan1'), pg_temp.fx('tea'), pg_temp.fx('ben'));

-- Still zero audit rows before publish!
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where id > :'mark0'::bigint and table_name in ('duty_plans', 'duty_assignments')),
  0::bigint,
  'draft edits before publish write zero audit_log rows'
);

select public.publish_duty_plan_draft() as pub1 \gset
select pg_temp.assert_eq((:'pub1'::jsonb ->> 'plan_id')::bigint, pg_temp.fx('plan1'), 'publish_duty_plan_draft preserves plan_id');

-- Expected active Duty type count (including any seeded non-retired types in the DB) minus 2 covered = unassigned.
select (select count(*)::int from public.duty_types where retired_at is null) - 2 as expected_unassigned_1 \gset

-- Exactly one duty_plans insert row with title, published_at, coverage counts, and actor attribution.
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where id > :'mark0'::bigint and table_name = 'duty_plans' and row_id = pg_temp.fx('plan1')),
  1::bigint,
  'first publish writes exactly one duty_plans audit row'
);
select pg_temp.assert_rows(
  format($$ select action, actor_id, actor_email, old_data is null,
                   new_data ->> 'title',
                   (new_data ->> 'published_at') is not null,
                   (new_data ->> 'covered_duty_type_count')::int,
                   (new_data ->> 'unassigned_duty_type_count')::int,
                   (new_data ->> 'assigned_student_count')::int
            from public.audit_log
            where id > %s and table_name = 'duty_plans' and row_id = %s $$,
         :'mark0', pg_temp.fx('plan1')),
  format($$ values ('insert', %L::uuid, %L, true, 'December 2026', true, 2, %s, 2) $$,
         :'staff1', :'staff1_email', :'expected_unassigned_1'),
  'first publish duty_plans snapshot captures title, published_at, counts, and actor'
);

-- Exactly two duty_assignments rows (Ada & Ben inserted; Cy unchanged -> no row).
select pg_temp.assert_rows(
  format($$ select row_id, action, actor_id, old_data is null,
                   jsonb_typeof(new_data -> 'student_id'),
                   (new_data ->> 'student_id')::bigint,
                   new_data ->> 'duty_plan_title',
                   new_data -> 'duty_type_ids',
                   new_data -> 'duty_names'
            from public.audit_log
            where id > %s and table_name = 'duty_assignments' $$, :'mark0'),
  format($$ values (%s::bigint, 'insert', %L::uuid, true, 'number', %s::bigint, 'December 2026',
                    jsonb_build_array(%s, %s), jsonb_build_array(%L, %L)),
                   (%s::bigint, 'insert', %L::uuid, true, 'number', %s::bigint, 'December 2026',
                    jsonb_build_array(%s), jsonb_build_array(%L)) $$,
         pg_temp.fx('ada'), :'staff1', pg_temp.fx('ada'), pg_temp.fx('kitchen'), pg_temp.fx('tea'), :'kitchen_name', :'tea_name',
         pg_temp.fx('ben'), :'staff1', pg_temp.fx('ben'), pg_temp.fx('tea'), :'tea_name'),
  'first publish writes insert duty_assignments rows with numeric student_id and duty names, skipping unchanged Cy'
);

-- 3. Second publish as staff2:
--    - Ada keeps Kitchen & Tea (unchanged -> ZERO audit rows!)
--    - Ben moves from Tea -> Kitchen (update with before/after IDs and names!)
--    - Cy stays empty -> wait, let's give Cy Hallway (insert) and clear Ben instead?
--    Let's test ALL FOUR outcomes in one publish!
--      * Ada: Kitchen + Tea -> Kitchen only (UPDATE)
--      * Ben: Tea -> none (DELETE / cleared)
--      * Cy: none -> Hallway (INSERT)
--    And add a 4th student Dan on Tea in plan1? Easier: test unchanged student in publish 3!
select coalesce(max(id), 0) as mark1 from public.audit_log \gset

select pg_temp.act_as_staff() as staff2 \gset
select pg_temp.remember('plan2', public.create_duty_plan_draft(pg_temp.fx('plan1'), 'January 2027'));
-- Edit plan2: remove Ada from Tea, remove Ben from Tea, add Cy to Hallway.
delete from public.duty_assignments
  where duty_plan_id = pg_temp.fx('plan2') and student_id = pg_temp.fx('ada') and duty_type_id = pg_temp.fx('tea');
delete from public.duty_assignments
  where duty_plan_id = pg_temp.fx('plan2') and student_id = pg_temp.fx('ben');
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  values (pg_temp.fx('plan2'), pg_temp.fx('hallway'), pg_temp.fx('cy'));

select public.publish_duty_plan_draft() as pub2 \gset
select pg_temp.assert_eq((:'pub2'::jsonb ->> 'archived_plan_id')::bigint, pg_temp.fx('plan1'), 'second publish archives plan1');

-- Verify plan2 duty_plans entry.
select pg_temp.assert_eq(
  (select (new_data ->> 'archived_plan_id')::bigint from public.audit_log
   where id > :'mark1'::bigint and table_name = 'duty_plans' and row_id = pg_temp.fx('plan2')),
  pg_temp.fx('plan1'),
  'second publish duty_plans entry records archived_plan_id'
);

-- Verify Ada (update), Ben (delete), Cy (insert).
select pg_temp.assert_rows(
  format($$ select row_id, action, actor_id,
                   old_data -> 'duty_type_ids', old_data -> 'duty_names',
                   new_data -> 'duty_type_ids', new_data -> 'duty_names',
                   jsonb_typeof(coalesce(new_data, old_data) -> 'student_id')
            from public.audit_log
            where id > %s and table_name = 'duty_assignments' $$, :'mark1'),
  format($$ values (%s::bigint, 'update', %L::uuid,
                    jsonb_build_array(%s, %s), jsonb_build_array(%L, %L),
                    jsonb_build_array(%s), jsonb_build_array(%L), 'number'),
                   (%s::bigint, 'delete', %L::uuid,
                    jsonb_build_array(%s), jsonb_build_array(%L),
                    null::jsonb, null::jsonb, 'number'),
                   (%s::bigint, 'insert', %L::uuid,
                    null::jsonb, null::jsonb,
                    jsonb_build_array(%s), jsonb_build_array(%L), 'number') $$,
         pg_temp.fx('ada'), :'staff2', pg_temp.fx('kitchen'), pg_temp.fx('tea'), :'kitchen_name', :'tea_name',
         pg_temp.fx('kitchen'), :'kitchen_name',
         pg_temp.fx('ben'), :'staff2', pg_temp.fx('tea'), :'tea_name',
         pg_temp.fx('cy'), :'staff2', pg_temp.fx('hallway'), :'hallway_name'),
  'second publish logs update for Ada, delete for cleared Ben, and insert for Cy'
);

-- 4. Third publish copying plan2 with only a new title (no assignment changes for Ada, Ben, or Cy):
--    Writes 1 duty_plans entry and ZERO duty_assignments entries!
select coalesce(max(id), 0) as mark2 from public.audit_log \gset

select pg_temp.remember('plan3', public.create_duty_plan_draft(pg_temp.fx('plan2'), null));
select public.publish_duty_plan_draft() as pub3 \gset

select pg_temp.assert_eq(
  (select count(*) from public.audit_log where id > :'mark2'::bigint and table_name = 'duty_plans'),
  1::bigint,
  'publishing an untitled copy still logs the duty_plans entry'
);
select pg_temp.assert(
  (select (new_data -> 'title') = 'null'::jsonb from public.audit_log
   where id > :'mark2'::bigint and table_name = 'duty_plans' and row_id = pg_temp.fx('plan3')),
  'untitled published plan records null title in audit_log'
);
select pg_temp.assert_eq(
  (select count(*) from public.audit_log where id > :'mark2'::bigint and table_name = 'duty_assignments'),
  0::bigint,
  'unchanged students produce zero duty_assignments audit entries on publish'
);

-- 5. Retiring a Duty type:
--    Open a draft assigning Ben -> Tea (Tea is ONLY in the draft, NOT on active plan3).
--    Retiring Tea as admin clears the draft assignment, writes the duty_types update via trigger,
--    and writes ZERO duty_assignments audit rows!
select pg_temp.remember('draft4', public.create_duty_plan_draft(pg_temp.fx('plan3'), 'Draft 4'));
insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
  values (pg_temp.fx('draft4'), pg_temp.fx('tea'), pg_temp.fx('ben'));

select coalesce(max(id), 0) as mark3 from public.audit_log \gset

select pg_temp.act_as_admin() as admin \gset
select email as admin_email from public.profiles where id = :'admin' \gset
select public.retire_duty_type(pg_temp.fx('tea'), true) as retire_tea \gset

select pg_temp.assert_eq((:'retire_tea'::jsonb ->> 'active_cleared')::int, 0, 'retiring draft-only duty clears 0 active');
select pg_temp.assert_eq((:'retire_tea'::jsonb ->> 'draft_cleared')::int, 1, 'retiring draft-only duty clears 1 draft');
select pg_temp.assert_eq(
  (select count(*) from public.audit_log where id > :'mark3'::bigint and table_name = 'duty_assignments'),
  0::bigint,
  'draft-only duty type retirement writes zero duty_assignments audit rows'
);
select pg_temp.assert_eq(
  (select count(*) from public.audit_log where id > :'mark3'::bigint and table_name = 'duty_types' and row_id = pg_temp.fx('tea')),
  1::bigint,
  'retiring duty type still logs duty_types update via trigger'
);

-- 6. Retiring Kitchen (which is on BOTH active plan3 for Ada AND draft4 for Ada):
--    Writes ONE duty_assignments delete row for Ada with preserved Kitchen name snapshot,
--    numeric student_id, and reason = 'duty_type_retired' (NOT two rows for active + draft!).
select coalesce(max(id), 0) as mark4 from public.audit_log \gset

select public.retire_duty_type(pg_temp.fx('kitchen'), true) as retire_kitchen \gset
select pg_temp.assert_eq((:'retire_kitchen'::jsonb ->> 'active_cleared')::int, 1, 'retiring active duty clears 1 active');
select pg_temp.assert_eq((:'retire_kitchen'::jsonb ->> 'draft_cleared')::int, 1, 'retiring active duty clears 1 draft');

select pg_temp.assert_rows(
  format($$ select row_id, action, actor_id, actor_email, new_data is null,
                   jsonb_typeof(old_data -> 'student_id'),
                   (old_data ->> 'student_id')::bigint,
                   old_data -> 'duty_type_ids',
                   old_data -> 'duty_names',
                   old_data ->> 'duty_type_name',
                   old_data ->> 'reason'
            from public.audit_log
            where id > %s and table_name = 'duty_assignments' $$, :'mark4'),
  format($$ values (%s::bigint, 'delete', %L::uuid, %L, true, 'number', %s::bigint,
                    jsonb_build_array(%s), jsonb_build_array(%L), %L, 'duty_type_retired') $$,
         pg_temp.fx('ada'), :'admin', :'admin_email', pg_temp.fx('ada'),
         pg_temp.fx('kitchen'), :'kitchen_name', :'kitchen_name'),
  'retiring active duty type writes one duty_assignments delete row with preserved name snapshot'
);

-- Verify Student History filter expression (`new_data->>'student_id' = <id> or old_data->>'student_id' = <id>`)
-- matches Ada's insert, update, and retirement delete entries cleanly!
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
   where id > :'mark0'::bigint
     and table_name = 'duty_assignments'
     and (new_data ->> 'student_id' = pg_temp.fx('ada')::text
          or old_data ->> 'student_id' = pg_temp.fx('ada')::text)),
  3::bigint,
  'student history JSON filter finds all 3 duty_assignments entries for Ada (insert, update, retire delete)'
);

-- 7. Duty plan write helpers (Ticket #245) can be called on their own by later Duty plan write
--    functions (record, edit, delete). They are internal: client roles can't execute them.
select pg_temp.act_as_owner();

select pg_temp.assert(
  not has_function_privilege('authenticated', 'public.duty_plan_student_sets(bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.duty_plan_student_changes(jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.duty_changes_for_active_students(jsonb)', 'execute')
  and not has_function_privilege('authenticated',
    'public.log_duty_plan_change(text, bigint, jsonb, jsonb, jsonb, bigint, text, bigint, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.duty_plan_audit_snapshot(bigint)', 'execute')
  and not has_function_privilege('anon',
    'public.edit_published_duty_plan(bigint, timestamptz, text, timestamptz, jsonb)', 'execute'),
  'Duty plan write helpers are not executable by client roles'
);
select pg_temp.assert(
  to_regprocedure('public.log_duty_plan_change(text, bigint, jsonb, jsonb, jsonb, bigint, text, bigint, text)') is null,
  'log_duty_plan_change has only the variant with a reason'
);

-- Archived plan1 keeps Ada -> Kitchen & Tea and Ben -> Tea (retiring only clears active/draft plans).
select public.duty_plan_student_sets(pg_temp.fx('plan1')) as plan1_sets \gset
select pg_temp.assert_eq(
  :'plan1_sets'::jsonb,
  jsonb_build_array(
    jsonb_build_object('student_id', pg_temp.fx('ada'),
      'duty_type_ids', jsonb_build_array(pg_temp.fx('kitchen'), pg_temp.fx('tea')),
      'duty_names', jsonb_build_array(:'kitchen_name'::text, :'tea_name'::text)),
    jsonb_build_object('student_id', pg_temp.fx('ben'),
      'duty_type_ids', jsonb_build_array(pg_temp.fx('tea')),
      'duty_names', jsonb_build_array(:'tea_name'::text))
  ),
  'duty_plan_student_sets snapshots each Student''s Duty types and names in canonical Duty order'
);
select pg_temp.assert_eq(
  public.duty_plan_student_sets(null),
  '[]'::jsonb,
  'duty_plan_student_sets of no plan is empty'
);

-- After: Ada -> Hallway only (update), Ben unchanged, Cy -> Tea (insert).
select jsonb_build_array(
  jsonb_build_object('student_id', pg_temp.fx('ada'),
    'duty_type_ids', jsonb_build_array(pg_temp.fx('hallway')),
    'duty_names', jsonb_build_array(:'hallway_name'::text)),
  jsonb_build_object('student_id', pg_temp.fx('ben'),
    'duty_type_ids', jsonb_build_array(pg_temp.fx('tea')),
    'duty_names', jsonb_build_array(:'tea_name'::text)),
  jsonb_build_object('student_id', pg_temp.fx('cy'),
    'duty_type_ids', jsonb_build_array(pg_temp.fx('tea')),
    'duty_names', jsonb_build_array(:'tea_name'::text))
) as after_sets \gset

select public.duty_plan_student_changes(:'plan1_sets'::jsonb, :'after_sets'::jsonb) as helper_changes \gset
select pg_temp.assert_eq(
  :'helper_changes'::jsonb,
  jsonb_build_array(
    jsonb_build_object('student_id', pg_temp.fx('ada'),
      'duty_type_ids', jsonb_build_array(pg_temp.fx('hallway')),
      'duty_names', jsonb_build_array(:'hallway_name'::text),
      'previous_duty_type_ids', jsonb_build_array(pg_temp.fx('kitchen'), pg_temp.fx('tea')),
      'previous_duty_names', jsonb_build_array(:'kitchen_name'::text, :'tea_name'::text),
      'added_duty_type_ids', jsonb_build_array(pg_temp.fx('hallway')),
      'added_duty_names', jsonb_build_array(:'hallway_name'::text),
      'removed_duty_type_ids', jsonb_build_array(pg_temp.fx('kitchen'), pg_temp.fx('tea')),
      'removed_duty_names', jsonb_build_array(:'kitchen_name'::text, :'tea_name'::text)),
    jsonb_build_object('student_id', pg_temp.fx('cy'),
      'duty_type_ids', jsonb_build_array(pg_temp.fx('tea')),
      'duty_names', jsonb_build_array(:'tea_name'::text),
      'previous_duty_type_ids', '[]'::jsonb,
      'previous_duty_names', '[]'::jsonb,
      'added_duty_type_ids', jsonb_build_array(pg_temp.fx('tea')),
      'added_duty_names', jsonb_build_array(:'tea_name'::text),
      'removed_duty_type_ids', '[]'::jsonb,
      'removed_duty_names', '[]'::jsonb)
  ),
  'duty_plan_student_changes lists only changed Students with full, added and removed Duty types'
);

update public.students set is_active = false where id = pg_temp.fx('cy');
select pg_temp.assert_eq(
  (select jsonb_agg((e ->> 'student_id')::bigint)
   from jsonb_array_elements(public.duty_changes_for_active_students(:'helper_changes'::jsonb)) e),
  jsonb_build_array(pg_temp.fx('ada')),
  'duty_changes_for_active_students keeps only active Students to notify'
);

-- Writing History with an action label: one duty_plans entry plus one entry per changed Student
-- (inactive ones included).
select coalesce(max(id), 0) as mark5 from public.audit_log \gset
select set_config('request.jwt.claims', json_build_object('sub', :'admin')::text, true);
select public.log_duty_plan_change(
  'update',
  pg_temp.fx('plan1'),
  jsonb_build_object('title', 'December 2026', 'published_at', '2026-12-01T10:00:00+00:00'),
  jsonb_build_object('title', 'December 2026 (fixed)', 'published_at', '2026-11-30T10:00:00+00:00'),
  :'helper_changes'::jsonb,
  pg_temp.fx('plan1'), 'December 2026',
  pg_temp.fx('plan1'), 'December 2026 (fixed)',
  null
);
select set_config('request.jwt.claims', '', true);

select pg_temp.assert_rows(
  format($$ select row_id, action, actor_id, actor_email, old_data, new_data
            from public.audit_log where id > %s and table_name = 'duty_plans' $$, :'mark5'),
  format($$ values (%s::bigint, 'update', %L::uuid, %L,
                    '{"title": "December 2026", "published_at": "2026-12-01T10:00:00+00:00"}'::jsonb,
                    '{"title": "December 2026 (fixed)", "published_at": "2026-11-30T10:00:00+00:00"}'::jsonb) $$,
         pg_temp.fx('plan1'), :'admin', :'admin_email'),
  'log_duty_plan_change writes the plan-level entry with the given action label and snapshots'
);
select pg_temp.assert_rows(
  format($$ select row_id, action, actor_id,
                   old_data ->> 'duty_plan_title', old_data ->> 'duty_plan_published_at',
                   old_data -> 'duty_type_ids', old_data -> 'duty_names',
                   new_data ->> 'duty_plan_title', new_data ->> 'duty_plan_published_at',
                   new_data -> 'duty_type_ids', new_data -> 'duty_names',
                   jsonb_typeof(new_data -> 'student_id')
            from public.audit_log where id > %s and table_name = 'duty_assignments' $$, :'mark5'),
  format($$ values (%s::bigint, 'update', %L::uuid,
                    'December 2026', '2026-12-01T10:00:00+00:00', jsonb_build_array(%s, %s), jsonb_build_array(%L, %L),
                    'December 2026 (fixed)', '2026-11-30T10:00:00+00:00', jsonb_build_array(%s), jsonb_build_array(%L), 'number'),
                   (%s::bigint, 'insert', %L::uuid,
                    null, null, null::jsonb, null::jsonb,
                    'December 2026 (fixed)', '2026-11-30T10:00:00+00:00', jsonb_build_array(%s), jsonb_build_array(%L), 'number') $$,
         pg_temp.fx('ada'), :'admin', pg_temp.fx('kitchen'), pg_temp.fx('tea'), :'kitchen_name', :'tea_name',
         pg_temp.fx('hallway'), :'hallway_name',
         pg_temp.fx('cy'), :'admin', pg_temp.fx('tea'), :'tea_name'),
  'log_duty_plan_change writes one duty_assignments entry per changed Student, naming the round by title and publish time'
);
