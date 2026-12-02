-- A student's Block in a Roll call is the board's, as it was when they were added: it is set on
-- insert and never changes afterwards, whatever a client sends (like the row's Roll call and
-- student). Marking and notes still work. Staff read Blocks through roll_call_blocks(): no client
-- selects the block_* columns.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Snapshot'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Evening roll call'));

select pg_temp.act_as_staff();
select pg_temp.remember('rc', public.start_roll_call(pg_temp.fx('title'), 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada'), 'block_label', 'Uni',
    'block_source', 'uni', 'block_detail', 'Maths', 'block_location_name', 'Campus',
    'block_location_color', '#123456'))));

update public.roll_call_students
  set block_label = 'Home', block_source = 'group', block_detail = null,
      block_location_name = 'Dorm', block_location_color = '#654321', note = 'late bus'
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');

select pg_temp.assert_rows(
  format($$ select b.block_label, b.block_source, b.block_detail, b.block_location_name, b.block_location_color, s.note
            from public.roll_call_blocks(%s) b
            join public.roll_call_students s on s.roll_call_id = b.roll_call_id and s.student_id = b.student_id $$, pg_temp.fx('rc')),
  $$ values ('Uni'::text, 'uni'::text, 'Maths'::text, 'Campus'::text, '#123456'::text, 'late bus'::text) $$,
  'an update keeps the Block as it was when the student was added, and still sets the note'
);

-- Cleared to nothing is a change too.
update public.roll_call_students set block_label = null, block_source = null
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
select pg_temp.assert_eq(
  (select block_label from public.roll_call_blocks(pg_temp.fx('rc'))),
  'Uni',
  'the Block cannot be cleared either'
);

-- Saved and corrected later: still the same Block.
update public.roll_calls set status = 'saved' where id = pg_temp.fx('rc');
update public.roll_call_students set block_detail = 'Physics' where roll_call_id = pg_temp.fx('rc');
select pg_temp.assert_eq(
  (select block_detail from public.roll_call_blocks(pg_temp.fx('rc'))),
  'Maths',
  'a saved Roll call keeps its Blocks'
);

-- A Roll call taker never writes a Block: their rows start with none, whatever they send. The
-- server (service role) stores the board's into a row that has none, and only there.
select pg_temp.act_as_owner();
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Snapshot'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Snapshot'));
select pg_temp.create_student_account(pg_temp.fx('ben')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';
select pg_temp.act_as(:'taker');
select pg_temp.remember('taken', public.start_roll_call(null, 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ben'), 'block_label', 'Forged', 'block_source', 'uni'))));
insert into public.roll_call_students (roll_call_id, student_id, block_label, block_source)
  values (pg_temp.fx('taken'), pg_temp.fx('cem'), 'Forged', 'uni');
select pg_temp.assert_raises(
  format($$ select public.store_roll_call_blocks(%s, '[]') $$, pg_temp.fx('taken')),
  'a taker cannot call the server''s Block store', '42501');

select pg_temp.act_as_owner();
select pg_temp.assert(
  not exists (select 1 from public.roll_call_students where roll_call_id = pg_temp.fx('taken') and block_label is not null),
  'a taker''s rows have no Block, through the start or a plain insert');

select pg_temp.act_as_service_role();
select public.store_roll_call_blocks(pg_temp.fx('taken'), jsonb_build_array(
  jsonb_build_object('student_id', pg_temp.fx('ben'), 'block_label', 'Uni', 'block_source', 'uni')));
select public.store_roll_call_blocks(pg_temp.fx('taken'), jsonb_build_array(
  jsonb_build_object('student_id', pg_temp.fx('ben'), 'block_label', 'Later', 'block_source', 'group')));
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select block_label from public.roll_call_students where roll_call_id = pg_temp.fx('taken') and student_id = pg_temp.fx('ben')),
  'Uni',
  'the server stores a Block into a row with none, and never replaces it'
);
