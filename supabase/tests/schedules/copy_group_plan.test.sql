-- Copying a Group or Club plan from another Season (copy_group_plan): every entry of the source
-- Season is copied into an empty target Season, all or nothing, attributed to the acting user.

select pg_temp.create_location('Room') as room \gset
select pg_temp.create_location('Pitch') as pitch \gset
select pg_temp.create_season('Winter') as winter \gset
select pg_temp.create_season('Summer') as summer \gset
select pg_temp.create_season('Autumn') as autumn \gset
select pg_temp.create_group('Study hall') as study \gset
select pg_temp.create_group('Other') as other \gset
select pg_temp.create_club('Football') as football \gset

select pg_temp.add_group_entry(:study, :winter, 1, '14:00', '15:30', :room, 'Homework');
select pg_temp.add_group_entry(:study, :winter, 3, '16:00', '17:00', :pitch, null);
select pg_temp.add_group_entry(:study, :winter, 5, '08:15', '09:00', :room, 'Breakfast');
-- Another Group's entries in the same Seasons are not copied, and don't count as the target's.
select pg_temp.add_group_entry(:other, :winter, 2, '10:00', '11:00', :room, 'Not mine');
select pg_temp.add_group_entry(:other, :summer, 2, '10:00', '11:00', :room, 'Not mine');

-- Staff copy a Group's plan: the same entries, now in the target Season.
select pg_temp.act_as_staff() as staff \gset
select pg_temp.assert_eq(public.copy_group_plan(:study, :winter, :summer), 3, 'the copy returns how many entries it made');
select pg_temp.assert_rows(
  format('select weekday, start_time, end_time, location_id, title from public.group_schedule_entries
          where group_id = %s and season_id = %s', :study, :summer),
  format('select weekday, start_time, end_time, location_id, title from public.group_schedule_entries
          where group_id = %s and season_id = %s', :study, :winter),
  'the target gets the same entries as the source'
);
select pg_temp.assert_eq(
  (select count(*)::int from public.group_schedule_entries where group_id = :study and season_id = :winter),
  3, 'the source keeps its entries'
);
select pg_temp.assert_eq(
  (select count(*)::int from public.group_schedule_entries where group_id = :other and season_id = :summer),
  1, 'another Group''s plan in the target is left alone'
);

-- The copies are normal entries by the acting user, in History.
select pg_temp.act_as_owner();
select pg_temp.assert(
  (select bool_and(created_by = :'staff' and updated_by = :'staff')
   from public.group_schedule_entries where group_id = :study and season_id = :summer),
  'the acting user is the author of the copies'
);
select pg_temp.assert_rows(
  format('select row_id, actor_id from public.audit_log
          where table_name = ''group_schedule_entries'' and action = ''insert'' and actor_id = %L', :'staff'),
  format('select id, %L::uuid from public.group_schedule_entries where group_id = %s and season_id = %s',
         :'staff', :study, :summer),
  'every copy is logged as an insert by the acting user'
);
select pg_temp.act_as(:'staff');
update public.group_schedule_entries set title = 'Edited'
where group_id = :study and season_id = :summer and weekday = 1;
delete from public.group_schedule_entries where group_id = :study and season_id = :summer and weekday = 3;
select pg_temp.assert_rows(
  format('select weekday, title from public.group_schedule_entries where group_id = %s and season_id = %s',
         :study, :summer),
  'values (1::smallint, ''Edited''), (5::smallint, ''Breakfast'')',
  'copies can be edited and deleted'
);

-- Refusals: a target that already has entries, and the same Season as source and target.
select pg_temp.assert_raises(
  format('select public.copy_group_plan(%s, %s, %s)', :study, :winter, :summer),
  'a target with entries is refused', '55000'
);
select pg_temp.assert_raises(
  format('select public.copy_group_plan(%s, %s, %s)', :study, :winter, :winter),
  'the same Season as source and target is refused', '22023'
);
select pg_temp.assert_eq(
  (select count(*)::int from public.group_schedule_entries where group_id = :study and season_id = :summer),
  2, 'a refused copy changes nothing'
);

-- All or nothing: when one entry can't be inserted, none is.
select pg_temp.act_as_owner();
alter table public.group_schedule_entries
  add constraint test_no_breakfast check (title is distinct from 'Breakfast') not valid;
select pg_temp.act_as(:'staff');
select pg_temp.assert_raises(
  format('select public.copy_group_plan(%s, %s, %s)', :study, :winter, :autumn),
  'a copy with a failing entry fails', '23514'
);
select pg_temp.assert_eq(
  (select count(*)::int from public.group_schedule_entries where group_id = :study and season_id = :autumn),
  0, 'a failed copy leaves the target empty'
);
select pg_temp.act_as_owner();
alter table public.group_schedule_entries drop constraint test_no_breakfast;

-- A Club is copied like a Group (ADR 0001).
select pg_temp.add_group_entry(:football, :summer, 2, '17:00', '18:30', :pitch, 'Training');
select pg_temp.add_group_entry(:football, :summer, 4, '17:00', '18:30', :pitch, 'Training');
select pg_temp.act_as_staff();
select pg_temp.assert_eq(public.copy_group_plan(:football, :summer, :autumn), 2, 'a Club''s plan is copied');
select pg_temp.assert_rows(
  format('select weekday, start_time, end_time, location_id, title from public.group_schedule_entries
          where group_id = %s and season_id = %s', :football, :autumn),
  format('select weekday, start_time, end_time, location_id, title from public.group_schedule_entries
          where group_id = %s and season_id = %s', :football, :summer),
  'the Club''s target gets the same entries'
);

-- Admins may copy too (they are staff).
select pg_temp.act_as_admin();
select pg_temp.assert_eq(public.copy_group_plan(:study, :winter, :autumn), 3, 'an admin can copy a plan');

-- A Student account (even a member) and a signed-out visitor can't.
select pg_temp.act_as_owner();
select pg_temp.create_student('Ada') as ada \gset
insert into public.group_members (group_id, student_id) values (:other, :ada);
select pg_temp.create_student_account(:ada) as ada_user \gset
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises(
  format('select public.copy_group_plan(%s, %s, %s)', :other, :winter, :autumn),
  'a Student account cannot copy a plan', '42501'
);
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  format('select public.copy_group_plan(%s, %s, %s)', :other, :winter, :autumn),
  'a signed-out visitor cannot copy a plan', '42501'
);
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*)::int from public.group_schedule_entries where group_id = :other and season_id = :autumn),
  0, 'refused copies by non-staff change nothing'
);
