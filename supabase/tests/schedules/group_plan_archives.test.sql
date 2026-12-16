-- Per-Group and per-Club Archived plans schema, constraints, cascades, and RLS (ADR 0007).

select pg_temp.remember('hall', pg_temp.create_location('Archive hall'));
select pg_temp.remember('gym', pg_temp.create_location('Archive gym'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Archive'));
select pg_temp.remember('study', pg_temp.create_group('Study hall', array[pg_temp.fx('ada')]));
select pg_temp.remember('chess', pg_temp.create_club('Chess', array[pg_temp.fx('ada')]));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

-- ─────────────────────────────────────────────────────────────
-- Schema constraints on group_plan_archives and group_plan_archive_entries.
-- ─────────────────────────────────────────────────────────────
select pg_temp.remember('a_named', pg_temp.create_group_plan_archive(pg_temp.fx('study'), 'Winter'));
select pg_temp.remember('a_dup', pg_temp.create_group_plan_archive(pg_temp.fx('study'), 'Winter'));
select pg_temp.remember('a_unnamed', pg_temp.create_group_plan_archive(pg_temp.fx('chess'), null));
select pg_temp.remember('a_max', pg_temp.create_group_plan_archive(pg_temp.fx('chess'), repeat('x', 120)));

select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archives where group_id = pg_temp.fx('study') and name = 'Winter'),
  2::bigint,
  'duplicate archive names within the same Group are allowed'
);
select pg_temp.assert(
  (select archived_at is not null and name is null from public.group_plan_archives where id = pg_temp.fx('a_unnamed')),
  'unnamed archives are allowed and record archived_at'
);

select pg_temp.assert_raises(
  format('insert into public.group_plan_archives (group_id, name) values (%s, '''')', pg_temp.fx('study')),
  'empty archive name is rejected', '23514'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archives (group_id, name) values (%s, ''   '')', pg_temp.fx('study')),
  'blank archive name is rejected', '23514'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archives (group_id, name) values (%s, '' Winter '')', pg_temp.fx('study')),
  'untrimmed archive name is rejected', '23514'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archives (group_id, name) values (%s, %L)', pg_temp.fx('study'), repeat('x', 121)),
  'archive name longer than 120 characters is rejected', '23514'
);

-- Metadata immutability: group_id and archived_at cannot be changed on update.
select pg_temp.assert_raises(
  format('update public.group_plan_archives set group_id = %s where id = %s', pg_temp.fx('chess'), pg_temp.fx('a_named')),
  'archive group_id is immutable', '23514'
);
select pg_temp.assert_raises(
  format('update public.group_plan_archives set archived_at = now() - interval ''1 day'' where id = %s', pg_temp.fx('a_named')),
  'archive archived_at is immutable', '23514'
);

-- Archive entries: weekday 1..7, start_time < end_time.
select pg_temp.remember('ae1',
  pg_temp.add_group_plan_archive_entry(pg_temp.fx('a_named'), 1, '15:00', '16:30', pg_temp.fx('hall'), 'Homework'));
select pg_temp.add_group_plan_archive_entry(pg_temp.fx('a_unnamed'), 3, '17:00', '18:30', pg_temp.fx('gym'), 'Blitz');

select pg_temp.assert_raises(
  format('insert into public.group_plan_archive_entries (archive_id, weekday, start_time, end_time, location_id)
          values (%s, 0, ''10:00'', ''11:00'', %s)', pg_temp.fx('a_named'), pg_temp.fx('hall')),
  'archive entry rejects weekday < 1', '23514'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archive_entries (archive_id, weekday, start_time, end_time, location_id)
          values (%s, 8, ''10:00'', ''11:00'', %s)', pg_temp.fx('a_named'), pg_temp.fx('hall')),
  'archive entry rejects weekday > 7', '23514'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archive_entries (archive_id, weekday, start_time, end_time, location_id)
          values (%s, 1, ''16:00'', ''16:00'', %s)', pg_temp.fx('a_named'), pg_temp.fx('hall')),
  'archive entry rejects start_time >= end_time', '23514'
);

-- ─────────────────────────────────────────────────────────────
-- RLS: Staff and Admin read; Student account, pending, and anon have zero access.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archives where group_id in (pg_temp.fx('study'), pg_temp.fx('chess'))),
  4::bigint,
  'staff: read group_plan_archives'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archive_entries where archive_id in (pg_temp.fx('a_named'), pg_temp.fx('a_unnamed'))),
  2::bigint,
  'staff: read group_plan_archive_entries'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archive_entries (archive_id, weekday, start_time, end_time, location_id)
          values (%s, 2, ''10:00'', ''11:00'', %s)', pg_temp.fx('a_named'), pg_temp.fx('hall')),
  'staff: cannot insert directly into group_plan_archive_entries', '42501'
);

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select count(*) from public.group_plan_archives), 0::bigint, 'student: reads no archives');
select pg_temp.assert_eq((select count(*) from public.group_plan_archive_entries), 0::bigint, 'student: reads no archive entries');

select pg_temp.act_as_pending();
select pg_temp.assert_eq((select count(*) from public.group_plan_archives), 0::bigint, 'pending: reads no archives');
select pg_temp.assert_eq((select count(*) from public.group_plan_archive_entries), 0::bigint, 'pending: reads no archive entries');

select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.group_plan_archives', 'anon: cannot read archives', '42501');
select pg_temp.assert_raises('select * from public.group_plan_archive_entries', 'anon: cannot read archive entries', '42501');

-- ─────────────────────────────────────────────────────────────
-- Foreign key rules: ON DELETE RESTRICT on locations; ON DELETE CASCADE from groups and archives.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  format('delete from public.locations where id = %s', pg_temp.fx('hall')),
  'location referenced by an archived plan entry cannot be deleted', '23503'
);

delete from public.group_plan_archives where id = pg_temp.fx('a_named');
select pg_temp.assert(
  not exists (select 1 from public.group_plan_archive_entries where archive_id = pg_temp.fx('a_named')),
  'deleting an archive cascades to its entries'
);
delete from public.locations where id = pg_temp.fx('hall');
select pg_temp.assert(
  not exists (select 1 from public.locations where id = pg_temp.fx('hall')),
  'location is deletable once no archive entry references it'
);

delete from public.groups where id = pg_temp.fx('chess');
select pg_temp.assert(
  not exists (select 1 from public.group_plan_archives where group_id = pg_temp.fx('chess')),
  'deleting a Group/Club cascades to its archives'
);
select pg_temp.assert(
  not exists (select 1 from public.group_plan_archive_entries where archive_id = pg_temp.fx('a_unnamed')),
  'deleting a Group/Club cascades to its archive entries'
);

-- ─────────────────────────────────────────────────────────────
-- archive_group_plan() RPC: permissions, validation, atomicity, and advisory lock.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.remember('club_arch', pg_temp.create_club('ArchClub', array[pg_temp.fx('ada')]));
select pg_temp.remember('empty_group', pg_temp.create_group('EmptyGroup'));
select pg_temp.add_group_entry(pg_temp.fx('study'), 1, '15:00', '16:30', pg_temp.fx('gym'), 'Math');
select pg_temp.add_group_entry(pg_temp.fx('study'), 3, '17:00', '18:00', pg_temp.fx('gym'), null);
select pg_temp.add_group_entry(pg_temp.fx('club_arch'), 5, '16:00', '17:30', pg_temp.fx('gym'), 'Practice');

-- Non-staff callers are denied.
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises(
  format('select public.archive_group_plan(%s, ''Winter'')', pg_temp.fx('study')),
  'student: cannot archive a group plan', '42501'
);
select pg_temp.act_as_pending();
select pg_temp.assert_raises(
  format('select public.archive_group_plan(%s, ''Winter'')', pg_temp.fx('study')),
  'pending: cannot archive a group plan', '42501'
);
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  format('select public.archive_group_plan(%s, ''Winter'')', pg_temp.fx('study')),
  'anon: cannot archive a group plan', '42501'
);

-- Validation errors as Staff leave active plan untouched and create no archive.
select pg_temp.act_as_staff() as staff_user \gset
select pg_temp.assert_raises(
  format('select public.archive_group_plan(%s, ''Winter'')', pg_temp.fx('empty_group')),
  'archiving an empty active plan is rejected', '55000'
);
select pg_temp.assert_raises(
  'select public.archive_group_plan(999999999, ''Winter'')',
  'archiving an unknown Group ID is rejected', '23503'
);
select pg_temp.assert_raises(
  format('select public.archive_group_plan(%s, %L)', pg_temp.fx('study'), repeat('a', 121)),
  'archiving with a name > 120 chars is rejected', '22023'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_schedule_entries where group_id = pg_temp.fx('study')),
  2::bigint,
  'validation failures leave active entries untouched'
);

-- Rollback atomicity: a failure mid-RPC leaves neither archive rows nor deleted active entries.
select pg_temp.act_as_owner();
create function pg_temp.fail_archive_entry_insert() returns trigger language plpgsql as $$
begin
  raise exception 'simulated failure' using errcode = 'P0001';
end;
$$;
create trigger test_fail_archive_entry_insert
  before insert on public.group_plan_archive_entries
  for each row execute function pg_temp.fail_archive_entry_insert();

select pg_temp.act_as(:'staff_user');
select pg_temp.assert_raises(
  format('select public.archive_group_plan(%s, ''RollbackTest'')', pg_temp.fx('study')),
  'simulated mid-RPC failure raises error', 'P0001'
);
select pg_temp.act_as_owner();
drop trigger test_fail_archive_entry_insert on public.group_plan_archive_entries;
select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archives where group_id = pg_temp.fx('study') and name = 'RollbackTest'),
  0::bigint,
  'failed archive rolls back archive header row'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_schedule_entries where group_id = pg_temp.fx('study')),
  2::bigint,
  'failed archive rolls back active entries deletion'
);

-- Happy path: Staff archives a Group plan with untrimmed name.
select pg_temp.act_as(:'staff_user');
select pg_temp.remember('arch_study', public.archive_group_plan(pg_temp.fx('study'), '  Winter 2026  '));

-- Per-Group transaction advisory lock was acquired.
select pg_temp.assert(
  exists (
    select 1
    from pg_locks
    where pid = pg_backend_pid()
      and locktype = 'advisory'
      and classid = hashtext('group_plan_archive')
      and objid = hashtext(pg_temp.fx('study')::text)
  ),
  'archive_group_plan acquires per-Group transaction advisory lock'
);

select pg_temp.assert_eq(
  (select count(*) from public.group_schedule_entries where group_id = pg_temp.fx('study')),
  0::bigint,
  'archiving clears active group_schedule_entries'
);
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = pg_temp.fx('arch_study')),
  'Winter 2026'::text,
  'archiving trims p_name'
);
select pg_temp.assert_eq(
  (select created_by from public.group_plan_archives where id = pg_temp.fx('arch_study')),
  :'staff_user'::uuid,
  'archiving records calling Staff as created_by'
);
select pg_temp.assert_rows(
  format('select weekday, start_time, end_time, location_id, title from public.group_plan_archive_entries where archive_id = %s', pg_temp.fx('arch_study')),
  format('values (1::smallint, ''15:00''::time, ''16:30''::time, %s::bigint, ''Math''::text),
                 (3::smallint, ''17:00''::time, ''18:00''::time, %s::bigint, null::text)', pg_temp.fx('gym'), pg_temp.fx('gym')),
  'archiving snapshots all active entries verbatim'
);

-- Admin archives a Club plan with blank name -> normalized to null, group_kind = club.
select pg_temp.act_as_facility_admin() as admin_user \gset
select pg_temp.remember('arch_club', public.archive_group_plan(pg_temp.fx('club_arch'), '   '));
select pg_temp.assert(
  (select name is null from public.group_plan_archives where id = pg_temp.fx('arch_club')),
  'blank archive name normalizes to null'
);

-- ─────────────────────────────────────────────────────────────
-- activate_group_plan_archive() RPC: permissions, validation, empty vs non-empty auto-archive,
-- rollback atomicity, advisory lock, attribution, and immutability.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.remember('act_hall', pg_temp.create_location('Activate hall'));
select pg_temp.remember('act_gym', pg_temp.create_location('Activate gym'));
select pg_temp.remember('act_group', pg_temp.create_group('ActivateGroup'));
select pg_temp.remember('act_club', pg_temp.create_club('ActivateClub', array[pg_temp.fx('ada')]));

-- Create two Archived plans for act_group and one for act_club; leave both active plans empty.
select pg_temp.act_as(:'staff_user');
select pg_temp.add_group_entry(pg_temp.fx('act_group'), 1, '09:00', '10:30', pg_temp.fx('act_hall'), 'Morning');
select pg_temp.add_group_entry(pg_temp.fx('act_group'), 4, '16:00', '17:30', pg_temp.fx('act_gym'), null);
select pg_temp.remember('act_arch_a', public.archive_group_plan(pg_temp.fx('act_group'), 'Plan A'));

select pg_temp.add_group_entry(pg_temp.fx('act_group'), 2, '14:00', '15:30', pg_temp.fx('act_gym'), 'Afternoon');
select pg_temp.remember('act_arch_b', public.archive_group_plan(pg_temp.fx('act_group'), 'Plan B'));

select pg_temp.add_group_entry(pg_temp.fx('act_club'), 5, '18:00', '19:30', pg_temp.fx('act_hall'), 'Club session');
select pg_temp.remember('act_arch_club', public.archive_group_plan(pg_temp.fx('act_club'), null));

-- Non-staff callers are denied.
select pg_temp.act_as(:'ada_user');
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s)', pg_temp.fx('act_arch_a')),
  'student: cannot activate an archived plan', '42501'
);
select pg_temp.act_as_pending();
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s)', pg_temp.fx('act_arch_a')),
  'pending: cannot activate an archived plan', '42501'
);
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s)', pg_temp.fx('act_arch_a')),
  'anon: cannot activate an archived plan', '42501'
);

-- Validation errors as Staff: unknown ID, null ID, outgoing name > 120 chars.
select pg_temp.act_as(:'staff_user');
select pg_temp.assert_raises(
  'select public.activate_group_plan_archive(999999999)',
  'activating an unknown archive ID is rejected', '23503'
);
select pg_temp.assert_raises(
  'select public.activate_group_plan_archive(null)',
  'activating a null archive ID is rejected', '23503'
);
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s, %L)', pg_temp.fx('act_arch_a'), repeat('z', 121)),
  'activating with outgoing name > 120 chars is rejected', '22023'
);

-- 1. Activate onto an EMPTY active plan (as a different Staff user to verify attribution).
select pg_temp.act_as_staff() as activator_user \gset
select public.activate_group_plan_archive(pg_temp.fx('act_arch_a')) as res_empty \gset

select pg_temp.assert_eq(
  (:'res_empty'::jsonb ->> 'activated_entries')::int,
  2,
  'empty-active activation returns activated_entries = 2'
);
select pg_temp.assert(
  (:'res_empty'::jsonb -> 'outgoing_archive_id') = 'null'::jsonb,
  'empty-active activation returns outgoing_archive_id = null'
);

-- Advisory lock acquired on the same namespace/key as archive_group_plan.
select pg_temp.assert(
  exists (
    select 1
    from pg_locks
    where pid = pg_backend_pid()
      and locktype = 'advisory'
      and classid = hashtext('group_plan_archive')
      and objid = hashtext(pg_temp.fx('act_group')::text)
  ),
  'activate_group_plan_archive acquires per-Group transaction advisory lock'
);

-- Active entries copied verbatim and attributed to the activating Staff user.
select pg_temp.assert_rows(
  format('select weekday, start_time, end_time, location_id, title, created_by from public.group_schedule_entries where group_id = %s', pg_temp.fx('act_group')),
  format('values (1::smallint, ''09:00''::time, ''10:30''::time, %s::bigint, ''Morning''::text, %L::uuid),
                 (4::smallint, ''16:00''::time, ''17:30''::time, %s::bigint, null::text, %L::uuid)',
         pg_temp.fx('act_hall'), :'activator_user', pg_temp.fx('act_gym'), :'activator_user'),
  'empty-active activation copies archive entries verbatim attributed to activating staff'
);

-- Source Archived plan remains untouched and no outgoing archive was created.
select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archives where group_id = pg_temp.fx('act_group')),
  2::bigint,
  'empty-active activation creates no outgoing archive and keeps source archives intact'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archive_entries where archive_id = pg_temp.fx('act_arch_a')),
  2::bigint,
  'source archived plan entries remain intact'
);

-- 2. Rollback atomicity when active plan is NON-EMPTY and a failure occurs mid-activation.
select pg_temp.act_as_owner();
create function pg_temp.fail_group_entry_insert() returns trigger language plpgsql as $$
begin
  raise exception 'simulated activation insert failure' using errcode = 'P0001';
end;
$$;
create trigger test_fail_group_entry_insert
  before insert on public.group_schedule_entries
  for each row execute function pg_temp.fail_group_entry_insert();

select pg_temp.act_as(:'activator_user');
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s, ''ShouldRollback'', true)', pg_temp.fx('act_arch_b')),
  'mid-activation failure raises error', 'P0001'
);
select pg_temp.act_as_owner();
drop trigger test_fail_group_entry_insert on public.group_schedule_entries;

select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archives where group_id = pg_temp.fx('act_group') and name = 'ShouldRollback'),
  0::bigint,
  'failed activation rolls back outgoing auto-archive'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_schedule_entries where group_id = pg_temp.fx('act_group')),
  2::bigint,
  'failed activation restores original active entries'
);

-- 3. Activate onto a NON-EMPTY active plan with untrimmed outgoing name -> auto-archives outgoing plan.
select pg_temp.act_as(:'staff_user');
select public.activate_group_plan_archive(pg_temp.fx('act_arch_b'), '  Outgoing Spring  ', true) as res_swap \gset
select pg_temp.remember('outgoing_id', (:'res_swap'::jsonb ->> 'outgoing_archive_id')::bigint);

select pg_temp.assert_eq(
  (:'res_swap'::jsonb ->> 'activated_entries')::int,
  1,
  'non-empty activation returns activated_entries = 1'
);
select pg_temp.assert(
  pg_temp.fx('outgoing_id') is not null,
  'non-empty activation returns new outgoing_archive_id'
);
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = pg_temp.fx('outgoing_id')),
  'Outgoing Spring'::text,
  'non-empty activation trims p_outgoing_name on auto-archived plan'
);
select pg_temp.assert_rows(
  format('select weekday, start_time, end_time, location_id, title from public.group_plan_archive_entries where archive_id = %s', pg_temp.fx('outgoing_id')),
  format('values (1::smallint, ''09:00''::time, ''10:30''::time, %s::bigint, ''Morning''::text),
                 (4::smallint, ''16:00''::time, ''17:30''::time, %s::bigint, null::text)',
         pg_temp.fx('act_hall'), pg_temp.fx('act_gym')),
  'auto-archived outgoing plan snapshots the previous active entries verbatim'
);
select pg_temp.assert_rows(
  format('select weekday, start_time, end_time, location_id, title, created_by from public.group_schedule_entries where group_id = %s', pg_temp.fx('act_group')),
  format('values (2::smallint, ''14:00''::time, ''15:30''::time, %s::bigint, ''Afternoon''::text, %L::uuid)',
         pg_temp.fx('act_gym'), :'staff_user'),
  'active entries are replaced with target archive entries attributed to acting staff'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archive_entries where archive_id = pg_temp.fx('act_arch_b')),
  1::bigint,
  'target archive Plan B remains untouched after activation'
);

-- 4. Club activation with blank outgoing name -> normalizes to null, group_kind = club.
select pg_temp.act_as(:'admin_user');
select pg_temp.add_group_entry(pg_temp.fx('act_club'), 3, '17:00', '18:00', pg_temp.fx('act_gym'), 'Current club');
select public.activate_group_plan_archive(pg_temp.fx('act_arch_club'), '   ', true) as res_club \gset
select pg_temp.remember('club_outgoing_id', (:'res_club'::jsonb ->> 'outgoing_archive_id')::bigint);

select pg_temp.assert(
  (select name is null from public.group_plan_archives where id = pg_temp.fx('club_outgoing_id')),
  'blank outgoing name normalizes to null on auto-archived Club plan'
);

-- ─────────────────────────────────────────────────────────────
-- Rename & Delete RLS and immutability (Ticket #171).
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();

-- Entries remain strictly immutable for Staff (no insert, update, or delete).
select pg_temp.act_as(:'staff_user');
select pg_temp.assert_raises(
  format('update public.group_plan_archive_entries set title = ''Hacked'' where archive_id = %s', pg_temp.fx('arch_study')),
  'staff: cannot update group_plan_archive_entries directly', '42501'
);
select pg_temp.assert_raises(
  format('delete from public.group_plan_archive_entries where archive_id = %s', pg_temp.fx('arch_study')),
  'staff: cannot delete group_plan_archive_entries directly', '42501'
);

-- Non-staff users cannot update or delete group_plan_archives.
select pg_temp.act_as(:'ada_user');
update public.group_plan_archives set name = 'StudentHack' where id = pg_temp.fx('arch_study');
delete from public.group_plan_archives where id = pg_temp.fx('arch_study');

select pg_temp.act_as_pending();
update public.group_plan_archives set name = 'PendingHack' where id = pg_temp.fx('arch_study');
delete from public.group_plan_archives where id = pg_temp.fx('arch_study');

select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  format('update public.group_plan_archives set name = ''AnonHack'' where id = %s', pg_temp.fx('arch_study')),
  'anon: cannot update group_plan_archives', '42501'
);
select pg_temp.assert_raises(
  format('delete from public.group_plan_archives where id = %s', pg_temp.fx('arch_study')),
  'anon: cannot delete group_plan_archives', '42501'
);

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = pg_temp.fx('arch_study')),
  'Winter 2026'::text,
  'student/pending/anon update and delete attempts leave archive untouched'
);

-- Staff cannot mutate immutable columns (group_id, archived_at, created_by).
select pg_temp.act_as(:'staff_user');
select pg_temp.assert_raises(
  format('update public.group_plan_archives set group_id = %s where id = %s', pg_temp.fx('club_arch'), pg_temp.fx('arch_study')),
  'staff: cannot change archive group_id', '23514'
);
select pg_temp.assert_raises(
  format('update public.group_plan_archives set archived_at = now() - interval ''2 days'' where id = %s', pg_temp.fx('arch_study')),
  'staff: cannot change archive archived_at', '23514'
);
update public.group_plan_archives
set created_by = :'admin_user'::uuid
where id = pg_temp.fx('arch_study');
select pg_temp.assert_eq(
  (select created_by from public.group_plan_archives where id = pg_temp.fx('arch_study')),
  :'staff_user'::uuid,
  'staff: created_by stays locked to original author'
);

-- Staff renames a Group archive ('Winter 2026' -> 'Spring 2026') and clears it (-> null).
select pg_temp.act_as(:'staff_user');
update public.group_plan_archives set name = 'Spring 2026' where id = pg_temp.fx('arch_study');
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = pg_temp.fx('arch_study')),
  'Spring 2026'::text,
  'staff: renames group archive'
);
update public.group_plan_archives set name = null where id = pg_temp.fx('arch_study');
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = pg_temp.fx('arch_study')),
  null::text,
  'staff: clears group archive name'
);

-- Admin names an unnamed Club archive (null -> 'Summer Club').
select pg_temp.act_as(:'admin_user');
update public.group_plan_archives set name = 'Summer Club' where id = pg_temp.fx('arch_club');
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = pg_temp.fx('arch_club')),
  'Summer Club'::text,
  'admin: names unnamed club archive'
);

-- Direct delete by Staff removes archive and its entries.
select pg_temp.act_as(:'staff_user');
delete from public.group_plan_archives where id = pg_temp.fx('arch_study');

select pg_temp.act_as_owner();
select pg_temp.assert(
  not exists (select 1 from public.group_plan_archives where id = pg_temp.fx('arch_study')),
  'staff: deleted archive is removed'
);
select pg_temp.assert(
  not exists (select 1 from public.group_plan_archive_entries where archive_id = pg_temp.fx('arch_study')),
  'staff: deleted archive entries are cascade-removed'
);

-- Parent Club cascade delete removes remaining archive cleanly.
delete from public.groups where id = pg_temp.fx('club_arch');
select pg_temp.assert(
  not exists (select 1 from public.group_plan_archives where group_id = pg_temp.fx('club_arch')),
  'parent Club delete cascades to its archives'
);

-- ─────────────────────────────────────────────────────────────
-- Name rules shared with the app (modules/schedules/archive-name.ts): trimmed of spaces, tabs and
-- line breaks, at most 120 characters counted as code points (char_length).
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.remember('rule_group', pg_temp.create_group('RuleGroup'));

select pg_temp.assert_raises(
  format('insert into public.group_plan_archives (group_id, name) values (%s, %L)', pg_temp.fx('rule_group'), E'\tWinter'),
  'archive name with a leading tab is rejected', '23514'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archives (group_id, name) values (%s, %L)', pg_temp.fx('rule_group'), E'Winter\n'),
  'archive name with a trailing line break is rejected', '23514'
);
select pg_temp.assert(
  pg_temp.create_group_plan_archive(pg_temp.fx('rule_group'), repeat('🌲', 120)) is not null,
  'archive name of 120 multi-unit characters is allowed'
);
select pg_temp.assert_raises(
  format('insert into public.group_plan_archives (group_id, name) values (%s, %L)', pg_temp.fx('rule_group'), repeat('🌲', 121)),
  'archive name of 121 multi-unit characters is rejected', '23514'
);

select pg_temp.act_as(:'staff_user');
select pg_temp.add_group_entry(pg_temp.fx('rule_group'), 1, '09:00', '10:00', pg_temp.fx('act_hall'), 'Rule');
select pg_temp.assert_raises(
  format('select public.archive_group_plan(%s, %L)', pg_temp.fx('rule_group'), repeat('🌲', 121)),
  'archive_group_plan rejects a name of 121 code points', '22023'
);
select pg_temp.remember('rule_arch', public.archive_group_plan(pg_temp.fx('rule_group'), E'\t Winter \r\n'));
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = pg_temp.fx('rule_arch')),
  'Winter',
  'archive_group_plan trims tabs and line breaks from the name'
);
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s, %L, true)', pg_temp.fx('rule_arch'), repeat('🌲', 121)),
  'activate_group_plan_archive rejects an outgoing name of 121 code points', '22023'
);

-- ─────────────────────────────────────────────────────────────
-- Activating onto a non-empty active plan needs confirmation (`p_replace_active`): without it
-- the RPC refuses, so a stale page that thought the active plan was empty always gets the
-- outgoing-name prompt.
-- ─────────────────────────────────────────────────────────────
select pg_temp.add_group_entry(pg_temp.fx('rule_group'), 2, '11:00', '12:00', pg_temp.fx('act_hall'), 'Current');
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s)', pg_temp.fx('rule_arch')),
  'activating onto a non-empty active plan without confirmation is rejected', '55000'
);
select pg_temp.assert_raises(
  format('select public.activate_group_plan_archive(%s, ''Named'', false)', pg_temp.fx('rule_arch')),
  'an outgoing name alone does not confirm replacing the active plan', '55000'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_schedule_entries where group_id = pg_temp.fx('rule_group') and title = 'Current'),
  1::bigint,
  'a refused activation leaves the active plan untouched'
);
select pg_temp.assert_eq(
  (select count(*) from public.group_plan_archives where group_id = pg_temp.fx('rule_group')),
  2::bigint,
  'a refused activation archives nothing'
);
select public.activate_group_plan_archive(pg_temp.fx('rule_arch'), E'\nOutgoing\t', true) as res_rule \gset
select pg_temp.assert_eq(
  (select name from public.group_plan_archives where id = (:'res_rule'::jsonb ->> 'outgoing_archive_id')::bigint),
  'Outgoing',
  'confirmed activation archives the outgoing plan with a tab/line-break-trimmed name'
);
select pg_temp.assert_eq(
  (select string_agg(title, ',' order by weekday) from public.group_schedule_entries where group_id = pg_temp.fx('rule_group')),
  'Rule',
  'confirmed activation replaces the active plan'
);
