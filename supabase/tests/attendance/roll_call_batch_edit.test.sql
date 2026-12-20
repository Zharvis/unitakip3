-- Batch editing saved Roll call marks from the Attendance Report matrix (#238, #242):
-- Staff-only atomic updates across multiple saved Roll calls with optimistic concurrency
-- conflict detection, preserving notes, clearing mark_prefilled on changed prefilled marks,
-- updating marked_by/marked_at, skipping no-ops, allowing inactive Students' existing rows and
-- overwriting retired marks, while rejecting missing/malformed expected_mark_id, retired mark
-- assignment, open Roll calls, missing rows, empty/duplicate payloads, Student accounts, and Roll
-- call takers on a Roll call of an earlier day (today's they may correct, like staff).

select pg_temp.remember('present', pg_temp.mark('present'));
select pg_temp.remember('absent', pg_temp.mark('absent'));
select pg_temp.remember('excused', pg_temp.mark('excused'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Batch'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Batch'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Batch'));
select pg_temp.remember('home', pg_temp.create_location('Home'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Evening'));

with m as (
  insert into public.roll_call_marks (facility_id, name, color, code, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Ev'), '#336699', 'ze',
    (select max(position) + 1 from public.roll_call_marks where facility_id = pg_temp.default_facility_id()))
  returning id
)
select pg_temp.remember('ev', id) from m;

with m as (
  insert into public.roll_call_marks (facility_id, name, color, code, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Old'), '#888888', 'zo',
    (select max(position) + 1 from public.roll_call_marks where facility_id = pg_temp.default_facility_id()))
  returning id
)
select pg_temp.remember('old', id) from m;

select pg_temp.act_as_facility_admin();
select public.set_roll_call_mark_locations(pg_temp.fx('ev'), array[pg_temp.fx('home')]::bigint[]);

select pg_temp.act_as_staff() as starter \gset
-- rc1 (saved): Ada prefilled 'ev' + note, Ben 'present', Cem 'old' (about to be retired)
select pg_temp.remember('rc1', public.start_roll_call(
  pg_temp.fx('title'), 'selection', null,
  jsonb_build_array(
    jsonb_build_object('student_id', pg_temp.fx('ada'), 'block_label', 'Home', 'block_source', 'exception',
      'block_location_name', 'Home', 'block_location_id', pg_temp.fx('home')),
    jsonb_build_object('student_id', pg_temp.fx('ben')),
    jsonb_build_object('student_id', pg_temp.fx('cem'))
  )
));
update public.roll_call_students set note = 'keep my note'
  where roll_call_id = pg_temp.fx('rc1') and student_id = pg_temp.fx('ada');
update public.roll_call_students set mark_id = pg_temp.mark('present')
  where roll_call_id = pg_temp.fx('rc1') and student_id = pg_temp.fx('ben');
update public.roll_call_students set mark_id = pg_temp.fx('old')
  where roll_call_id = pg_temp.fx('rc1') and student_id = pg_temp.fx('cem');
update public.roll_calls set status = 'saved' where id = pg_temp.fx('rc1');

-- rc2 (saved): Ada unmarked, Ben 'absent'
select pg_temp.remember('rc2', pg_temp.start_roll_call(
  pg_temp.fx('title'), array[pg_temp.fx('ada'), pg_temp.fx('ben')]
));
update public.roll_call_students set mark_id = pg_temp.mark('absent')
  where roll_call_id = pg_temp.fx('rc2') and student_id = pg_temp.fx('ben');
update public.roll_calls set status = 'saved' where id = pg_temp.fx('rc2');

-- rc_open (open): Ada unmarked
select pg_temp.remember('rc_open', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada')]));

-- Retire 'old' and deactivate Ben.
select pg_temp.act_as_owner();
update public.roll_call_marks set retired_at = now() where id = pg_temp.fx('old');
update public.students set is_active = false where id = pg_temp.fx('ben');

-- Non-staff cannot call batch_update_roll_call_marks.
select pg_temp.create_student_account(pg_temp.fx('ada')) as student_user \gset
select pg_temp.act_as(:'student_user');
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s))) $$,
    pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.fx('present')),
  'Student accounts cannot batch edit Roll call marks', '42501'
);

select pg_temp.act_as_staff();
select pg_temp.remember('rc_old', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada')]));
select public.save_roll_call(pg_temp.fx('rc_old'));
select pg_temp.act_as_owner();
update public.profiles set roll_call_taker = true where id = :'student_user';
alter table public.roll_calls disable trigger roll_call_lifecycle;
update public.roll_calls set started_at = now() - interval '1 day' where id = pg_temp.fx('rc_old');
alter table public.roll_calls enable trigger roll_call_lifecycle;
select pg_temp.act_as(:'student_user');
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s))) $$,
    pg_temp.fx('rc_old'), pg_temp.fx('ada'), pg_temp.fx('present')),
  'Roll call takers cannot batch edit a Roll call of an earlier day', '22023'
);
select pg_temp.act_as_owner();
update public.profiles set roll_call_taker = false where id = :'student_user';

-- Rejections roll back atomically.
select pg_temp.act_as_staff() as editor \gset
select pg_temp.assert_raises(
  $$ select * from public.batch_update_roll_call_marks('[]'::jsonb) $$,
  'empty array is rejected', '22023'
);
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'mark_id', %s)
  )) $$, pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('present')),
  'missing expected_mark_id is rejected', '22023'
);
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', 'bad', 'mark_id', %s)
  )) $$, pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('present')),
  'malformed expected_mark_id is rejected', '22023'
);
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s),
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s)
  )) $$, pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('present'),
       pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('absent')),
  'duplicate (roll_call_id, student_id) is rejected', '22023'
);
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s),
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', %s, 'mark_id', %s)
  )) $$, pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('present'),
       pg_temp.fx('rc1'), pg_temp.fx('ada'), pg_temp.fx('ev'), pg_temp.fx('old')),
  'assigning a retired mark fails and rolls back earlier rows in the batch', '22023'
);
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s),
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s)
  )) $$, pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('present'),
       pg_temp.fx('rc_open'), pg_temp.fx('ada'), pg_temp.mark('present')),
  'open Roll call fails and rolls back the batch', '22023'
);
select pg_temp.assert_raises(
  format($$ select * from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s),
    jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', null, 'mark_id', %s)
  )) $$, pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('present'),
       pg_temp.fx('rc2'), pg_temp.fx('cem'), pg_temp.mark('present')),
  'missing student row fails and rolls back the batch', '22023'
);

select pg_temp.assert_eq(
  (select mark_id from public.roll_call_students where roll_call_id = pg_temp.fx('rc2') and student_id = pg_temp.fx('ada')),
  null::bigint,
  'failed batches leave rc2 Ada untouched'
);

-- Valid multi-Roll-call batch edit:
-- 1) rc1 Ada: prefilled ev -> present (clears mark_prefilled, preserves note, sets marked_by = editor)
-- 2) rc1 Ben (inactive): present -> absent
-- 3) rc1 Cem (retired mark): old -> null (unmarked)
-- 4) rc2 Ada: null -> excused
-- 5) rc2 Ben (inactive): absent -> absent (no-op: should keep marked_by = starter)
select pg_temp.assert_eq(
  (select count(*) from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', pg_temp.fx('rc1'), 'student_id', pg_temp.fx('ada'), 'expected_mark_id', pg_temp.fx('ev'), 'mark_id', pg_temp.mark('present')),
    jsonb_build_object('roll_call_id', pg_temp.fx('rc1'), 'student_id', pg_temp.fx('ben'), 'expected_mark_id', pg_temp.mark('present'), 'mark_id', pg_temp.mark('absent')),
    jsonb_build_object('roll_call_id', pg_temp.fx('rc1'), 'student_id', pg_temp.fx('cem'), 'expected_mark_id', pg_temp.fx('old'), 'mark_id', null),
    jsonb_build_object('roll_call_id', pg_temp.fx('rc2'), 'student_id', pg_temp.fx('ada'), 'expected_mark_id', null, 'mark_id', pg_temp.mark('excused')),
    jsonb_build_object('roll_call_id', pg_temp.fx('rc2'), 'student_id', pg_temp.fx('ben'), 'expected_mark_id', pg_temp.mark('absent'), 'mark_id', pg_temp.mark('absent'))
  ))),
  0::bigint,
  'successful batch edit returns 0 conflict rows'
);

select pg_temp.assert_rows(
  format($$
    select roll_call_id, student_id, mark_id, mark_prefilled, note, marked_by
    from public.roll_call_students
    where roll_call_id in (%s, %s)
  $$, pg_temp.fx('rc1'), pg_temp.fx('rc2')),
  format($$
    values
      (%s::bigint, %s::bigint, %s::bigint, false, 'keep my note'::text, %L::uuid),
      (%s, %s, %s, false, null, %L),
      (%s, %s, null, false, null, %L),
      (%s, %s, %s, false, null, %L),
      (%s, %s, %s, false, null, %L)
  $$,
    pg_temp.fx('rc1'), pg_temp.fx('ada'), pg_temp.mark('present'), :'editor',
    pg_temp.fx('rc1'), pg_temp.fx('ben'), pg_temp.mark('absent'), :'editor',
    pg_temp.fx('rc1'), pg_temp.fx('cem'), :'editor',
    pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('excused'), :'editor',
    pg_temp.fx('rc2'), pg_temp.fx('ben'), pg_temp.mark('absent'), :'starter'
  ),
  'batch update applies all changes, preserves notes, clears prefilled, and skips no-ops'
);

-- Optimistic concurrency conflict detection (#242):
-- Colleague concurrently changes rc1 Ben (absent -> present) and rc2 Ada (excused -> null).
select pg_temp.act_as_staff() as colleague \gset
update public.roll_call_students set mark_id = pg_temp.mark('present')
  where roll_call_id = pg_temp.fx('rc1') and student_id = pg_temp.fx('ben');
update public.roll_call_students set mark_id = null
  where roll_call_id = pg_temp.fx('rc2') and student_id = pg_temp.fx('ada');

-- Another staff member submits a multi-Roll-call batch with stale expected_mark_id values.
-- Input order is reversed (rc2 then rc1) to verify conflicts return sorted by (roll_call_id, student_id).
select pg_temp.act_as_staff() as editor2 \gset
select pg_temp.assert_rows(
  format($$
    select roll_call_id, student_id
    from public.batch_update_roll_call_marks(jsonb_build_array(
      jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', %s, 'mark_id', %s),
      jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', %s, 'mark_id', %s),
      jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', %s, 'mark_id', %s),
      jsonb_build_object('roll_call_id', %s, 'student_id', %s, 'expected_mark_id', %s, 'mark_id', %s)
    ))
  $$,
    pg_temp.fx('rc2'), pg_temp.fx('ben'), pg_temp.mark('absent'), pg_temp.mark('excused'),
    pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.mark('excused'), pg_temp.mark('present'),
    pg_temp.fx('rc1'), pg_temp.fx('ben'), pg_temp.mark('absent'), pg_temp.mark('excused'),
    pg_temp.fx('rc1'), pg_temp.fx('ada'), pg_temp.mark('present'), pg_temp.mark('absent')
  ),
  format($$ values (%s::bigint, %s::bigint), (%s, %s) $$,
    pg_temp.fx('rc1'), pg_temp.fx('ben'),
    pg_temp.fx('rc2'), pg_temp.fx('ada')
  ),
  'conflicting batch returns all conflicting (roll_call_id, student_id) pairs sorted'
);

-- Zero rows updated anywhere in the aborted batch.
select pg_temp.assert_rows(
  format($$
    select roll_call_id, student_id, mark_id, marked_by
    from public.roll_call_students
    where roll_call_id in (%s, %s) and student_id in (%s, %s)
  $$, pg_temp.fx('rc1'), pg_temp.fx('rc2'), pg_temp.fx('ada'), pg_temp.fx('ben')),
  format($$
    values
      (%s::bigint, %s::bigint, %s::bigint, %L::uuid),
      (%s, %s, %s, %L),
      (%s, %s, null, %L),
      (%s, %s, %s, %L)
  $$,
    pg_temp.fx('rc1'), pg_temp.fx('ada'), pg_temp.mark('present'), :'editor',
    pg_temp.fx('rc1'), pg_temp.fx('ben'), pg_temp.mark('present'), :'colleague',
    pg_temp.fx('rc2'), pg_temp.fx('ada'), :'colleague',
    pg_temp.fx('rc2'), pg_temp.fx('ben'), pg_temp.mark('absent'), :'starter'
  ),
  'conflicting batch leaves every row in the batch untouched'
);

-- Re-submitting with fresh expected_mark_id values succeeds.
select pg_temp.act_as(:'editor2');
select pg_temp.assert_eq(
  (select count(*) from public.batch_update_roll_call_marks(jsonb_build_array(
    jsonb_build_object('roll_call_id', pg_temp.fx('rc1'), 'student_id', pg_temp.fx('ada'), 'expected_mark_id', pg_temp.mark('present'), 'mark_id', pg_temp.mark('absent')),
    jsonb_build_object('roll_call_id', pg_temp.fx('rc2'), 'student_id', pg_temp.fx('ada'), 'expected_mark_id', null, 'mark_id', pg_temp.mark('present'))
  ))),
  0::bigint,
  'fresh expected_mark_id batch succeeds after conflict'
);
