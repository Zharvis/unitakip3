-- Holiday periods: Holiday mode is in effect while the manual switch is on, or at any instant
-- inside a Holiday period (see docs/CONTEXT.md, "Holiday period" and "Resolution rule", rule 2).
-- A period runs from facility midnight at the start of its first day to facility midnight after
-- its last day.
--
--   ada   Uni Mon and Tue 08:00–10:00 "Analysis", Travel time 30
--   bo    Uni Mon 08:00–10:00, Exception at the doctor Mon 2026-12-21 08:30–09:00
--
-- Periods:
--   xmas   Mon 2026-12-21 – Sun 2027-01-03 "Christmas break"
--   spring Mon 2027-03-22 – Mon 2027-03-29 (unnamed): Europe/Berlin goes to summer time on
--          Sun 2027-03-28, so the period's last day is the first one after the change.
--   one    Tue 2026-12-08 only (unnamed)

select pg_temp.set_settings(p_holiday_mode => false);

select pg_temp.remember('doctor', pg_temp.create_location('Doctor'));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Holiday'));
select pg_temp.remember('bo', pg_temp.create_student('Bo', 'Holiday'));
update public.students set travel_minutes = 30 where id = pg_temp.fx('ada');
select pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '08:00', '10:00', 'Analysis'),
       pg_temp.add_uni_entry(pg_temp.fx('ada'), 2, '08:00', '10:00', 'Analysis'),
       pg_temp.add_uni_entry(pg_temp.fx('bo'), 1, '08:00', '10:00', 'Analysis');
select pg_temp.add_exception(pg_temp.fx('bo'), '2026-12-21 08:30 Europe/Berlin', '2026-12-21 09:00 Europe/Berlin',
                             pg_temp.fx('doctor'), 'Doctor');

insert into public.holiday_periods (facility_id, first_day, last_day, name)
values (pg_temp.default_facility_id(), '2026-12-21', '2027-01-03', 'Christmas break');
select pg_temp.remember('xmas', (select id from public.holiday_periods where name = 'Christmas break'));
insert into public.holiday_periods (facility_id, first_day, last_day)
values (pg_temp.default_facility_id(), '2027-03-22', '2027-03-29');
insert into public.holiday_periods (facility_id, first_day, last_day)
values (pg_temp.default_facility_id(), '2026-12-08', '2026-12-08');

-- Where ada is at an instant: her source there.
create function pg_temp.ada_at(p_at timestamptz) returns text language sql stable
as $$ select source from public.board_at(p_at) where student_id = pg_temp.fx('ada') $$;

select pg_temp.act_as_staff();

select pg_temp.assert_eq(pg_temp.ada_at('2026-12-14 09:00 Europe/Berlin'), 'uni_plan',
  'board_at: the Uni plan applies on a Monday outside every period');
select pg_temp.assert_eq(pg_temp.ada_at('2026-12-21 09:00 Europe/Berlin'), 'default',
  'board_at: the Uni plan is paused on a Monday inside a period');
select pg_temp.assert_eq(pg_temp.ada_at('2026-12-21 07:45 Europe/Berlin'), 'default',
  'board_at: travel is paused with the Uni plan inside a period');
select pg_temp.assert_eq(pg_temp.ada_at('2026-12-14 07:45 Europe/Berlin'), 'travel_to_uni',
  'board_at: travel applies outside every period');

-- Edges at facility midnight. xmas starts Mon 2026-12-21 00:00 and ends after Sun 2027-01-03.
select pg_temp.assert_eq(pg_temp.ada_at('2026-12-15 08:30 Europe/Berlin'), 'uni_plan',
  'board_at: the Tuesday before a period is not inside it');
select pg_temp.assert_eq(
  (select first_day from public.holiday_at('2026-12-20 23:59:59 Europe/Berlin')), null::date,
  'holiday_at: one second before facility midnight on the first day is outside the period');
select pg_temp.assert_eq(
  (select period_id from public.holiday_at('2026-12-21 00:00 Europe/Berlin')), pg_temp.fx('xmas'),
  'holiday_at: facility midnight at the start of the first day is inside the period');
select pg_temp.assert_eq(
  (select period_id from public.holiday_at('2027-01-03 23:59:59 Europe/Berlin')), pg_temp.fx('xmas'),
  'holiday_at: the last second of the last day is inside the period');
select pg_temp.assert_eq(
  (select period_id from public.holiday_at('2027-01-04 00:00 Europe/Berlin')), null::bigint,
  'holiday_at: facility midnight after the last day is outside the period');
select pg_temp.assert_eq(pg_temp.ada_at('2027-01-04 09:00 Europe/Berlin'), 'uni_plan',
  'board_at: the Uni plan applies again on the Monday after a period');

-- In UTC the edges move with the offset: xmas starts at 23:00 UTC (winter time), the spring
-- period ends at 22:00 UTC on 2027-03-29 (summer time, after the change on 2027-03-28).
select pg_temp.assert_eq(
  (select first_day from public.holiday_at('2026-12-20 22:59:59+00')), null::date,
  'holiday_at: winter time, the first day starts at 23:00 UTC (not yet at 22:59:59)');
select pg_temp.assert_eq(
  (select first_day from public.holiday_at('2026-12-20 23:00:00+00')), '2026-12-21'::date,
  'holiday_at: winter time, the first day starts at 23:00 UTC');
select pg_temp.assert_eq(
  (select last_day from public.holiday_at('2027-03-29 21:59:59+00')), '2027-03-29'::date,
  'holiday_at: summer time, the last day ends at 22:00 UTC (still inside at 21:59:59)');
select pg_temp.assert_eq(
  (select last_day from public.holiday_at('2027-03-29 22:00:00+00')), null::date,
  'holiday_at: summer time, the last day ends at 22:00 UTC, an hour earlier than before the change');
select pg_temp.assert_eq(pg_temp.ada_at('2027-03-29 08:30 Europe/Berlin'), 'default',
  'board_at: the Uni plan is paused on a last day just after the change to summer time');

-- A one-day period: only that day.
select pg_temp.assert_eq(pg_temp.ada_at('2026-12-08 09:00 Europe/Berlin'), 'default',
  'board_at: a one-day period pauses its own day');
select pg_temp.assert_eq(pg_temp.ada_at('2026-12-01 09:00 Europe/Berlin'), 'uni_plan',
  'board_at: a one-day period leaves the same weekday a week earlier alone');

-- An Exception still applies inside a period; around it the student is in the Facility, not at Uni.
select pg_temp.assert_rows(
  $$ select source, location_id from public.board_at('2026-12-21 08:45 Europe/Berlin') where student_id = pg_temp.fx('bo')
     union all
     select source, location_id from public.board_at('2026-12-21 09:15 Europe/Berlin') where student_id = pg_temp.fx('bo') $$,
  $$ values ('exception'::text, pg_temp.fx('doctor')), ('default', pg_temp.facility_id()) $$,
  'board_at: an Exception inside a period applies; the paused Uni plan does not fill the rest'
);

-- holiday_at says why: no period and the switch off, a period, the switch.
select pg_temp.assert_rows(
  $$ select * from public.holiday_at('2026-12-14 09:00 Europe/Berlin') $$,
  $$ values (false, null::bigint, null::text, null::date, null::date) $$,
  'holiday_at: outside every period with the switch off, nothing is in effect'
);
select pg_temp.assert_rows(
  $$ select * from public.holiday_at('2026-12-24 12:00 Europe/Berlin') $$,
  $$ values (false, pg_temp.fx('xmas'), 'Christmas break'::text, '2026-12-21'::date, '2027-01-03'::date) $$,
  'holiday_at: inside a period, names the period'
);

-- The manual switch still pauses on its own, with no period.
select pg_temp.act_as_owner();
select pg_temp.set_settings(p_holiday_mode => true);
select pg_temp.act_as_staff();
select pg_temp.assert_eq(pg_temp.ada_at('2026-12-14 09:00 Europe/Berlin'), 'default',
  'board_at: the manual switch pauses the Uni plan outside every period');
select pg_temp.assert_rows(
  $$ select * from public.holiday_at('2026-12-14 09:00 Europe/Berlin') $$,
  $$ values (true, null::bigint, null::text, null::date, null::date) $$,
  'holiday_at: the manual switch, outside every period'
);
select pg_temp.act_as_owner();
select pg_temp.set_settings(p_holiday_mode => false);

-- Coming up next changes at a period's edges and agrees with the board.
select pg_temp.act_as_staff();
select pg_temp.assert_eq(
  (select count(*) from public.board_next('2026-12-20 12:00 Europe/Berlin') where student_id = pg_temp.fx('ada')),
  0::bigint,
  'board_next: the Monday a period starts brings no Uni day, so nothing comes up next'
);
select pg_temp.assert_rows(
  $$ select change_at, source, starts_at from public.board_next('2027-01-03 12:00 Europe/Berlin')
     where student_id = pg_temp.fx('ada') $$,
  $$ values ('2027-01-04 07:30 Europe/Berlin'::timestamptz, 'travel_to_uni'::text,
             '2027-01-04 07:30 Europe/Berlin'::timestamptz) $$,
  'board_next: on the last day of a period, the next Uni day after it comes up next'
);
select pg_temp.assert_rows(
  $$ select change_at, source from public.board_next('2026-12-07 12:00 Europe/Berlin')
     where student_id = pg_temp.fx('ada') $$,
  $$ select null::timestamptz, null::text where false $$,
  'board_next: Monday after the Uni day, Tuesday is a one-day period, so nothing comes up next'
);

-- The week calendar: Monday 2026-12-07 has its Uni day, Tuesday 2026-12-08 (a one-day period)
-- is Facility all day, and the calendar agrees with the board there.
select pg_temp.assert_rows(
  $$ select starts_at, ends_at, source from public.board_week('2026-12-09 12:00 Europe/Berlin')
     where student_id = pg_temp.fx('ada') and starts_at < '2026-12-09 00:00 Europe/Berlin' $$,
  $$ with b(starts, ends, source) as (values
       ('2026-12-07 00:00', '2026-12-07 07:30', 'default'),
       ('2026-12-07 07:30', '2026-12-07 08:00', 'travel_to_uni'),
       ('2026-12-07 08:00', '2026-12-07 10:00', 'uni_plan'),
       ('2026-12-07 10:00', '2026-12-07 10:30', 'travel_from_uni'),
       ('2026-12-07 10:30', '2026-12-08 00:00', 'default'),
       ('2026-12-08 00:00', '2026-12-09 00:00', 'default'))
     select (starts || ' Europe/Berlin')::timestamptz, (ends || ' Europe/Berlin')::timestamptz, source from b $$,
  'board_week: a Uni day outside a period, Facility all day on the day of a period'
);
-- The week the spring period ends, across the change to summer time: Monday 2027-03-29 is the
-- period's last day (no Uni day), Tuesday 2027-03-30 is not.
select pg_temp.assert_rows(
  $$ select starts_at, ends_at, source from public.board_week('2027-03-30 12:00 Europe/Berlin')
     where student_id = pg_temp.fx('ada') and starts_at < '2027-03-31 00:00 Europe/Berlin' $$,
  $$ with b(starts, ends, source) as (values
       ('2027-03-29 00:00', '2027-03-30 00:00', 'default'),
       ('2027-03-30 00:00', '2027-03-30 07:30', 'default'),
       ('2027-03-30 07:30', '2027-03-30 08:00', 'travel_to_uni'),
       ('2027-03-30 08:00', '2027-03-30 10:00', 'uni_plan'),
       ('2027-03-30 10:00', '2027-03-30 10:30', 'travel_from_uni'),
       ('2027-03-30 10:30', '2027-03-31 00:00', 'default'))
     select (starts || ' Europe/Berlin')::timestamptz, (ends || ' Europe/Berlin')::timestamptz, source from b $$,
  'board_week: the last day of a period after the change to summer time, then the Uni day again'
);

-- Overlapping periods are allowed; the one that started first is named.
select pg_temp.act_as_owner();
insert into public.holiday_periods (facility_id, first_day, last_day, name)
values (pg_temp.default_facility_id(), '2026-12-28', '2027-01-06', 'Overlap');
select pg_temp.act_as_staff();
select pg_temp.assert_eq((select period_id from public.holiday_at('2027-01-02 12:00 Europe/Berlin')), pg_temp.fx('xmas'),
  'holiday_at: of overlapping periods, the one that started first is named');
select pg_temp.assert_eq(pg_temp.ada_at('2027-01-05 09:00 Europe/Berlin'), 'default',
  'board_at: an overlapping period that runs on keeps the Uni plan paused');
