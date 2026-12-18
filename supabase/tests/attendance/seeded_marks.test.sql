-- The seeded Roll call marks (present, absent, excused) always exist: an admin can rename,
-- recolour and reorder them, but never delete or retire them or change their key, and nobody adds
-- another mark with a key.

select pg_temp.act_as_facility_admin();
select pg_temp.remember('present', (select id from public.roll_call_marks where key = 'present'));

update public.roll_call_marks set name = pg_temp.unique_name('Here'), color = '#22c55e', position = 0
  where id = pg_temp.fx('present');
select pg_temp.assert_eq((select color from public.roll_call_marks where id = pg_temp.fx('present')), '#22c55e',
  'an admin renames, recolours and renumbers a seeded mark');

select pg_temp.assert_raises($$ delete from public.roll_call_marks where key = 'absent' $$,
  'a seeded mark cannot be deleted', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set retired_at = now() where key = 'excused' $$,
  'a seeded mark cannot be retired', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set key = null where key = 'excused' $$,
  'a seeded mark keeps its key', '23514');
select pg_temp.assert_raises($$ insert into public.roll_call_marks (key, name) values ('present', 'Another present') $$,
  'no one adds a mark with a key', '23514');

-- An added mark can't take a key either.
insert into public.roll_call_marks (name, code, position) values (pg_temp.unique_name('Late'), 'ωl', 1000);
select pg_temp.assert_raises(
  $$ update public.roll_call_marks set key = 'absent' where id = (select max(id) from public.roll_call_marks) $$,
  'an added mark cannot take a key', '23514');

-- Even the database owner can't delete one.
select pg_temp.act_as_owner();
select pg_temp.assert_raises($$ delete from public.roll_call_marks where key = 'present' $$,
  'the owner cannot delete a seeded mark either', '23514');
select pg_temp.assert_eq((select count(*) from public.roll_call_marks
   where key is not null and facility_id = pg_temp.default_facility_id()), 3::bigint,
  'the three seeded marks are still there');
