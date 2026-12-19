-- The three seeded Roll call marks are called Var, Yok and İzinli (#345). A new Facility gets them
-- under those names, and attendance_rename_seeded_marks() (run once by the migration) renames the
-- ones that still carry the old seeded names, Present, Absent and Excused, in every Facility. A
-- mark an admin renamed keeps its name, and a mark is left alone when its Facility already has
-- another mark with the new name.

select pg_temp.act_as_owner();

-- A new Facility gets the new names.
select pg_temp.remember('fresh', pg_temp.create_facility('Fresh'));
select pg_temp.assert_rows(
  format($$ select key, name from public.roll_call_marks where facility_id = %s and key is not null $$, pg_temp.fx('fresh')),
  $$ values ('present', 'Var'), ('absent', 'Yok'), ('excused', 'İzinli') $$,
  'a new Facility gets the seeded marks as Var, Yok and İzinli'
);

-- The seeded Facilities ran the migration already.
select pg_temp.assert_rows(
  format($$ select key, name from public.roll_call_marks where facility_id = %s and key is not null $$, pg_temp.default_facility_id()),
  $$ values ('present', 'Var'), ('absent', 'Yok'), ('excused', 'İzinli') $$,
  'an existing Facility''s seeded marks are renamed'
);

-- Untouched: still has the old names.
select pg_temp.remember('old', pg_temp.create_facility('Old'));
update public.roll_call_marks set name = case key
    when 'present' then 'Present' when 'absent' then 'Absent' when 'excused' then 'Excused' end
  where facility_id = pg_temp.fx('old') and key is not null;

-- Renamed by an admin, except excused, which still has its old name.
select pg_temp.remember('renamed', pg_temp.create_facility('Renamed'));
update public.roll_call_marks set name = case key
    when 'present' then 'Here' when 'absent' then 'Away' when 'excused' then 'Excused' end
  where facility_id = pg_temp.fx('renamed') and key is not null;

-- Old names, but an added mark is already called Var.
select pg_temp.remember('taken', pg_temp.create_facility('Taken'));
update public.roll_call_marks set name = case key
    when 'present' then 'Present' when 'absent' then 'Absent' when 'excused' then 'Excused' end
  where facility_id = pg_temp.fx('taken') and key is not null;
insert into public.roll_call_marks (facility_id, name, code, position)
  values (pg_temp.fx('taken'), 'Var', 'v', 4);

-- An added mark called Present is not a seeded mark and keeps its name.
insert into public.roll_call_marks (facility_id, name, code, position)
  values (pg_temp.fx('renamed'), 'Present', 'p2', 4);

select public.attendance_rename_seeded_marks();

select pg_temp.assert_rows(
  format($$ select key, name from public.roll_call_marks where facility_id = %s $$, pg_temp.fx('old')),
  $$ values ('present', 'Var'), ('absent', 'Yok'), ('excused', 'İzinli') $$,
  'marks with the old seeded names are renamed'
);
select pg_temp.assert_rows(
  format($$ select key, name from public.roll_call_marks where facility_id = %s $$, pg_temp.fx('renamed')),
  $$ values ('present', 'Here'), ('absent', 'Away'), ('excused', 'İzinli'), (null, 'Present') $$,
  'an admin''s renames are kept, and an added mark is never renamed'
);
select pg_temp.assert_rows(
  format($$ select key, name from public.roll_call_marks where facility_id = %s $$, pg_temp.fx('taken')),
  $$ values ('present', 'Present'), ('absent', 'Yok'), ('excused', 'İzinli'), (null, 'Var') $$,
  'a mark is skipped when its Facility already has a mark with the new name'
);

-- Running it again changes nothing.
select public.attendance_rename_seeded_marks();
select pg_temp.assert_rows(
  format($$ select key, name from public.roll_call_marks where facility_id in (%s, %s) $$, pg_temp.fx('old'), pg_temp.fx('taken')),
  $$ values ('present', 'Var'), ('absent', 'Yok'), ('excused', 'İzinli'),
            ('present', 'Present'), ('absent', 'Yok'), ('excused', 'İzinli'), (null, 'Var') $$,
  'running the rename again changes nothing'
);

-- It is internal: no client calls it.
select pg_temp.act_as_facility_admin();
select pg_temp.assert_raises($$ select public.attendance_rename_seeded_marks() $$,
  'authenticated cannot call attendance_rename_seeded_marks', '42501');
select pg_temp.act_as_anon();
select pg_temp.assert_raises($$ select public.attendance_rename_seeded_marks() $$,
  'anon cannot call attendance_rename_seeded_marks', '42501');
