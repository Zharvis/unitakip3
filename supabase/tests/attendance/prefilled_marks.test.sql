-- Prefilled marks (docs/CONTEXT.md, "Prefilled mark" and "Mark link"; ADR 0009): a student added
-- with an Exception Block at a Location linked to an active mark gets that mark, from no person,
-- once. Admins set the links; a Location links to at most one mark.

select pg_temp.remember('home', pg_temp.create_location('Home'));
select pg_temp.remember('camp', pg_temp.create_location('Camp'));
with m as (
  insert into public.roll_call_marks (facility_id, name, color, code, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Ev'), '#336699', 'zq',
    (select max(position) + 1 from public.roll_call_marks where facility_id = pg_temp.default_facility_id()))
  returning id)
select pg_temp.remember('ev', id) from m;
with m as (
  insert into public.roll_call_marks (facility_id, name, color, code, position)
  values (pg_temp.default_facility_id(), pg_temp.unique_name('Trip'), '#996633', 'zr',
    (select max(position) + 1 from public.roll_call_marks where facility_id = pg_temp.default_facility_id()))
  returning id)
select pg_temp.remember('trip', id) from m;
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Prefill'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Prefill'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Prefill'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Prefill roll call'));

-- Links: admins only; a Location links to one mark.
select pg_temp.act_as_staff();
select pg_temp.assert_raises(
  format($$ select public.set_roll_call_mark_locations(%s, array[%s]::bigint[]) $$, pg_temp.fx('ev'), pg_temp.fx('home')),
  'staff cannot link Locations', '42501');

select pg_temp.act_as_facility_admin();
select public.set_roll_call_mark_locations(pg_temp.fx('ev'), array[pg_temp.fx('home'), pg_temp.fx('camp')]);
select public.set_roll_call_mark_locations(pg_temp.fx('ev'), array[pg_temp.fx('home')]);
select pg_temp.assert_rows(
  format($$ select location_id from public.roll_call_mark_locations where mark_id = %s $$, pg_temp.fx('ev')),
  format($$ values (%s::bigint) $$, pg_temp.fx('home')),
  'setting the links replaces them');
select pg_temp.assert_raises(
  format($$ select public.set_roll_call_mark_locations(%s, array[%s]::bigint[]) $$, pg_temp.fx('trip'), pg_temp.fx('home')),
  'a Location cannot be linked to two marks', '23505');

-- A staff member's plain insert prefills too (first, so no security-definer call has planned the
-- trigger's lookup in this session yet).
with rc as (insert into public.roll_calls (title_id) values (pg_temp.fx('title')) returning id)
select pg_temp.remember('plain', id) from rc;
select pg_temp.act_as_staff();
insert into public.roll_call_students (roll_call_id, student_id, block_label, block_source, block_location_id)
  values (pg_temp.fx('plain'), pg_temp.fx('ada'), 'Home', 'exception', pg_temp.fx('home'));
select pg_temp.assert(
  (select mark_id = pg_temp.fx('ev') and mark_prefilled from public.roll_call_students where roll_call_id = pg_temp.fx('plain')),
  'a plain insert by staff prefills');

-- Staff start a Roll call: Ada at an Exception at Home, Ben in a Group Block at Home, Cem at an
-- Exception elsewhere.
select pg_temp.act_as_staff();
select pg_temp.remember('rc', public.start_roll_call(pg_temp.fx('title'), 'selection', null, jsonb_build_array(
  jsonb_build_object('student_id', pg_temp.fx('ada'), 'block_label', 'Home', 'block_source', 'exception',
    'block_location_name', 'Home', 'block_location_id', pg_temp.fx('home')),
  jsonb_build_object('student_id', pg_temp.fx('ben'), 'block_label', 'Home', 'block_source', 'group',
    'block_location_name', 'Home', 'block_location_id', pg_temp.fx('home')),
  jsonb_build_object('student_id', pg_temp.fx('cem'), 'block_label', 'Camp', 'block_source', 'exception',
    'block_location_name', 'Camp', 'block_location_id', pg_temp.fx('camp')))));

select pg_temp.assert_rows(
  format($$ select student_id, mark_id, mark_prefilled, marked_by is null, marked_at is not null
            from public.roll_call_students where roll_call_id = %s order by student_id $$, pg_temp.fx('rc')),
  format($$ values (%s::bigint, %s::bigint, true, true, true), (%s, null, false, true, false), (%s, null, false, true, false) $$,
    pg_temp.fx('ada'), pg_temp.fx('ev'), pg_temp.fx('ben'), pg_temp.fx('cem')),
  'only an Exception at a linked Location prefills, from no person');

-- Set once: a note keeps it prefilled; changing the link changes nothing already given.
update public.roll_call_students set note = 'called' where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
select pg_temp.assert(
  (select mark_prefilled and mark_id = pg_temp.fx('ev') from public.roll_call_students
   where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada')),
  'a note leaves the Prefilled mark as it is');
update public.roll_call_students set mark_prefilled = true where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('cem');
select pg_temp.assert(
  (select not mark_prefilled from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('cem')),
  'a client cannot mark a row as prefilled');

-- Staff change it: their own mark now.
update public.roll_call_students set mark_id = pg_temp.mark('present')
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
select pg_temp.assert(
  (select not mark_prefilled and marked_by is not null from public.roll_call_students
   where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada')),
  'changing a Prefilled mark makes it the staff member''s own');

-- Removed and added again: prefilled again.
delete from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
insert into public.roll_call_students (roll_call_id, student_id, block_label, block_source, block_location_id)
  values (pg_temp.fx('rc'), pg_temp.fx('ada'), 'Home', 'exception', pg_temp.fx('home'));
select pg_temp.assert_eq(
  (select mark_id from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada')),
  pg_temp.fx('ev'),
  'a student added again is prefilled again');

-- A retired mark doesn't prefill.
select pg_temp.act_as_facility_admin();
update public.roll_call_marks set retired_at = now() where id = pg_temp.fx('ev');
select pg_temp.act_as_staff();
delete from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
insert into public.roll_call_students (roll_call_id, student_id, block_label, block_source, block_location_id)
  values (pg_temp.fx('rc'), pg_temp.fx('ada'), 'Home', 'exception', pg_temp.fx('home'));
select pg_temp.assert(
  (select mark_id is null from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada')),
  'a retired linked mark does not prefill');
select pg_temp.act_as_facility_admin();
update public.roll_call_marks set retired_at = null where id = pg_temp.fx('ev');

-- A taker's rows: the server stores the Block, and with it the Prefilled mark.
select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('cem')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';
select pg_temp.act_as(:'taker');
select pg_temp.remember('taken', public.start_roll_call(null, 'selection', null, jsonb_build_array(
  jsonb_build_object('student_id', pg_temp.fx('ben'), 'block_source', 'exception', 'block_location_id', pg_temp.fx('home')))));
select pg_temp.assert(
  (select mark_id is null and not mark_prefilled from public.roll_call_students where roll_call_id = pg_temp.fx('taken')),
  'a taker cannot prefill by sending a Block');
select pg_temp.act_as_service_role();
select public.store_roll_call_blocks(pg_temp.fx('taken'), jsonb_build_array(
  jsonb_build_object('student_id', pg_temp.fx('ben'), 'block_label', 'Home', 'block_source', 'exception',
    'block_location_id', pg_temp.fx('home'))));
select pg_temp.act_as_owner();
select pg_temp.assert(
  (select mark_id = pg_temp.fx('ev') and mark_prefilled and marked_by is null
   from public.roll_call_students where roll_call_id = pg_temp.fx('taken')),
  'the server''s Block store prefills a taker''s row');

-- Deleting a Location removes its link.
delete from public.locations where id = pg_temp.fx('home');
select pg_temp.assert(
  not exists (select 1 from public.roll_call_mark_locations where location_id = pg_temp.fx('home')),
  'deleting a Location removes its link');
