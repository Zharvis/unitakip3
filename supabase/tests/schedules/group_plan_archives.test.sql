-- Per-Group and per-Club Archived plans schema, constraints, cascades, RLS, and bulk-audit
-- suppression on `group_schedule_entries` (ADR 0007).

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
-- Bulk audit suppression on group_schedule_entries: suppressed when flag is on, audited normally
-- otherwise.
-- ─────────────────────────────────────────────────────────────
delete from public.audit_log where table_name = 'group_schedule_entries';

select pg_temp.act_as_staff();
select pg_temp.remember('live_entry', pg_temp.add_group_entry(pg_temp.fx('study'), 2, '15:00', '16:00', pg_temp.fx('gym')));

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.audit_log where table_name = 'group_schedule_entries' and row_id = pg_temp.fx('live_entry')),
  1::bigint,
  'direct active plan entry insert is audited'
);

select set_config('schedules.suppress_group_plan_audit', 'on', true);
delete from public.group_schedule_entries where id = pg_temp.fx('live_entry');
select set_config('schedules.suppress_group_plan_audit', '', true);

select pg_temp.assert_eq(
  (select count(*) from public.audit_log where table_name = 'group_schedule_entries' and row_id = pg_temp.fx('live_entry')),
  1::bigint,
  'bulk suppression flag prevents per-entry audit rows'
);
