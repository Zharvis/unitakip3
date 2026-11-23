-- Clubs (see docs/CONTEXT.md, "Club", and ADR 0001): stored as groups with kind = 'club'. The kind
-- is fixed at creation; Clubs follow the same permissions as Groups.

select pg_temp.create_student('Ada', 'Club') as ada \gset
select pg_temp.create_student('Ben', 'Club') as ben \gset
select pg_temp.create_season() as season \gset
select pg_temp.create_location('Pitch') as pitch \gset
select pg_temp.create_group('Study hall') as study \gset
select pg_temp.create_club('Football', array[:ada]::bigint[]) as football \gset

-- Kind: a group is a Group unless created as a Club.
select pg_temp.assert_eq((select kind::text from public.groups where id = :study), 'group', 'a new group defaults to kind group');
select pg_temp.assert_eq((select kind::text from public.groups where id = :football), 'club', 'a Club has kind club');
select pg_temp.assert_raises(
  format('insert into public.groups (name, kind) values (%L, null)', pg_temp.unique_name('No kind')),
  'kind is not null', '23502'
);

-- Kind is fixed at creation, even for the owner (and so for admins).
select pg_temp.assert_raises(
  format('update public.groups set kind = ''club'' where id = %s', :study),
  'a Group cannot become a Club', '23514'
);
select pg_temp.assert_raises(
  format('update public.groups set kind = ''group'' where id = %s', :football),
  'a Club cannot become a Group', '23514'
);
update public.groups set name = pg_temp.unique_name('Soccer'), kind = 'club' where id = :football;
select pg_temp.assert_eq((select kind::text from public.groups where id = :football), 'club', 'an update that keeps the kind works');

-- Students can't write Clubs, their members or their plans.
select pg_temp.act_as_owner();
select pg_temp.create_student_account(:ada) as ada_user \gset
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises(
  format('insert into public.groups (name, kind) values (%L, ''club'')', pg_temp.unique_name('Chess')),
  'a student cannot create a Club', '42501'
);
select pg_temp.assert_raises(
  format('insert into public.group_members (group_id, student_id) values (%s, %s)', :football, :ben),
  'a student cannot add Club members', '42501'
);
select pg_temp.assert_raises(
  format('insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id)
          values (%s, %s, 1, ''16:00'', ''17:00'', %s)', :football, :season, :pitch),
  'a student cannot add Club plan entries', '42501'
);
update public.groups set name = 'Hacked' where id = :football;
delete from public.groups where id = :football;
delete from public.group_members where group_id = :football;
select pg_temp.act_as_owner();
select pg_temp.assert(
  (select name <> 'Hacked' from public.groups where id = :football),
  'a student cannot rename a Club'
);
select pg_temp.assert(
  exists (select 1 from public.group_members where group_id = :football and student_id = :ada),
  'a student cannot remove Club members'
);

-- Staff: manage members and plans, but not the Club itself.
select pg_temp.act_as_staff();
select pg_temp.assert_raises(
  format('insert into public.groups (name, kind) values (%L, ''club'')', pg_temp.unique_name('Chess')),
  'staff cannot create a Club', '42501'
);
update public.groups set name = 'Renamed by staff' where id = :football;
delete from public.groups where id = :football;
insert into public.group_members (group_id, student_id) values (:football, :ben);
delete from public.group_members where group_id = :football and student_id = :ada;
insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id)
values (:football, :season, 1, '16:00', '17:00', :pitch);
select pg_temp.assert_raises(
  format('insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id)
          values (%s, %s, 1, ''17:00'', ''16:00'', %s)', :football, :season, :pitch),
  'Club plan entries follow the plan-entry rules', '23514'
);
select pg_temp.act_as_owner();
select pg_temp.assert(
  (select name <> 'Renamed by staff' from public.groups where id = :football),
  'staff cannot rename a Club'
);
select pg_temp.assert_rows(
  format('select student_id from public.group_members where group_id = %s', :football),
  format('select %s::bigint', :ben),
  'staff can add and remove Club members'
);
select pg_temp.assert(
  (select created_by is not null from public.group_schedule_entries where group_id = :football),
  'Club plan entries carry authorship'
);
select pg_temp.assert(
  exists (
    select 1 from public.audit_log
    where table_name = 'group_schedule_entries' and action = 'insert'
      and (new_data->>'group_id')::bigint = :football
  ),
  'Club plan entries are audited'
);

-- Admin: create, rename, recolour and delete Clubs.
select pg_temp.act_as_admin();
insert into public.groups (name, kind) values (pg_temp.unique_name('Chess'), 'club');
update public.groups set name = pg_temp.unique_name('Soccer'), color = '#123456' where id = :football;
select pg_temp.act_as_owner();
select pg_temp.assert_eq((select color from public.groups where id = :football), '#123456', 'admin can recolour a Club');
select pg_temp.act_as_admin();
delete from public.groups where id = :football;
select pg_temp.act_as_owner();
select pg_temp.assert(not exists (select 1 from public.groups where id = :football), 'admin can delete a Club');
select pg_temp.assert(
  not exists (select 1 from public.group_members where group_id = :football),
  'deleting a Club removes its memberships'
);

-- History still knows a deleted Club is a Club: the audit log keeps the deleted row, kind included.
select pg_temp.assert_eq(
  (select old_data->>'kind' from public.audit_log where table_name = 'groups' and action = 'delete' and row_id = :football),
  'club',
  'the audit log keeps a deleted Club with its kind'
);
select pg_temp.act_as_staff();
select pg_temp.assert(
  exists (select 1 from public.audit_log where table_name = 'groups' and row_id = :football),
  'staff can read a deleted Club''s audit row'
);

-- public.set_student_clubs(student, clubs) sets a student's Clubs to exactly those, all or nothing,
-- and leaves their Group alone.
select pg_temp.act_as_owner();
select pg_temp.create_student('Cem', 'Club') as cem \gset
select pg_temp.create_group('Study hall', array[:cem]::bigint[]) as cem_hall \gset
select pg_temp.create_club('Chess') as chess \gset
select pg_temp.create_club('Tennis') as tennis \gset
select pg_temp.create_club('Choir') as choir \gset

select pg_temp.act_as_staff();
select pg_temp.assert_eq(public.set_student_clubs(:cem, array[:chess, :tennis]::bigint[]), true, 'joining Clubs reports a change');
select pg_temp.assert_eq(public.set_student_clubs(:cem, array[:tennis, :choir, :choir]::bigint[]), true, 'swapping Clubs reports a change');
select pg_temp.assert_eq(public.set_student_clubs(:cem, array[:choir, :tennis]::bigint[]), false, 'the same Clubs change nothing');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select group_id from public.group_members where student_id = %s', :cem),
  format('select unnest(array[%s, %s, %s]::bigint[])', :cem_hall, :tennis, :choir),
  'set_student_clubs sets exactly the Clubs and keeps the Group'
);

select pg_temp.act_as_staff();
select pg_temp.assert_raises(
  format('select public.set_student_clubs(%s, array[%s, %s]::bigint[])', :cem, :chess, :cem_hall),
  'set_student_clubs refuses a Group', '22023'
);
select pg_temp.assert_eq(public.set_student_clubs(:cem, null), true, 'no Clubs clears them');
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select group_id from public.group_members where student_id = %s', :cem),
  format('select %s::bigint', :cem_hall),
  'clearing the Clubs keeps the Group'
);

select pg_temp.create_student_account(:cem) as cem_user \gset
select pg_temp.act_as(:'cem_user');
select pg_temp.assert_raises(
  format('select public.set_student_clubs(%s, array[%s]::bigint[])', :cem, :chess),
  'a student cannot set their Clubs', '42501'
);
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  format('select public.set_student_clubs(%s, array[%s]::bigint[])', :cem, :chess),
  'anon cannot set Clubs', '42501'
);
