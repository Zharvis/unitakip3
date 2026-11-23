-- A Student's own record in History (see docs/CONTEXT.md, "Authorship"): creating, renaming,
-- deactivating, reactivating, pausing, resuming, editing the notes and deleting each leave one
-- audit entry under `students` with who and before/after. Travel time keeps its own entry only,
-- an update that changes nothing leaves none, and the snapshots never hold Travel time.

-- ─────────────────────────────────────────────────────────────
-- Admins create Students: one entry each, also for several in one statement (a bulk paste).
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as creator \gset
insert into public.students (first_name, last_name, notes) values ('Ada', 'Audit', 'Likes maths')
  returning pg_temp.remember('ada', id);
insert into public.students (first_name, last_name) values ('Ben', 'Audit'), ('Cem', 'Audit')
  returning pg_temp.remember(first_name, id);

-- ─────────────────────────────────────────────────────────────
-- Staff change a Student; each change is one entry with its actor.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as editor \gset
update public.students set first_name = 'Adele' where id = pg_temp.fx('ada');
update public.students set is_active = false where id = pg_temp.fx('ada');
update public.students set is_active = true where id = pg_temp.fx('ada');
update public.students set outside_paused = true where id = pg_temp.fx('ada');
update public.students set outside_paused = false where id = pg_temp.fx('ada');
update public.students set notes = 'Likes physics' where id = pg_temp.fx('ada');

-- Travel time keeps its own entry and leaves none here; neither does an update that changes
-- nothing (the same values, or only the bookkeeping column).
update public.students set travel_minutes = 30 where id = pg_temp.fx('ada');
update public.students set first_name = 'Adele', notes = 'Likes physics' where id = pg_temp.fx('ada');
update public.students set updated_at = now() - interval '1 day' where id = pg_temp.fx('ada');

-- Admins delete a Student; the entry keeps their last state, name included.
select pg_temp.act_as_admin() as remover \gset
delete from public.students where id = pg_temp.fx('Ben');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select row_id, action, actor_id, old_data, new_data from public.audit_log
            where table_name = 'students' and row_id = any(%L::bigint[]) $$,
         pg_temp.fx_ids('ada', 'Ben', 'Cem')),
  format($$ values
      (%1$s::bigint, 'insert'::text, %4$L::uuid, null::jsonb,
        jsonb_build_object('student_id', %1$s, 'first_name', 'Ada', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true, 'outside_paused', false)),
      (%2$s::bigint, 'insert'::text, %4$L::uuid, null::jsonb,
        jsonb_build_object('student_id', %2$s, 'first_name', 'Ben', 'last_name', 'Audit', 'notes', null, 'is_active', true, 'outside_paused', false)),
      (%3$s::bigint, 'insert'::text, %4$L::uuid, null::jsonb,
        jsonb_build_object('student_id', %3$s, 'first_name', 'Cem', 'last_name', 'Audit', 'notes', null, 'is_active', true, 'outside_paused', false)),
      (%1$s::bigint, 'update'::text, %5$L::uuid,
        jsonb_build_object('student_id', %1$s, 'first_name', 'Ada',   'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true, 'outside_paused', false),
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true, 'outside_paused', false)),
      (%1$s::bigint, 'update'::text, %5$L::uuid,
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true,  'outside_paused', false),
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', false, 'outside_paused', false)),
      (%1$s::bigint, 'update'::text, %5$L::uuid,
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', false, 'outside_paused', false),
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true,  'outside_paused', false)),
      (%1$s::bigint, 'update'::text, %5$L::uuid,
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true, 'outside_paused', false),
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true, 'outside_paused', true)),
      (%1$s::bigint, 'update'::text, %5$L::uuid,
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true, 'outside_paused', true),
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths', 'is_active', true, 'outside_paused', false)),
      (%1$s::bigint, 'update'::text, %5$L::uuid,
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes maths',   'is_active', true, 'outside_paused', false),
        jsonb_build_object('student_id', %1$s, 'first_name', 'Adele', 'last_name', 'Audit', 'notes', 'Likes physics', 'is_active', true, 'outside_paused', false)),
      (%2$s::bigint, 'delete'::text, %6$L::uuid,
        jsonb_build_object('student_id', %2$s, 'first_name', 'Ben', 'last_name', 'Audit', 'notes', null, 'is_active', true, 'outside_paused', false),
        null::jsonb) $$,
    pg_temp.fx('ada'), pg_temp.fx('Ben'), pg_temp.fx('Cem'), :'creator', :'editor', :'remover'),
  'audit: each change to a Student is logged once under students, with its actor and before/after; Travel time and no-ops are not'
);

select pg_temp.assert_eq(
  (select count(*) from public.audit_log where table_name = 'student_travel_time' and row_id = pg_temp.fx('ada')), 1::bigint,
  'audit: the Travel time change keeps its single student_travel_time entry');
