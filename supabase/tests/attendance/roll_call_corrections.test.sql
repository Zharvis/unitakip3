-- Correcting and deleting a saved Roll call (#107). Any staff member may change a saved Roll call's
-- marks, notes and students, with no time limit; each change is one History entry naming the Roll
-- call, the student and the mark, while the open phase writes none. Deleting a Roll call is one
-- entry and its rows go without any. Deleting a Student removes their rows and History keeps the
-- trail; deactivating one keeps everything.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Correction'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Correction'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Correction'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Evening roll call'));

create function pg_temp.row_entries(p_roll_call bigint)
returns table (action text, student_id bigint, mark_id bigint, note text)
language sql
as $$
  select action, (coalesce(new_data, old_data) ->> 'student_id')::bigint, (new_data ->> 'mark_id')::bigint, new_data ->> 'note'
  from public.audit_log
  where table_name = 'roll_call_students' and (coalesce(new_data, old_data) ->> 'roll_call_id')::bigint = p_roll_call
$$;

-- A saved Roll call, and an open one, both with Ada and Ben.
select pg_temp.act_as_staff() as starter \gset
select pg_temp.remember('saved', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada'), pg_temp.fx('ben')]));
select pg_temp.remember('open', pg_temp.start_roll_call(pg_temp.fx('title'), array[pg_temp.fx('ada'), pg_temp.fx('ben')]));
update public.roll_call_students set mark_id = pg_temp.mark('present') where roll_call_id = pg_temp.fx('saved');
update public.roll_call_students set note = 'late bus' where roll_call_id = pg_temp.fx('open') and student_id = pg_temp.fx('ben');
update public.roll_calls set status = 'saved' where id = pg_temp.fx('saved');

select pg_temp.act_as_owner();
select pg_temp.assert_eq((select count(*) from pg_temp.row_entries(pg_temp.fx('saved'))), 0::bigint,
  'marking before the save wrote no student row entries');
select pg_temp.assert_eq((select count(*) from pg_temp.row_entries(pg_temp.fx('open'))), 0::bigint,
  'an open Roll call''s marks and notes write none');

-- ─────────────────────────────────────────────────────────────
-- Correcting: a colleague who didn't start it changes everything, one entry per change.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as colleague \gset
update public.roll_call_students set mark_id = pg_temp.mark('absent')
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ada');
update public.roll_call_students set note = 'picked up early'
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ben');
update public.roll_call_students set note = 'picked up early'
  where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ben');
insert into public.roll_call_students (roll_call_id, student_id) values (pg_temp.fx('saved'), pg_temp.fx('cem'));
delete from public.roll_call_students where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ben');

select pg_temp.assert_rows(
  format($$ select student_id, mark_id, marked_by from public.roll_call_students where roll_call_id = %s $$, pg_temp.fx('saved')),
  format($$ values (%s::bigint, %s::bigint, %L::uuid), (%s, null, null) $$,
    pg_temp.fx('ada'), pg_temp.mark('absent'), :'colleague', pg_temp.fx('cem')),
  'a saved Roll call''s marks and students can be changed by any staff member'
);
select pg_temp.assert_eq((select status from public.roll_calls where id = pg_temp.fx('saved')), 'saved',
  'it stays saved');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select action, student_id, mark_id, note from pg_temp.row_entries(%s) $$, pg_temp.fx('saved')),
  format($$ values ('update'::text, %s::bigint, %s::bigint, null::text), ('update', %s, %s, 'picked up early'),
                   ('insert', %s, null, null), ('delete', %s, null, null) $$,
    pg_temp.fx('ada'), pg_temp.mark('absent'), pg_temp.fx('ben'), pg_temp.mark('present'), pg_temp.fx('cem'), pg_temp.fx('ben')),
  'each change writes exactly one entry with the Roll call, the student and the mark; a change to nothing writes none'
);
select pg_temp.assert(
  (select bool_and(actor_id = :'colleague'::uuid and (coalesce(new_data, old_data) ->> 'roll_call_id')::bigint = pg_temp.fx('saved'))
   from public.audit_log where table_name = 'roll_call_students'),
  'the entries are by the colleague and name the Roll call'
);

-- ─────────────────────────────────────────────────────────────
-- Deactivating a Student keeps their rows, and writes no Roll call entries.
-- ─────────────────────────────────────────────────────────────
delete from public.audit_log where table_name in ('roll_calls', 'roll_call_students');
select pg_temp.act_as_staff();
update public.students set is_active = false where id = pg_temp.fx('ada');
select pg_temp.assert_eq(
  (select count(*) from public.roll_call_students where student_id = pg_temp.fx('ada')), 2::bigint,
  'a deactivated Student keeps their rows in saved and open Roll calls'
);
select pg_temp.assert_eq(
  (select mark_id from public.roll_call_students where roll_call_id = pg_temp.fx('saved') and student_id = pg_temp.fx('ada')),
  pg_temp.mark('absent'), 'and their marks'
);
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.audit_log where table_name in ('roll_calls', 'roll_call_students')), 0::bigint,
  'deactivating writes no Roll call entries'
);

-- ─────────────────────────────────────────────────────────────
-- Deleting a Student removes their rows; the saved Roll call's History keeps the trail.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as remover \gset
delete from public.students where id = pg_temp.fx('cem');
select pg_temp.assert(not exists (select 1 from public.roll_call_students where student_id = pg_temp.fx('cem')),
  'a deleted Student''s rows are gone');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select action, actor_id, (old_data ->> 'roll_call_id')::bigint, (old_data ->> 'student_id')::bigint
     from public.audit_log where table_name = 'roll_call_students' $$,
  format($$ values ('delete'::text, %L::uuid, %s::bigint, %s::bigint) $$, :'remover', pg_temp.fx('saved'), pg_temp.fx('cem')),
  'their removal from a saved Roll call is one entry, by whoever deleted them'
);
-- Ben is in the open Roll call only; deleting him writes nothing for it.
delete from public.audit_log where table_name = 'roll_call_students';
select pg_temp.act_as(:'remover');
delete from public.students where id = pg_temp.fx('ben');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.roll_call_students where roll_call_id = pg_temp.fx('open')), 1::bigint,
  'a deleted Student leaves an open Roll call too'
);
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'roll_call_students'), 0::bigint,
  'their removal from an open Roll call writes nothing');

-- ─────────────────────────────────────────────────────────────
-- Deleting a saved Roll call is one entry; its rows go with it and write none.
-- ─────────────────────────────────────────────────────────────
delete from public.audit_log where table_name in ('roll_calls', 'roll_call_students');
select pg_temp.act_as(:'colleague');
delete from public.roll_calls where id = pg_temp.fx('saved');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select action, row_id, actor_id, old_data ->> 'status' from public.audit_log where table_name = 'roll_calls' $$,
  format($$ values ('delete'::text, %s::bigint, %L::uuid, 'saved'::text) $$, pg_temp.fx('saved'), :'colleague'),
  'deleting a saved Roll call writes exactly one entry, by whoever deleted it'
);
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'roll_call_students'), 0::bigint,
  'its rows write none');
select pg_temp.assert(not exists (select 1 from public.roll_call_students where roll_call_id = pg_temp.fx('saved')),
  'its rows are gone');

-- A Student account can't delete one.
select pg_temp.create_student_account(pg_temp.create_student('Dan', 'Correction')) as account \gset
select pg_temp.act_as(:'account');
delete from public.roll_calls where id = pg_temp.fx('open');
select pg_temp.act_as_owner();
select pg_temp.assert(exists (select 1 from public.roll_calls where id = pg_temp.fx('open')),
  'a Student account''s delete changes nothing');
