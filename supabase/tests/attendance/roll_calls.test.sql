-- Roll calls and their students: staff start, mark and save them, Student accounts and pending
-- users see nothing. A Roll call starts in one call with its active students; who marked a row
-- and when is set by the database. History records a Roll call's start and its save (with the
-- counts per mark), not the marking while it is open; once saved, each student row change is
-- one entry, and deleting a Roll call is one entry. A used title or mark can't be deleted.

-- Verify pre-existing (seeded) roll_calls all have valid, unique backfilled public_ids.
select pg_temp.assert(
  (select count(*) > 0 and bool_and(public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$') and count(*) = count(distinct public_id)
   from public.roll_calls),
  'existing seeded roll_calls have unique, valid public_ids'
);

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Rollcall'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Rollcall'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Rollcall'));
select pg_temp.remember('old', pg_temp.create_student('Old', 'Rollcall', false));
select pg_temp.remember('evening', pg_temp.create_roll_call_title('Evening roll call'));
select pg_temp.remember('retired_title', pg_temp.create_roll_call_title('Old check'));
update public.roll_call_titles set retired_at = now() where id = pg_temp.fx('retired_title');
insert into public.roll_call_marks (name, code, color, position, retired_at) values (pg_temp.unique_name('Gone'), 'ωg', '#123456', 99, now());
select pg_temp.remember('gone', (select max(id) from public.roll_call_marks));

-- The fixtures' own entries are not what this file looks at.
delete from public.audit_log where table_name in ('roll_calls', 'roll_call_students');

create function pg_temp.entries(p_table text)
returns bigint
language sql
as $$ select count(*) from public.audit_log where table_name = p_table $$;

-- ─────────────────────────────────────────────────────────────
-- Starting: staff start a Roll call with its students in one call.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as starter \gset
select pg_temp.remember('rc', public.start_roll_call(pg_temp.fx('evening'), 'group', 'Study hall A',
  jsonb_build_array(
    jsonb_build_object('student_id', pg_temp.fx('ada')),
    jsonb_build_object('student_id', pg_temp.fx('ben')),
    jsonb_build_object('student_id', pg_temp.fx('ben')),
    jsonb_build_object('student_id', pg_temp.fx('old')))));

select pg_temp.assert_rows(
  format($$ select title_id, status, scope_kind, scope_label, started_by, saved_at from public.roll_calls where id = %s $$, pg_temp.fx('rc')),
  format($$ values (%s::bigint, 'open'::text, 'group'::text, 'Study hall A'::text, %L::uuid, null::timestamptz) $$,
    pg_temp.fx('evening'), :'starter'),
  'a started Roll call is open, under its title and scope, started by the staff member'
);
select pg_temp.assert_rows(
  format($$ select student_id, mark_id, marked_by from public.roll_call_students where roll_call_id = %s $$, pg_temp.fx('rc')),
  format($$ values (%s::bigint, null::bigint, null::uuid), (%s, null, null) $$, pg_temp.fx('ada'), pg_temp.fx('ben')),
  'its students are the active ones given, each once and unmarked'
);

select pg_temp.assert_raises(
  format($$ select pg_temp.start_roll_call(%s, array[%s]) $$, pg_temp.fx('evening'), pg_temp.fx('old')),
  'a Roll call without an active student cannot be started', 'P0002');
select pg_temp.assert_raises(
  format($$ select pg_temp.start_roll_call(%s, array[%s]) $$, pg_temp.fx('retired_title'), pg_temp.fx('ada')),
  'a retired title cannot be started', '22023');
select pg_temp.assert_raises(
  format($$ select pg_temp.start_roll_call(-1, array[%s]) $$, pg_temp.fx('ada')),
  'an unknown title cannot be started', '22023');
select pg_temp.assert_raises(
  format($$ select pg_temp.start_roll_call(%s, array[%s, -1]) $$, pg_temp.fx('evening'), pg_temp.fx('ada')),
  'an unknown student fails the whole start', '23503');
select pg_temp.assert_eq(
  (select count(*) from public.roll_calls where title_id = pg_temp.fx('evening')), 1::bigint,
  'a failed start leaves no Roll call behind'
);

-- Started-by can't be faked, and a saved Roll call never goes back to open.
update public.roll_calls set started_by = null, started_at = now() - interval '1 day' where id = pg_temp.fx('rc');
select pg_temp.assert_eq(
  (select started_by from public.roll_calls where id = pg_temp.fx('rc')), :'starter'::uuid,
  'started_by is kept by the database'
);

-- ─────────────────────────────────────────────────────────────
-- Marking: marked_by and marked_at come from the signed-in user.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as marker \gset
update public.roll_call_students set mark_id = pg_temp.mark('present'), marked_by = :'starter'::uuid,
  marked_at = '2000-01-01'
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
select pg_temp.assert_rows(
  format($$ select mark_id, marked_by, marked_at = now() from public.roll_call_students
            where roll_call_id = %s and student_id = %s $$, pg_temp.fx('rc'), pg_temp.fx('ada')),
  format($$ values (%s::bigint, %L::uuid, true) $$, pg_temp.mark('present'), :'marker'),
  'marking sets marked_by and marked_at from the signed-in user, whatever the client sends'
);
update public.roll_call_students set marked_by = :'starter'::uuid
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
select pg_temp.assert_eq(
  (select marked_by from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada')),
  :'marker'::uuid,
  'marked_by cannot be changed on its own'
);
update public.roll_call_students set note = 'came back 21:40'
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ben');
select pg_temp.assert_eq(
  (select marked_by from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ben')),
  :'marker'::uuid,
  'a note is attributed the same way'
);
update public.roll_call_students set mark_id = null
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
select pg_temp.assert(
  (select mark_id is null from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada')),
  'a mark can be cleared back to unmarked'
);
select pg_temp.assert_raises(
  format($$ update public.roll_call_students set mark_id = %s where roll_call_id = %s and student_id = %s $$,
    pg_temp.fx('gone'), pg_temp.fx('rc'), pg_temp.fx('ada')),
  'a retired mark cannot be given', '22023');
select pg_temp.assert_raises(
  format($$ update public.roll_call_students set note = repeat('x', 201) where roll_call_id = %s and student_id = %s $$,
    pg_temp.fx('rc'), pg_temp.fx('ada')),
  'a note is short', '23514');

-- Adding and removing students while open; only active Students can be added.
insert into public.roll_call_students (roll_call_id, student_id, marked_by)
  values (pg_temp.fx('rc'), pg_temp.fx('cem'), :'starter'::uuid);
select pg_temp.assert(
  (select marked_by is null from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('cem')),
  'an added student is unmarked, whatever the client sends'
);
select pg_temp.assert_raises(
  format($$ insert into public.roll_call_students (roll_call_id, student_id) values (%s, %s) $$, pg_temp.fx('rc'), pg_temp.fx('old')),
  'an inactive Student cannot be added', '22023');
select pg_temp.assert_raises(
  format($$ insert into public.roll_call_students (roll_call_id, student_id) values (%s, %s) $$, pg_temp.fx('rc'), pg_temp.fx('cem')),
  'a student is in a Roll call once', '23505');
delete from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('cem');
update public.roll_call_students set mark_id = pg_temp.mark('present')
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
update public.roll_call_students set mark_id = pg_temp.mark('absent')
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ben');

-- ─────────────────────────────────────────────────────────────
-- Access: Student accounts and pending users see nothing and can't start or mark.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.roll_calls', 'anon cannot read Roll calls', '42501');
select pg_temp.assert_raises('select * from public.roll_call_students', 'anon cannot read Roll call students', '42501');
select pg_temp.assert_raises('select * from public.roll_call_summaries', 'anon cannot read the overview', '42501');

select pg_temp.act_as_pending();
select pg_temp.assert(not exists (select 1 from public.roll_calls) and not exists (select 1 from public.roll_call_students)
  and not exists (select 1 from public.roll_call_summaries), 'pending users see no Roll calls');
select pg_temp.assert_raises(format($$ select pg_temp.start_roll_call(%s, array[%s]) $$, pg_temp.fx('evening'), pg_temp.fx('ada')),
  'pending users cannot start a Roll call', '42501');

select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('ada')) as account \gset
select pg_temp.act_as(:'account');
select pg_temp.assert(not exists (select 1 from public.roll_calls) and not exists (select 1 from public.roll_call_students),
  'a Student account sees no Roll calls, its own rows included');
select pg_temp.assert_raises(format($$ select pg_temp.start_roll_call(%s, array[%s]) $$, pg_temp.fx('evening'), pg_temp.fx('ada')),
  'a Student account cannot start a Roll call', '42501');
update public.roll_call_students set mark_id = pg_temp.mark('present') where roll_call_id = pg_temp.fx('rc');
select pg_temp.assert_raises(format($$ insert into public.roll_calls (title_id) values (%s) $$, pg_temp.fx('evening')),
  'a Student account cannot add a Roll call', '42501');

-- ─────────────────────────────────────────────────────────────
-- The overview reads each Roll call with its counts per mark.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_rows(
  format($$ select status, total, unmarked, counts from public.roll_call_summaries where id = %s $$, pg_temp.fx('rc')),
  format($$ values ('open'::text, 2::bigint, 0::bigint, jsonb_build_object(%L, 1, %L, 1)) $$,
    pg_temp.mark('present'), pg_temp.mark('absent')),
  'the overview counts the students, the unmarked ones and each mark (a Student account''s update changed nothing)'
);

-- ─────────────────────────────────────────────────────────────
-- History while open: only the start. Then the save, with the counts per mark.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select action, actor_id from public.audit_log where table_name = 'roll_calls' $$,
  format($$ values ('insert'::text, %L::uuid) $$, :'starter'),
  'starting writes one entry, by the starter; nothing else on the Roll call while open'
);
select pg_temp.assert_eq(pg_temp.entries('roll_call_students'), 0::bigint,
  'marking, notes, adding and removing write nothing while the Roll call is open');

select pg_temp.act_as_staff() as saver \gset
update public.roll_calls set status = 'saved', saved_by = null where id = pg_temp.fx('rc');
select pg_temp.assert_rows(
  format($$ select status, saved_by, saved_at is not null from public.roll_calls where id = %s $$, pg_temp.fx('rc')),
  format($$ values ('saved'::text, %L::uuid, true) $$, :'saver'),
  'saving sets saved_by and saved_at from the signed-in user'
);
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select action, actor_id, new_data->>'status', new_data->'counts', (new_data->>'unmarked')::int
     from public.audit_log where table_name = 'roll_calls' and action = 'update' $$,
  format($$ values ('update'::text, %L::uuid, 'saved'::text, jsonb_build_object(%L, 1, %L, 1), 0) $$,
    :'saver', pg_temp.mark('present'), pg_temp.mark('absent')),
  'saving writes one entry, carrying the counts per mark at save'
);

select pg_temp.act_as(:'saver');
select pg_temp.assert_raises(format($$ update public.roll_calls set status = 'open' where id = %s $$, pg_temp.fx('rc')),
  'a saved Roll call cannot be reopened', '22023');

-- Once saved, each change to a student row is one entry.
update public.roll_call_students set mark_id = pg_temp.mark('excused')
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ben');
insert into public.roll_call_students (roll_call_id, student_id) values (pg_temp.fx('rc'), pg_temp.fx('cem'));
delete from public.roll_call_students where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('cem');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select action, (coalesce(new_data, old_data)->>'student_id')::bigint from public.audit_log where table_name = 'roll_call_students' $$,
  format($$ values ('update'::text, %s::bigint), ('insert', %s), ('delete', %s) $$, pg_temp.fx('ben'), pg_temp.fx('cem'), pg_temp.fx('cem')),
  'once saved, each student row change writes one entry, naming the student'
);

-- ─────────────────────────────────────────────────────────────
-- A used title or mark can't be deleted.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin();
select pg_temp.assert_raises(format($$ delete from public.roll_call_titles where id = %s $$, pg_temp.fx('evening')),
  'a title a Roll call uses cannot be deleted', '23503');
insert into public.roll_call_marks (name, code, color, position) values (pg_temp.unique_name('Late'), 'ωl', '#7c3aed', 98);
select pg_temp.remember('late', (select max(id) from public.roll_call_marks));
select pg_temp.act_as(:'saver');
update public.roll_call_students set mark_id = pg_temp.fx('late')
  where roll_call_id = pg_temp.fx('rc') and student_id = pg_temp.fx('ada');
select pg_temp.act_as_admin();
select pg_temp.assert_raises(format($$ delete from public.roll_call_marks where id = %s $$, pg_temp.fx('late')),
  'a mark a Roll call uses cannot be deleted', '23503');

-- ─────────────────────────────────────────────────────────────
-- Deleting a Roll call is one entry; its rows go with it and write none.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
delete from public.audit_log where table_name in ('roll_calls', 'roll_call_students');
select pg_temp.act_as(:'saver');
delete from public.roll_calls where id = pg_temp.fx('rc');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(pg_temp.entries('roll_calls'), 1::bigint, 'deleting a Roll call writes one entry');
select pg_temp.assert_eq(pg_temp.entries('roll_call_students'), 0::bigint, 'its rows go with it and write none');
select pg_temp.assert(not exists (select 1 from public.roll_call_students where roll_call_id = pg_temp.fx('rc')),
  'its rows are gone');

-- ─────────────────────────────────────────────────────────────
-- public_id on roll_calls: direct insert, RPCs (start_roll_call, copy_roll_call),
-- roll_call_summaries, CHECK/UNIQUE constraints, immutability, and link rewriting.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.remember('rc_pub_src', public.start_roll_call(pg_temp.fx('evening'), 'selection', null,
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada')))));
select pg_temp.remember('rc_pub_copy', public.copy_roll_call(pg_temp.fx('rc_pub_src'),
  jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada')))));

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.roll_calls where id = pg_temp.fx('rc_pub_src')),
  'start_roll_call populates a valid public_id'
);
select pg_temp.assert(
  (select r1.public_id <> r2.public_id and r2.public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$'
   from public.roll_calls r1, public.roll_calls r2
   where r1.id = pg_temp.fx('rc_pub_src') and r2.id = pg_temp.fx('rc_pub_copy')),
  'copy_roll_call populates a distinct valid public_id'
);
select pg_temp.assert_eq(
  (select public_id from public.roll_call_summaries where id = pg_temp.fx('rc_pub_src')),
  (select public_id from public.roll_calls where id = pg_temp.fx('rc_pub_src')),
  'roll_call_summaries exposes rc.public_id'
);

-- Direct insert: auto-generated when omitted, explicit valid preserved, invalid/duplicate rejected.
select pg_temp.act_as_owner();
insert into public.roll_calls (title_id) values (pg_temp.fx('evening'));
select pg_temp.remember('rc_pub_direct', (select max(id) from public.roll_calls));
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.roll_calls where id = pg_temp.fx('rc_pub_direct')),
  'direct insert into roll_calls auto-populates a valid public_id'
);
insert into public.roll_calls (title_id, public_id) values (pg_temp.fx('evening'), 'k9x2m8');
select pg_temp.assert_eq(
  (select public_id from public.roll_calls where id = (select max(id) from public.roll_calls)), 'k9x2m8',
  'direct insert with valid explicit public_id keeps it'
);

select pg_temp.assert_raises(
  format($$ insert into public.roll_calls (title_id, public_id) values (%s, 'K9X2M8') $$, pg_temp.fx('evening')),
  'uppercase public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.roll_calls (title_id, public_id) values (%s, 'i12345') $$, pg_temp.fx('evening')),
  'disallowed letter i in public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.roll_calls (title_id, public_id) values (%s, 'abc12') $$, pg_temp.fx('evening')),
  'short public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.roll_calls (title_id, public_id) values (%s, 'k9x2m8') $$, pg_temp.fx('evening')),
  'duplicate public_id fails UNIQUE constraint', '23505'
);

-- Immutability on roll_calls.
select pg_temp.assert_raises(
  format($$ update public.roll_calls set public_id = 'm8n7p6' where id = %s $$, pg_temp.fx('rc_pub_src')),
  'updating roll_calls.public_id is rejected', '23514'
);

-- Notification and scheduled_notification link rewriting for /attendance/<id>.
do $$
declare
  v_rc_id   bigint := pg_temp.fx('rc_pub_src');
  v_rc_pub  text := (select public_id from public.roll_calls where id = v_rc_id);
  v_staff   uuid := pg_temp.create_user('staff');
  v_n1      bigint;
  v_n2      bigint;
  v_n3      bigint;
  v_n4      bigint;
  v_n5      bigint;
  v_s1      bigint;
  v_s2      bigint;
  v_s3      bigint;
begin
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'attendance', 'test', '/attendance/' || v_rc_id) returning id into v_n1;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'attendance', 'test', '/attendance/' || v_rc_id || '?from=2026-01-01#top') returning id into v_n2;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'attendance', 'test', '/attendance/students/' || v_rc_id) returning id into v_n3;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'attendance', 'test', '/attendance/999999999') returning id into v_n4;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'attendance', 'test', '/attendance/report') returning id into v_n5;

  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('attendance', 'test', 'user', v_staff, '/attendance/' || v_rc_id || '/edit', now()) returning id into v_s1;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('attendance', 'test', 'user', v_staff, '/attendance/students/' || v_rc_id, now()) returning id into v_s2;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('attendance', 'test', 'user', v_staff, '/attendance/999999999', now()) returning id into v_s3;

  perform public.rewrite_entity_notification_links('/attendance', 'public.roll_calls');

  perform pg_temp.assert_eq((select link from public.notifications where id = v_n1),
    '/attendance/' || v_rc_pub, 'rewrites exact /attendance/<id> notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n2),
    '/attendance/' || v_rc_pub || '?from=2026-01-01#top', 'preserves query and hash when rewriting notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n3),
    '/attendance/students/' || v_rc_id, 'leaves /attendance/students/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n4),
    '/attendance/999999999', 'leaves missing target /attendance/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n5),
    '/attendance/report', 'leaves /attendance/report untouched');

  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s1),
    '/attendance/' || v_rc_pub || '/edit', 'rewrites scheduled_notifications link preserving subpath');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s2),
    '/attendance/students/' || v_rc_id, 'leaves scheduled_notifications /attendance/students/<id> untouched');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s3),
    '/attendance/999999999', 'leaves scheduled_notifications missing target untouched');
end $$;
