-- Editing an Exception (see docs/CONTEXT.md, "Exception"): staff change it in place and History
-- gets an audit entry with who and before/after; a Student account can't change it.
--
--   ada   has a Student account and one Exception at the doctor's.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Edit'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset
select pg_temp.remember('doctor', pg_temp.create_location('Doctor'));
select pg_temp.remember('exam', pg_temp.create_location('Exam hall'));
select pg_temp.remember('visit', pg_temp.add_exception(pg_temp.fx('ada'),
  '2026-12-01 09:00+01', '2026-12-01 10:00+01', pg_temp.fx('doctor'), 'Dentist'));

-- ─────────────────────────────────────────────────────────────
-- Staff edit it; the update is audited with its actor and before/after.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as staff_user \gset
update public.student_exceptions
  set ends_at = '2026-12-01 10:30+01', location_id = pg_temp.fx('exam'), title = 'Exam', note = 'Room 4'
  where id = pg_temp.fx('visit');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select actor_id,
                   old_data ->> 'title', (old_data ->> 'ends_at')::timestamptz, (old_data ->> 'location_id')::bigint,
                   old_data ->> 'note',
                   new_data ->> 'title', (new_data ->> 'ends_at')::timestamptz, (new_data ->> 'location_id')::bigint,
                   new_data ->> 'note', (new_data ->> 'student_id')::bigint
            from public.audit_log
            where table_name = 'student_exceptions' and row_id = %s and action = 'update' $$, pg_temp.fx('visit')),
  format($$ values (%L::uuid,
                    'Dentist'::text, '2026-12-01 10:00+01'::timestamptz, %s::bigint, null::text,
                    'Exam'::text, '2026-12-01 10:30+01'::timestamptz, %s::bigint, 'Room 4'::text, %s::bigint) $$,
    :'staff_user', pg_temp.fx('doctor'), pg_temp.fx('exam'), pg_temp.fx('ada')),
  'audit: an edit is logged once, with its actor and the Exception before and after'
);
select pg_temp.assert_eq(
  (select updated_by from public.student_exceptions where id = pg_temp.fx('visit')), :'staff_user'::uuid,
  'the edit is recorded as the Exception''s last change'
);

-- ─────────────────────────────────────────────────────────────
-- A Student account can't edit its own Exception.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'ada_user');
update public.student_exceptions set title = 'Free day' where id = pg_temp.fx('visit');

select pg_temp.act_as_owner();
select pg_temp.assert_eq((select title from public.student_exceptions where id = pg_temp.fx('visit')), 'Exam',
  'student: cannot edit their own Exception');
