-- board_week: the resolution rule over one facility-local week (see docs/CONTEXT.md, "My week").
--
-- Fixture week: Monday 2026-11-16 to Sunday 2026-11-22, Europe/Berlin (no DST change).
--
--   ada    Uni Mon 08:00–12:00 "Lecture"; Exception at the doctor Mon 09:30–10:30;
--          Football Mon 11:00–13:00 (Uni beats it until 12:00)
--   ben    Football Mon 11:00–13:00 and Study hall Mon 11:30–14:00 (overlapping);
--          Uni Wed 10:00–12:00
--   cem    Uni Sun 01:00–02:30, which crosses the DST changes on 2026-03-29 and 2026-10-25
--   Study hall also has an entry Mon 08:00–13:00 in an inactive season, which must be ignored.

select pg_temp.remember('season', pg_temp.create_season('Winter'));
select pg_temp.remember('old_season', pg_temp.create_season('Summer'));
select pg_temp.set_settings(p_timezone => 'Europe/Berlin', p_active_season => pg_temp.fx('season'),
                            p_holiday_mode => false);
select pg_temp.remember('sports_hall', pg_temp.create_location('Sports hall'));
select pg_temp.remember('study_room', pg_temp.create_location('Study room'));
select pg_temp.remember('doctor', pg_temp.create_location('Doctor', 'external'));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Week'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Week'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Week'));

select pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '08:00', '12:00', 'Lecture');
select pg_temp.add_exception(pg_temp.fx('ada'), '2026-11-16 09:30 Europe/Berlin', '2026-11-16 10:30 Europe/Berlin',
                             pg_temp.fx('doctor'), 'Doctor');
select pg_temp.add_uni_entry(pg_temp.fx('ben'), 3, '10:00', '12:00');
select pg_temp.add_uni_entry(pg_temp.fx('cem'), 7, '01:00', '02:30');

select pg_temp.remember('football', pg_temp.create_group('Football', array[pg_temp.fx('ada'), pg_temp.fx('ben')]));
select pg_temp.remember('study_hall', pg_temp.create_group('Study hall', array[pg_temp.fx('ben')]));
select pg_temp.add_group_entry(pg_temp.fx('football'), pg_temp.fx('season'), 1, '11:00', '13:00',
                               pg_temp.fx('sports_hall'));
select pg_temp.add_group_entry(pg_temp.fx('study_hall'), pg_temp.fx('season'), 1, '11:30', '14:00',
                               pg_temp.fx('study_room'), 'Homework');
select pg_temp.add_group_entry(pg_temp.fx('study_hall'), pg_temp.fx('old_season'), 1, '08:00', '13:00',
                               pg_temp.fx('doctor'), 'Last season');

select pg_temp.act_as_staff();

-- A sample time in the middle of the week; the week is still Monday to Sunday.
create temp table week as
  select * from public.board_week('2026-11-19 15:00 Europe/Berlin')
  where student_id = any(pg_temp.fx_ids('ada', 'ben', 'cem'));

select pg_temp.assert_rows(
  $$ select student_id, starts_at, ends_at, location_id, title, source, group_id from pg_temp.week
     where starts_at < '2026-11-17 00:00 Europe/Berlin' and student_id <> pg_temp.fx('cem') $$,
  $$ values
     (pg_temp.fx('ada'), '2026-11-16 00:00 Europe/Berlin'::timestamptz, '2026-11-16 08:00 Europe/Berlin'::timestamptz,
      pg_temp.facility_id(), null::text, 'default'::text, null::bigint),
     (pg_temp.fx('ada'), '2026-11-16 08:00 Europe/Berlin', '2026-11-16 09:30 Europe/Berlin',
      pg_temp.uni_id(), 'Lecture', 'uni_plan', null),
     (pg_temp.fx('ada'), '2026-11-16 09:30 Europe/Berlin', '2026-11-16 10:30 Europe/Berlin',
      pg_temp.fx('doctor'), 'Doctor', 'exception', null),
     (pg_temp.fx('ada'), '2026-11-16 10:30 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin',
      pg_temp.uni_id(), 'Lecture', 'uni_plan', null),
     (pg_temp.fx('ada'), '2026-11-16 12:00 Europe/Berlin', '2026-11-16 13:00 Europe/Berlin',
      pg_temp.fx('sports_hall'), (select name from public.groups where id = pg_temp.fx('football')),
      'group', pg_temp.fx('football')),
     (pg_temp.fx('ada'), '2026-11-16 13:00 Europe/Berlin', '2026-11-17 00:00 Europe/Berlin',
      pg_temp.facility_id(), null, 'default', null),
     (pg_temp.fx('ben'), '2026-11-16 00:00 Europe/Berlin', '2026-11-16 11:00 Europe/Berlin',
      pg_temp.facility_id(), null, 'default', null),
     (pg_temp.fx('ben'), '2026-11-16 11:00 Europe/Berlin', '2026-11-16 13:00 Europe/Berlin',
      pg_temp.fx('sports_hall'), (select name from public.groups where id = pg_temp.fx('football')),
      'group', pg_temp.fx('football')),
     (pg_temp.fx('ben'), '2026-11-16 13:00 Europe/Berlin', '2026-11-16 14:00 Europe/Berlin',
      pg_temp.fx('study_room'), 'Homework', 'group', pg_temp.fx('study_hall')),
     (pg_temp.fx('ben'), '2026-11-16 14:00 Europe/Berlin', '2026-11-17 00:00 Europe/Berlin',
      pg_temp.facility_id(), null, 'default', null) $$,
  'board_week: Monday resolves Exception > Uni > earliest group > Facility, inactive season ignored'
);

-- Every block of the week containing p_at agrees with board_at() sampled at its start, its middle
-- and just before its end.
create function pg_temp.assert_week_agrees(p_at timestamptz, p_name text)
returns void
language sql
as $f$
  select pg_temp.assert_rows(
    format($$ select w.student_id, w.starts_at, b.location_id, b.title, b.source, b.group_id
              from public.board_week(%L) w
              cross join lateral (
                select * from public.board_at(w.starts_at) union all
                select * from public.board_at(w.starts_at + (w.ends_at - w.starts_at) / 2) union all
                select * from public.board_at(w.ends_at - interval '1 microsecond')) b
              where b.student_id = w.student_id
                and w.student_id = any(pg_temp.fx_ids('ada', 'ben', 'cem')) $$, p_at),
    format($$ select w.student_id, w.starts_at, w.location_id, w.title, w.source, w.group_id
              from public.board_week(%L) w cross join generate_series(1, 3)
              where w.student_id = any(pg_temp.fx_ids('ada', 'ben', 'cem')) $$, p_at),
    p_name)
$f$;

select pg_temp.assert_week_agrees('2026-11-19 15:00 Europe/Berlin',
                                  'board_week: every block agrees with board_at at its boundaries');
select pg_temp.assert_week_agrees('2026-03-25 12:00 Europe/Berlin',
                                  'board_week agrees with board_at in the week clocks go forward');
select pg_temp.assert_week_agrees('2026-10-21 12:00 Europe/Berlin',
                                  'board_week agrees with board_at in the week clocks go back');

-- Cem's Sundays across the DST changes (times in UTC; Berlin goes 02:00 CET → 03:00 CEST at 01:00
-- UTC on 29 March, and 03:00 CEST → 02:00 CET at 01:00 UTC on 25 October).
select pg_temp.assert_rows(
  $$ select starts_at, ends_at, source from public.board_week('2026-03-25 12:00 Europe/Berlin')
     where student_id = pg_temp.fx('cem') and starts_at >= '2026-03-29 00:00 Europe/Berlin' $$,
  $$ values
     ('2026-03-28 23:00 UTC'::timestamptz, '2026-03-29 00:00 UTC'::timestamptz, 'default'::text),
     ('2026-03-29 00:00 UTC', '2026-03-29 01:00 UTC', 'uni_plan'),
     ('2026-03-29 01:00 UTC', '2026-03-29 22:00 UTC', 'default') $$,
  'board_week: the Uni block ends when 02:00 jumps to 03:00'
);
select pg_temp.assert_rows(
  $$ select starts_at, ends_at, source from public.board_week('2026-10-21 12:00 Europe/Berlin')
     where student_id = pg_temp.fx('cem') and starts_at >= '2026-10-25 00:00 Europe/Berlin' $$,
  $$ values
     ('2026-10-24 22:00 UTC'::timestamptz, '2026-10-24 23:00 UTC'::timestamptz, 'default'::text),
     ('2026-10-24 23:00 UTC', '2026-10-25 00:30 UTC', 'uni_plan'),
     ('2026-10-25 00:30 UTC', '2026-10-25 01:00 UTC', 'default'),
     ('2026-10-25 01:00 UTC', '2026-10-25 01:30 UTC', 'uni_plan'),
     ('2026-10-25 01:30 UTC', '2026-10-25 23:00 UTC', 'default') $$,
  'board_week: the repeated hour 02:00–03:00 shows the Uni block twice'
);

-- The blocks cover the week from Monday 00:00 to the next Monday 00:00 without gaps or overlaps.
select pg_temp.assert_rows(
  $$ select student_id, min(starts_at), max(ends_at), sum(ends_at - starts_at),
            bool_and(ends_at = coalesce(next_start, ends_at))
     from (select *, lead(starts_at) over (partition by student_id order by starts_at) as next_start
           from pg_temp.week) w
     group by student_id $$,
  $$ values
     (pg_temp.fx('ada'), '2026-11-16 00:00 Europe/Berlin'::timestamptz, '2026-11-23 00:00 Europe/Berlin'::timestamptz,
      interval '168 hours', true),
     (pg_temp.fx('ben'), '2026-11-16 00:00 Europe/Berlin', '2026-11-23 00:00 Europe/Berlin',
      interval '168 hours', true),
     (pg_temp.fx('cem'), '2026-11-16 00:00 Europe/Berlin', '2026-11-23 00:00 Europe/Berlin',
      interval '168 hours', true) $$,
  'board_week: blocks cover Monday to Sunday without gaps'
);

-- No block spans midnight.
select pg_temp.assert(
  not exists (select 1 from pg_temp.week
              where (starts_at at time zone 'Europe/Berlin')::date
                    <> ((ends_at - interval '1 microsecond') at time zone 'Europe/Berlin')::date),
  'board_week: every block stays within one day'
);

-- Ben's Wednesday: Uni 10:00–12:00, Facility around it.
select pg_temp.assert_rows(
  $$ select starts_at, ends_at, source from pg_temp.week
     where student_id = pg_temp.fx('ben')
       and starts_at >= '2026-11-18 00:00 Europe/Berlin' and starts_at < '2026-11-19 00:00 Europe/Berlin' $$,
  $$ values
     ('2026-11-18 00:00 Europe/Berlin'::timestamptz, '2026-11-18 10:00 Europe/Berlin'::timestamptz, 'default'::text),
     ('2026-11-18 10:00 Europe/Berlin', '2026-11-18 12:00 Europe/Berlin', 'uni_plan'),
     ('2026-11-18 12:00 Europe/Berlin', '2026-11-19 00:00 Europe/Berlin', 'default') $$,
  'board_week: Wednesday Uni block'
);

-- ─────────────────────────────────────────────────────────────
-- As a Student account: only their own blocks.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
create temp table accounts as
  select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user,
         pg_temp.create_student_account(pg_temp.fx('ben')) as ben_user;
grant select on pg_temp.week, pg_temp.accounts to authenticated;

select pg_temp.act_as((select ada_user from pg_temp.accounts));
select pg_temp.assert_rows(
  $$ select * from public.board_week('2026-11-19 15:00 Europe/Berlin') $$,
  $$ select * from pg_temp.week where student_id = pg_temp.fx('ada') $$,
  'board_week as student A: exactly their own week, never B''s blocks'
);

select pg_temp.act_as((select ben_user from pg_temp.accounts));
select pg_temp.assert_rows(
  $$ select * from public.board_week('2026-11-19 15:00 Europe/Berlin') $$,
  $$ select * from pg_temp.week where student_id = pg_temp.fx('ben') $$,
  'board_week as student B: exactly their own week'
);

-- ─────────────────────────────────────────────────────────────
-- Holiday mode and outside paused remove Uni blocks; Exceptions still show.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.set_settings(p_holiday_mode => true);
select pg_temp.act_as_staff();

select pg_temp.assert_rows(
  $$ select starts_at, ends_at, source, title from public.board_week('2026-11-19 15:00 Europe/Berlin')
     where student_id = pg_temp.fx('ada') and starts_at < '2026-11-17 00:00 Europe/Berlin' $$,
  $$ values
     ('2026-11-16 00:00 Europe/Berlin'::timestamptz, '2026-11-16 09:30 Europe/Berlin'::timestamptz,
      'default'::text, null::text),
     ('2026-11-16 09:30 Europe/Berlin', '2026-11-16 10:30 Europe/Berlin', 'exception', 'Doctor'),
     ('2026-11-16 10:30 Europe/Berlin', '2026-11-16 11:00 Europe/Berlin', 'default', null),
     ('2026-11-16 11:00 Europe/Berlin', '2026-11-16 13:00 Europe/Berlin', 'group',
      (select name from public.groups where id = pg_temp.fx('football'))),
     ('2026-11-16 13:00 Europe/Berlin', '2026-11-17 00:00 Europe/Berlin', 'default', null) $$,
  'board_week in holiday mode: no Uni, the Exception stays, the group fills in'
);

select pg_temp.act_as_owner();
select pg_temp.set_settings(p_holiday_mode => false);
update public.students set outside_paused = true where id = pg_temp.fx('ben');
select pg_temp.act_as_staff();

select pg_temp.assert(
  not exists (select 1 from public.board_week('2026-11-19 15:00 Europe/Berlin')
              where student_id = pg_temp.fx('ben') and source = 'uni_plan'),
  'board_week while outside paused: no Uni blocks'
);
select pg_temp.assert(
  exists (select 1 from public.board_week('2026-11-19 15:00 Europe/Berlin')
          where student_id = pg_temp.fx('ada') and source = 'uni_plan'),
  'board_week: pausing one student leaves the others'' Uni plan'
);
