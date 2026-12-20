-- Instant Roll call workflow: starting an open Roll call without a title, setting/changing its
-- title, requiring a title before saving, and updating its student roster and scope atomically.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Instant'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Instant'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Instant'));
select pg_temp.remember('old', pg_temp.create_student('Old', 'Instant', false));
select pg_temp.remember('evening', pg_temp.create_roll_call_title('Evening instant'));
select pg_temp.remember('morning', pg_temp.create_roll_call_title('Morning instant'));
select pg_temp.remember('retired_title', pg_temp.create_roll_call_title('Retired instant'));
update public.roll_call_titles set retired_at = now() where id = pg_temp.fx('retired_title');

-- ─────────────────────────────────────────────────────────────
-- Slice 1: starting untitled, summary visibility, title selection, save guard.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as starter \gset
select pg_temp.remember('rc', public.start_roll_call(null, 'everyone', null,
  jsonb_build_array(
    jsonb_build_object('student_id', pg_temp.fx('ada')),
    jsonb_build_object('student_id', pg_temp.fx('ben')))));

select pg_temp.assert_rows(
  format($$ select title_id, status, scope_kind, scope_label from public.roll_calls where id = %s $$, pg_temp.fx('rc')),
  $$ values (null::bigint, 'open'::text, 'everyone'::text, null::text) $$,
  'a Roll call can start open with no title selected'
);

select pg_temp.assert_rows(
  format($$ select title_id, title, status, total, unmarked from public.roll_call_summaries where id = %s $$, pg_temp.fx('rc')),
  $$ values (null::bigint, null::text, 'open'::text, 2::bigint, 2::bigint) $$,
  'an untitled open Roll call still appears in roll_call_summaries with null title'
);

select pg_temp.assert_raises(
  format($$ update public.roll_calls set status = 'saved' where id = %s $$, pg_temp.fx('rc')),
  'an untitled Roll call cannot be saved', '23514');

select pg_temp.assert_raises(
  format($$ update public.roll_calls set title_id = %s where id = %s $$, pg_temp.fx('retired_title'), pg_temp.fx('rc')),
  'a retired title cannot be assigned to a Roll call', '22023');

update public.roll_calls set title_id = pg_temp.fx('evening') where id = pg_temp.fx('rc');
select pg_temp.assert_eq(
  (select title_id from public.roll_calls where id = pg_temp.fx('rc')), pg_temp.fx('evening'),
  'staff can set an active title on an open Roll call'
);

update public.roll_calls set status = 'saved' where id = pg_temp.fx('rc');
select pg_temp.assert_eq(
  (select status from public.roll_calls where id = pg_temp.fx('rc')), 'saved',
  'once titled, the Roll call saves cleanly'
);

select pg_temp.assert_raises(
  format($$ update public.roll_calls set title_id = null where id = %s $$, pg_temp.fx('rc')),
  'a saved Roll call cannot have its title cleared', '23514');

-- ─────────────────────────────────────────────────────────────
-- Slice 2: set_roll_call_students replaces roster & scope atomically while keeping existing marks.
-- ─────────────────────────────────────────────────────────────
select pg_temp.remember('rc2', public.start_roll_call(null, 'everyone', null,
  jsonb_build_array(
    jsonb_build_object('student_id', pg_temp.fx('ada'), 'block_label', 'Facility', 'block_source', 'default'),
    jsonb_build_object('student_id', pg_temp.fx('ben'), 'block_label', 'Uni', 'block_source', 'uni'))));

update public.roll_call_students
  set mark_id = pg_temp.mark('present'), note = 'here early'
  where roll_call_id = pg_temp.fx('rc2') and student_id = pg_temp.fx('ada');

-- Narrow/replace to Ada + Cem (dropping Ben, ignoring inactive Old and duplicate Cem).
select public.set_roll_call_students(
  pg_temp.fx('rc2'),
  'group',
  'Study hall A',
  jsonb_build_array(
    jsonb_build_object('student_id', pg_temp.fx('ada'), 'block_label', 'Should not overwrite', 'block_source', 'exception'),
    jsonb_build_object('student_id', pg_temp.fx('cem'), 'block_label', 'Sports hall', 'block_source', 'group'),
    jsonb_build_object('student_id', pg_temp.fx('cem'), 'block_label', 'Duplicate', 'block_source', 'group'),
    jsonb_build_object('student_id', pg_temp.fx('old'), 'block_label', 'Inactive', 'block_source', 'default'))
);

select pg_temp.assert_rows(
  format($$ select scope_kind, scope_label from public.roll_calls where id = %s $$, pg_temp.fx('rc2')),
  $$ values ('group'::text, 'Study hall A'::text) $$,
  'set_roll_call_students updates scope_kind and scope_label'
);

select pg_temp.assert_rows(
  format($$ select s.student_id, s.mark_id, s.note, b.block_label from public.roll_call_students s
            join public.roll_call_blocks(%1$s) b on b.student_id = s.student_id
            where s.roll_call_id = %1$s order by s.student_id $$, pg_temp.fx('rc2')),
  format($$ values (%s::bigint, %s::bigint, 'here early'::text, 'Facility'::text),
                   (%s::bigint, null::bigint, null::text, 'Sports hall'::text) $$,
    pg_temp.fx('ada'), pg_temp.mark('present'), pg_temp.fx('cem')),
  'kept students preserve marks, notes and block snapshot; dropped students leave; new ones enter unmarked with snapshot'
);

select pg_temp.assert_raises(
  format($$ select public.set_roll_call_students(%s, 'selection', null, jsonb_build_array(jsonb_build_object('student_id', %s))) $$,
    pg_temp.fx('rc2'), pg_temp.fx('old')),
  'cannot replace roster with no active students', 'P0002');

select pg_temp.assert_raises(
  format($$ select public.set_roll_call_students(-1, 'everyone', null, jsonb_build_array(jsonb_build_object('student_id', %s))) $$,
    pg_temp.fx('ada')),
  'unknown roll call fails', '22023');

select pg_temp.act_as_pending();
select pg_temp.assert_raises(
  format($$ select public.set_roll_call_students(%s, 'everyone', null, jsonb_build_array(jsonb_build_object('student_id', %s))) $$,
    pg_temp.fx('rc2'), pg_temp.fx('ada')),
  'non-staff cannot replace roll call students', '42501');


-- ─────────────────────────────────────────────────────────────
-- Slice 3: starting a Roll call deletes nothing (#355): since titles come first, no abandoned
-- press leaves a Roll call behind, so the starter's untouched ones (open, untitled, no note or mark
-- anyone gave, a Prefilled mark at most) stay like every other.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.remember('clinic', pg_temp.create_location('Clinic instant'));
select pg_temp.act_as_facility_admin();
select public.set_roll_call_mark_locations(pg_temp.mark('excused'), array[pg_temp.fx('clinic')]);

select pg_temp.act_as_staff() as me \gset
select pg_temp.remember('blank', pg_temp.start_roll_call(null, array[pg_temp.fx('ada')]));
select pg_temp.remember('prefilled', public.start_roll_call(null, 'selection', null, jsonb_build_array(
  jsonb_build_object('student_id', pg_temp.fx('ada'), 'block_label', 'Clinic', 'block_source', 'exception',
    'block_location_name', 'Clinic', 'block_location_id', pg_temp.fx('clinic')))));
select pg_temp.assert(
  (select mark_prefilled from public.roll_call_students where roll_call_id = pg_temp.fx('prefilled')),
  'fixture: the second Roll call holds only a Prefilled mark');
select pg_temp.remember('marked', pg_temp.start_roll_call(null, array[pg_temp.fx('ada')]));
update public.roll_call_students set mark_id = pg_temp.mark('present') where roll_call_id = pg_temp.fx('marked');
select pg_temp.remember('noted', pg_temp.start_roll_call(null, array[pg_temp.fx('ben')]));
update public.roll_call_students set note = 'came late' where roll_call_id = pg_temp.fx('noted');
select pg_temp.remember('titled', pg_temp.start_roll_call(pg_temp.fx('morning'), array[pg_temp.fx('ben')]));

select pg_temp.act_as_staff() as other \gset
select pg_temp.remember('others', pg_temp.start_roll_call(null, array[pg_temp.fx('ada')]));

select pg_temp.act_as(:'me');
select pg_temp.remember('fresh', pg_temp.start_roll_call(null, array[pg_temp.fx('ada')]));

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select id from public.roll_calls where id in (%s, %s, %s, %s, %s, %s, %s) order by id $$,
    pg_temp.fx('blank'), pg_temp.fx('prefilled'), pg_temp.fx('marked'), pg_temp.fx('noted'),
    pg_temp.fx('titled'), pg_temp.fx('others'), pg_temp.fx('fresh')),
  format($$ values (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint) $$,
    pg_temp.fx('blank'), pg_temp.fx('prefilled'), pg_temp.fx('marked'), pg_temp.fx('noted'),
    pg_temp.fx('titled'), pg_temp.fx('others'), pg_temp.fx('fresh')),
  'starting a Roll call deletes none: the starter''s untouched ones stay too'
);
