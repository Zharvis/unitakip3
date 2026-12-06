-- Attendance's managed lists, Roll call titles and Roll call marks: staff read them, only admins
-- change them, and Student accounts and pending users see nothing. Every change is audited and
-- attributed. Admins reorder either list, and retire an entry or bring it back.

insert into public.roll_call_titles (name, position) values (pg_temp.unique_name('Evening roll call'), 1);
select pg_temp.remember('evening', (select max(id) from public.roll_call_titles));
insert into public.roll_call_marks (name, code, color, position) values (pg_temp.unique_name('Late'), 'ωl', '#7c3aed', 4);
select pg_temp.remember('late', (select max(id) from public.roll_call_marks));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Access'));

create function pg_temp.sees_lists() returns boolean language sql stable
as $$
  select exists (select 1 from public.roll_call_titles where id = pg_temp.fx('evening'))
      or exists (select 1 from public.roll_call_marks)
$$;

-- Anonymous users can't read; pending users and Student accounts see nothing and can't write.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.roll_call_titles', 'anon cannot read titles', '42501');
select pg_temp.assert_raises('select * from public.roll_call_marks', 'anon cannot read marks', '42501');

select pg_temp.act_as_pending();
select pg_temp.assert(not pg_temp.sees_lists(), 'pending users see no titles or marks');

select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('ada')) as account \gset
select pg_temp.act_as(:'account');
select pg_temp.assert(not pg_temp.sees_lists(), 'a Student account sees no titles or marks');
select pg_temp.assert_raises($$ insert into public.roll_call_titles (name) values ('Hacked') $$,
  'a Student account cannot add a title', '42501');

-- Staff read both lists, the three seeded marks included, and can't change them.
select pg_temp.act_as_staff();
select pg_temp.assert(exists (select 1 from public.roll_call_titles where id = pg_temp.fx('evening')), 'staff read titles');
select pg_temp.assert_rows(
  $$ select key from public.roll_call_marks where key is not null $$,
  $$ values ('present'::text), ('absent'), ('excused') $$,
  'staff read the seeded marks'
);
select pg_temp.assert_raises($$ insert into public.roll_call_titles (name) values ('Hacked') $$,
  'staff cannot add a title', '42501');
select pg_temp.assert_raises($$ insert into public.roll_call_marks (name) values ('Hacked') $$,
  'staff cannot add a mark', '42501');
update public.roll_call_titles set name = 'Hacked' where id = pg_temp.fx('evening');
update public.roll_call_marks set name = 'Hacked' where id = pg_temp.fx('late');
delete from public.roll_call_titles where id = pg_temp.fx('evening');
delete from public.roll_call_marks where id = pg_temp.fx('late');
select pg_temp.assert(
  (select name from public.roll_call_titles where id = pg_temp.fx('evening')) <> 'Hacked'
  and (select name from public.roll_call_marks where id = pg_temp.fx('late')) <> 'Hacked',
  'staff can neither change nor delete titles and marks'
);
select pg_temp.assert_raises($$ select public.move_roll_call_title(pg_temp.fx('evening'), true) $$,
  'staff cannot reorder titles', '42501');
select pg_temp.assert_raises($$ select public.move_roll_call_mark(pg_temp.fx('late'), true) $$,
  'staff cannot reorder marks', '42501');

-- Admins add, rename, recolour, retire, bring back and delete entries; each change is audited.
select pg_temp.act_as_admin() as admin \gset
insert into public.roll_call_titles (name, position) values (pg_temp.unique_name('Fire drill'), 2);
select pg_temp.remember('drill', (select max(id) from public.roll_call_titles));
update public.roll_call_titles set name = pg_temp.unique_name('Fire alarm') where id = pg_temp.fx('drill');
update public.roll_call_titles set retired_at = now() where id = pg_temp.fx('drill');
update public.roll_call_titles set retired_at = null where id = pg_temp.fx('drill');
delete from public.roll_call_titles where id = pg_temp.fx('drill');
select pg_temp.assert(not exists (select 1 from public.roll_call_titles where id = pg_temp.fx('drill')),
  'an admin adds, renames, retires, brings back and deletes a title');

update public.roll_call_marks set name = pg_temp.unique_name('Sick'), color = '#0891b2', retired_at = now()
  where id = pg_temp.fx('late');
select pg_temp.assert_eq((select color from public.roll_call_marks where id = pg_temp.fx('late')), '#0891b2',
  'an admin renames, recolours and retires a mark');

select pg_temp.assert_raises($$ insert into public.roll_call_titles (name) values ('  ') $$,
  'a blank title is refused', '23514');
select pg_temp.assert_raises(format($$ insert into public.roll_call_titles (name) values (%L) $$,
  (select name from public.roll_call_titles where id = pg_temp.fx('evening'))),
  'a title name is unique', '23505');
select pg_temp.assert_raises($$ update public.roll_call_marks set color = 'red' where id = pg_temp.fx('late') $$,
  'a mark colour is a hex colour', '23514');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select action, actor_id from public.audit_log
            where table_name = 'roll_call_titles' and row_id = %s $$, pg_temp.fx('drill')),
  format($$ values ('insert'::text, %1$L::uuid), ('update', %1$L::uuid), ('update', %1$L::uuid),
                   ('update', %1$L::uuid), ('delete', %1$L::uuid) $$, :'admin'),
  'every change to a title is audited, attributed to the admin'
);
select pg_temp.assert_eq(
  (select created_by from public.roll_call_marks where id = pg_temp.fx('late')) is null
  and (select updated_by from public.roll_call_marks where id = pg_temp.fx('late')) = :'admin'::uuid,
  true,
  'authorship is set by the database'
);

-- Reordering swaps an entry with its neighbour and renumbers the list; at an end it does nothing.
-- Present and absent always come first and second: they don't move, and nothing moves above them.
-- Marks already in the database (such as the dev seed's) go last, so 'late' follows excused.
update public.roll_call_marks set position = 1000 + position where key is null and id <> pg_temp.fx('late');
update public.roll_call_marks set position = 100 + position;
select pg_temp.act_as(:'admin');
select pg_temp.assert_eq(public.move_roll_call_mark((select id from public.roll_call_marks where key = 'absent'), true), false,
  'absent cannot move up');
select pg_temp.assert_eq(public.move_roll_call_mark((select id from public.roll_call_marks where key = 'present'), false), false,
  'present cannot move down');
select pg_temp.assert_eq(public.move_roll_call_mark((select id from public.roll_call_marks where key = 'excused'), true), false,
  'the first other mark cannot move above absent');
select pg_temp.assert_eq(public.move_roll_call_mark(pg_temp.fx('late'), true), true,
  'another mark moves up');
select pg_temp.assert_rows(
  $$ select key, position from public.roll_call_marks where key is not null $$,
  $$ values ('present'::text, 1), ('absent', 2), ('excused', 4) $$,
  'the moved mark swapped with excused, and the list is renumbered behind present and absent'
);

-- Writing a position directly can't break that order either.
select pg_temp.assert_raises($$ update public.roll_call_marks set position = 0 where id = pg_temp.fx('late') $$,
  'another mark cannot be put above present', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set position = 2 where id = pg_temp.fx('late') $$,
  'another mark cannot share a place with absent', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set position = 0 where key = 'absent' $$,
  'absent cannot be put above present', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set position = 1000 where key = 'present' $$,
  'present cannot be put below the other marks', '23514');
select pg_temp.assert_raises(
  format($$ insert into public.roll_call_marks (name, code, position) values (%L, 'ωe', 1) $$, pg_temp.unique_name('Early')),
  'a mark cannot be added above absent', '23514');
select pg_temp.assert_raises(
  format($$ insert into public.roll_call_marks (name, code) values (%L, 'ωe') $$, pg_temp.unique_name('Early')),
  'a mark added without a position (0) cannot come before present', '23514');
update public.roll_call_marks set position = position + 10 where key is null or key not in ('present', 'absent');
select pg_temp.assert_eq((select position from public.roll_call_marks where id = pg_temp.fx('late')), 13,
  'the other marks can be renumbered behind present and absent');

-- A code is 1–2 lowercase letters or decimal digits, stored composed (NFC), so a look-alike
-- spelling can't get past uniqueness.
update public.roll_call_marks set code = 'ω2' where id = pg_temp.fx('late');
update public.roll_call_marks set code = chr(131072) || chr(131073) where id = pg_temp.fx('late');
select pg_temp.assert_eq((select code from public.roll_call_marks where id = pg_temp.fx('late')), chr(131072) || chr(131073),
  'a code may be a digit or two astral letters');
select pg_temp.assert_raises($$ update public.roll_call_marks set code = 'Ω' where id = pg_temp.fx('late') $$,
  'a code is lowercase', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set code = 'ω²' where id = pg_temp.fx('late') $$,
  'a code has digits, not other numbers', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set code = chr(8049) where id = pg_temp.fx('late') $$,
  'a code is composed: ά with oxia is ά with tonos', '23514');
select pg_temp.assert_raises($$ update public.roll_call_marks set code = chr(4352) || chr(4449) where id = pg_temp.fx('late') $$,
  'a code is composed: conjoining jamo are their syllable', '23514');
select pg_temp.act_as_owner();
insert into public.roll_call_titles (name, position) values (pg_temp.unique_name('Outing'), 1000);
select pg_temp.remember('outing', (select max(id) from public.roll_call_titles));
select pg_temp.act_as(:'admin');
select pg_temp.assert_eq(public.move_roll_call_title(pg_temp.fx('outing'), false), false, 'the last title cannot move down');
select pg_temp.assert_eq(public.move_roll_call_title(pg_temp.fx('outing'), true), true, 'the last title moves up');
select pg_temp.assert(
  (select position from public.roll_call_titles where id = pg_temp.fx('outing'))
    = (select count(*) - 1 from public.roll_call_titles),
  'the moved title is one place from the end'
);
select pg_temp.assert_raises($$ select public.move_roll_call_title(-1, true) $$,
  'moving an unknown title fails', '22023');
