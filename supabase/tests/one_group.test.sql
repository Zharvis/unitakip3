-- At most one Group per student (see docs/CONTEXT.md, "Group"); Clubs stay unlimited.
-- public.set_student_group(students, group or null) moves students into a Group, or clears it,
-- all or nothing.

select pg_temp.create_student('Ada', 'Group') as ada \gset
select pg_temp.create_student('Ben', 'Group') as ben \gset
select pg_temp.create_group('Study hall A') as hall_a \gset
select pg_temp.create_group('Study hall B') as hall_b \gset
select pg_temp.create_club('Football') as football \gset
select pg_temp.create_club('Chess') as chess \gset

-- The limit.
insert into public.group_members (group_id, student_id) values (:hall_a, :ada);
select pg_temp.assert_raises(
  format('insert into public.group_members (group_id, student_id) values (%s, %s)', :hall_b, :ada),
  'a second Group membership is rejected', '23505'
);
insert into public.group_members (group_id, student_id) values (:football, :ada), (:chess, :ada);
select pg_temp.assert_rows(
  format('select group_id from public.group_members where student_id = %s', :ada),
  format('select unnest(array[%s, %s, %s]::bigint[])', :hall_a, :football, :chess),
  'a student in a Group can join any number of Clubs'
);

-- Moving: staff set a student's Group in one step; Clubs are left alone.
select pg_temp.act_as_staff();
select pg_temp.assert_eq(public.set_student_group(array[:ada]::bigint[], :hall_b), 1, 'moving reports a change');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select group_id from public.group_members where student_id = %s', :ada),
  format('select unnest(array[%s, %s, %s]::bigint[])', :hall_b, :football, :chess),
  'set_student_group moves the student out of the old Group and keeps their Clubs'
);

select pg_temp.act_as_staff();
select pg_temp.assert_eq(public.set_student_group(array[:ada]::bigint[], :hall_b), 0, 'setting the same Group changes nothing');
select pg_temp.assert_eq(public.set_student_group(array[:ben]::bigint[], :hall_a), 1, 'a student without a Group can be given one');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select group_id from public.group_members where student_id = %s', :ben),
  format('select %s::bigint', :hall_a),
  'set_student_group adds the first Group'
);

-- Clearing.
select pg_temp.act_as_staff();
select pg_temp.assert_eq(public.set_student_group(array[:ada]::bigint[], null), 1, 'clearing reports a change');
select pg_temp.assert_eq(public.set_student_group(array[:ada]::bigint[], null), 0, 'clearing twice changes nothing');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select group_id from public.group_members where student_id = %s', :ada),
  format('select unnest(array[%s, %s]::bigint[])', :football, :chess),
  'clearing removes the Group and keeps the Clubs'
);

-- Many at once: counts the students that changed, and moves nobody when one of them fails.
select pg_temp.act_as_owner();
select pg_temp.create_student('Cem', 'Group') as cem \gset
select pg_temp.act_as_staff();
select pg_temp.assert_eq(
  public.set_student_group(array[:ada, :ben, :cem, :cem]::bigint[], :hall_b), 3,
  'moving several students counts each one that changed, once'
);
select pg_temp.assert_eq(
  public.set_student_group(array[:ada, :ben]::bigint[], :hall_b), 0,
  'moving students already in the Group changes nothing'
);
select pg_temp.assert_raises(
  format('select public.set_student_group(array[%s, %s]::bigint[], %s)', :ada, -1, :hall_a),
  'an unknown student fails the whole move', '23503'
);
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select distinct group_id from public.group_members where student_id in (%s, %s, %s) and group_kind = ''group''', :ada, :ben, :cem),
  format('select %s::bigint', :hall_b),
  'a failed move moves nobody'
);
select pg_temp.act_as_staff();
select pg_temp.assert_eq(public.set_student_group(array[:cem]::bigint[], null), 1, 'clearing one of many');
select pg_temp.assert_eq(public.set_student_group(array[:ada]::bigint[], null), 1, 'clearing Ada again');
select pg_temp.assert_eq(public.set_student_group(array[:ben]::bigint[], :hall_a), 1, 'putting Ben back');

-- Only Groups: a Club isn't a student's Group.
select pg_temp.act_as_staff();
select pg_temp.assert_raises(
  format('select public.set_student_group(array[%s]::bigint[], %s)', :ben, :football),
  'set_student_group refuses a Club', '22023'
);

-- Students can't use it, nor can anyone signed out.
select pg_temp.act_as_owner();
select pg_temp.create_student_account(:ben) as ben_user \gset
select pg_temp.act_as(:'ben_user');
select pg_temp.assert_raises(
  format('select public.set_student_group(array[%s]::bigint[], %s)', :ben, :hall_b),
  'a student cannot set a Group', '42501'
);
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  format('select public.set_student_group(array[%s]::bigint[], %s)', :ben, :hall_b),
  'anon cannot set a Group', '42501'
);
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select group_id from public.group_members where student_id = %s', :ben),
  format('select %s::bigint', :hall_a),
  'refused calls change nothing'
);
