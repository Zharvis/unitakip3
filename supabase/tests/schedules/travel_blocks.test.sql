-- Travel blocks: a student with a Travel time is "To Uni" for that long before their Uni day and
-- "From Uni" for that long after it (see docs/CONTEXT.md, "Travel time" and "Resolution rule",
-- rule 2). Both blocks are at the Uni location and rank with the Uni plan.
--
-- The board is evaluated on Monday 2026-11-16, facility time (Europe/Berlin).
--
-- Everyone but fay has the Uni entries 08:15–09:45 "Analysis" and 12:15–13:45 "Physics".
--
--   ada    Travel time 30                                                      → To Uni 07:45–08:15, From Uni 13:45–14:15
--   bo     no Travel time                                                      → no travel blocks
--   cy     Travel time 30, Study hall (Group) 07:00–08:00, Chess (Club) 14:00–15:00 → travel beats both
--   dee    Travel time 30, Exception at the doctor 07:30–08:00                 → Exception, then To Uni
--   eli    Travel time 30, outside paused                                      → no travel blocks
--   fay    Travel time 60, Uni entries 00:30–01:30 and 23:00–23:30              → travel cut off at midnight
--   gil    Travel time 30, Exception at the dentist 13:55–14:05                → From Uni, Exception, From Uni
--
-- Holiday mode is switched on at the end, which pauses every travel block.

select pg_temp.remember('season', pg_temp.create_season('Winter'));
select pg_temp.set_settings(p_active_season => pg_temp.fx('season'), p_holiday_mode => false);

select pg_temp.remember('study_room', pg_temp.create_location('Study room'));
select pg_temp.remember('chess_room', pg_temp.create_location('Chess room'));
select pg_temp.remember('doctor', pg_temp.create_location('Doctor'));
select pg_temp.remember('dentist', pg_temp.create_location('Dentist'));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Travel'));
select pg_temp.remember('bo', pg_temp.create_student('Bo', 'Travel'));
select pg_temp.remember('cy', pg_temp.create_student('Cy', 'Travel'));
select pg_temp.remember('dee', pg_temp.create_student('Dee', 'Travel'));
select pg_temp.remember('eli', pg_temp.create_student('Eli', 'Travel', p_outside_paused => true));
select pg_temp.remember('fay', pg_temp.create_student('Fay', 'Travel'));
select pg_temp.remember('gil', pg_temp.create_student('Gil', 'Travel'));

update public.students set travel_minutes = 30 where id = any(pg_temp.fx_ids('ada', 'cy', 'dee', 'eli', 'gil'));
update public.students set travel_minutes = 60 where id = pg_temp.fx('fay');

select pg_temp.add_uni_entry(s, 1, '08:15', '09:45', 'Analysis'),
       pg_temp.add_uni_entry(s, 1, '12:15', '13:45', 'Physics')
from unnest(pg_temp.fx_ids('ada', 'bo', 'cy', 'dee', 'eli', 'gil')) s;
select pg_temp.add_uni_entry(pg_temp.fx('fay'), 1, '00:30', '01:30', 'Early'),
       pg_temp.add_uni_entry(pg_temp.fx('fay'), 1, '23:00', '23:30', 'Late');

select pg_temp.remember('study_hall', pg_temp.create_group('Study hall', pg_temp.fx_ids('cy')));
select pg_temp.add_group_entry(pg_temp.fx('study_hall'), pg_temp.fx('season'), 1, '07:00', '08:00',
                               pg_temp.fx('study_room'), 'Homework');
select pg_temp.remember('chess', pg_temp.create_club('Chess', pg_temp.fx_ids('cy')));
select pg_temp.add_group_entry(pg_temp.fx('chess'), pg_temp.fx('season'), 1, '14:00', '15:00',
                               pg_temp.fx('chess_room'), 'Openings');
select pg_temp.add_exception(pg_temp.fx('dee'), '2026-11-16 07:30 Europe/Berlin', '2026-11-16 08:00 Europe/Berlin',
                             pg_temp.fx('doctor'), 'Doctor');
select pg_temp.add_exception(pg_temp.fx('gil'), '2026-11-16 13:55 Europe/Berlin', '2026-11-16 14:05 Europe/Berlin',
                             pg_temp.fx('dentist'), 'Dentist');

-- A travel block at Uni for a student, with its block times (facility-local, on Monday unless given).
create function pg_temp.travel(p_student bigint, p_source text, p_from text, p_to text) returns table (
  student_id bigint, location_id bigint, title text, source text, group_id bigint,
  starts_at timestamptz, ends_at timestamptz
) language sql stable
as $$ select p_student, pg_temp.uni_id(), null::text, p_source, null::bigint,
             ('2026-11-16 ' || p_from || ' Europe/Berlin')::timestamptz,
             ('2026-11-16 ' || p_to || ' Europe/Berlin')::timestamptz $$;

select pg_temp.act_as_staff();

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 08:00 Europe/Berlin') where student_id = pg_temp.fx('ada')
     union all
     select * from public.board_at('2026-11-16 14:00 Europe/Berlin') where student_id = pg_temp.fx('ada') $$,
  $$ select * from pg_temp.travel(pg_temp.fx('ada'), 'travel_to_uni', '07:45', '08:15')
     union all
     select * from pg_temp.travel(pg_temp.fx('ada'), 'travel_from_uni', '13:45', '14:15') $$,
  'board_at: To Uni for the Travel time before the first entry, From Uni for it after the last, at Uni'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 08:00 Europe/Berlin') where student_id = any(pg_temp.fx_ids('bo', 'eli'))
     union all
     select * from public.board_at('2026-11-16 14:00 Europe/Berlin') where student_id = any(pg_temp.fx_ids('bo', 'eli')) $$,
  $$ select s, pg_temp.facility_id(), null::text, 'default'::text, null::bigint, null::timestamptz, null::timestamptz
     from unnest(pg_temp.fx_ids('bo', 'eli', 'bo', 'eli')) s $$,
  'board_at: no travel blocks without a Travel time, or while outside paused'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 07:50 Europe/Berlin') where student_id = pg_temp.fx('cy')
     union all
     select * from public.board_at('2026-11-16 14:05 Europe/Berlin') where student_id = pg_temp.fx('cy') $$,
  $$ select * from pg_temp.travel(pg_temp.fx('cy'), 'travel_to_uni', '07:45', '08:15')
     union all
     select * from pg_temp.travel(pg_temp.fx('cy'), 'travel_from_uni', '13:45', '14:15') $$,
  'board_at: travel beats Group and Club entries'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 07:50 Europe/Berlin') where student_id = pg_temp.fx('dee')
     union all
     select * from public.board_at('2026-11-16 08:05 Europe/Berlin') where student_id = pg_temp.fx('dee') $$,
  $$ values (pg_temp.fx('dee'), pg_temp.fx('doctor'), 'Doctor'::text, 'exception'::text, null::bigint,
             '2026-11-16 07:30 Europe/Berlin'::timestamptz, '2026-11-16 08:00 Europe/Berlin'::timestamptz)
     union all
     select * from pg_temp.travel(pg_temp.fx('dee'), 'travel_to_uni', '07:45', '08:15') $$,
  'board_at: an Exception overlapping travel wins for its own window only'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 13:50 Europe/Berlin') where student_id = pg_temp.fx('gil')
     union all
     select * from public.board_at('2026-11-16 14:00 Europe/Berlin') where student_id = pg_temp.fx('gil')
     union all
     select * from public.board_at('2026-11-16 14:10 Europe/Berlin') where student_id = pg_temp.fx('gil') $$,
  $$ select * from pg_temp.travel(pg_temp.fx('gil'), 'travel_from_uni', '13:45', '14:15')
     union all
     values (pg_temp.fx('gil'), pg_temp.fx('dentist'), 'Dentist'::text, 'exception'::text, null::bigint,
             '2026-11-16 13:55 Europe/Berlin'::timestamptz, '2026-11-16 14:05 Europe/Berlin'::timestamptz)
     union all
     select * from pg_temp.travel(pg_temp.fx('gil'), 'travel_from_uni', '13:45', '14:15') $$,
  'board_at: an Exception inside From Uni wins for its own window only; From Uni is on both sides'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 00:10 Europe/Berlin') where student_id = pg_temp.fx('fay')
     union all
     select * from public.board_at('2026-11-16 23:45 Europe/Berlin') where student_id = pg_temp.fx('fay') $$,
  $$ select * from pg_temp.travel(pg_temp.fx('fay'), 'travel_to_uni', '00:00', '00:30')
     union all
     values (pg_temp.fx('fay'), pg_temp.uni_id(), null::text, 'travel_from_uni'::text, null::bigint,
             '2026-11-16 23:30 Europe/Berlin'::timestamptz, '2026-11-17 00:00 Europe/Berlin'::timestamptz) $$,
  'board_at: travel is cut off at midnight on both sides'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-15 23:50 Europe/Berlin') where student_id = pg_temp.fx('fay')
     union all
     select * from public.board_at('2026-11-17 00:10 Europe/Berlin') where student_id = pg_temp.fx('fay') $$,
  $$ select s, pg_temp.facility_id(), null::text, 'default'::text, null::bigint, null::timestamptz, null::timestamptz
     from unnest(pg_temp.fx_ids('fay', 'fay')) s $$,
  'board_at: travel never spills into the day before or after'
);

-- Coming up next follows the travel edges.
select pg_temp.assert_rows(
  $$ select * from public.board_next('2026-11-16 07:00 Europe/Berlin') where student_id = pg_temp.fx('ada')
     union all
     select * from public.board_next('2026-11-16 13:00 Europe/Berlin') where student_id = pg_temp.fx('ada')
     union all
     select * from public.board_next('2026-11-16 14:00 Europe/Berlin') where student_id = pg_temp.fx('ada') $$,
  $$ select p.student_id, '2026-11-16 07:45 Europe/Berlin'::timestamptz, p.location_id, p.title, p.source,
            p.group_id, p.starts_at, p.ends_at
     from pg_temp.travel(pg_temp.fx('ada'), 'travel_to_uni', '07:45', '08:15') p
     union all
     select p.student_id, '2026-11-16 13:45 Europe/Berlin'::timestamptz, p.location_id, p.title, p.source,
            p.group_id, p.starts_at, p.ends_at
     from pg_temp.travel(pg_temp.fx('ada'), 'travel_from_uni', '13:45', '14:15') p
     union all
     values (pg_temp.fx('ada'), '2026-11-16 14:15 Europe/Berlin'::timestamptz, pg_temp.facility_id(),
             null::text, 'default'::text, null::bigint, null::timestamptz, null::timestamptz) $$,
  'board_next: To Uni starts Travel time before the first entry; From Uni after the last, then the Facility'
);

-- The week: To Uni, the Uni day, From Uni; dee's To Uni starts when the Exception ends; gil's
-- From Uni goes on around the Exception; fay's travel stops at midnight.
select pg_temp.assert_rows(
  $$ select student_id, starts_at, ends_at, location_id, title, source, group_id
     from public.board_week('2026-11-18 12:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'dee', 'fay', 'gil')) and starts_at < '2026-11-17 00:00 Europe/Berlin' $$,
  $$ with b(student, starts, ends, location, title, source) as (values
       ('ada', '00:00', '07:45', pg_temp.facility_id(), null, 'default'),
       ('ada', '07:45', '08:15', pg_temp.uni_id(), null, 'travel_to_uni'),
       ('ada', '08:15', '09:45', pg_temp.uni_id(), 'Analysis', 'uni_plan'),
       ('ada', '09:45', '12:15', pg_temp.uni_id(), null, 'uni_plan'),
       ('ada', '12:15', '13:45', pg_temp.uni_id(), 'Physics', 'uni_plan'),
       ('ada', '13:45', '14:15', pg_temp.uni_id(), null, 'travel_from_uni'),
       ('ada', '14:15', '24:00', pg_temp.facility_id(), null, 'default'),
       ('dee', '00:00', '07:30', pg_temp.facility_id(), null, 'default'),
       ('dee', '07:30', '08:00', pg_temp.fx('doctor'), 'Doctor', 'exception'),
       ('dee', '08:00', '08:15', pg_temp.uni_id(), null, 'travel_to_uni'),
       ('dee', '08:15', '09:45', pg_temp.uni_id(), 'Analysis', 'uni_plan'),
       ('dee', '09:45', '12:15', pg_temp.uni_id(), null, 'uni_plan'),
       ('dee', '12:15', '13:45', pg_temp.uni_id(), 'Physics', 'uni_plan'),
       ('dee', '13:45', '14:15', pg_temp.uni_id(), null, 'travel_from_uni'),
       ('dee', '14:15', '24:00', pg_temp.facility_id(), null, 'default'),
       ('fay', '00:00', '00:30', pg_temp.uni_id(), null, 'travel_to_uni'),
       ('fay', '00:30', '01:30', pg_temp.uni_id(), 'Early', 'uni_plan'),
       ('fay', '01:30', '23:00', pg_temp.uni_id(), null, 'uni_plan'),
       ('fay', '23:00', '23:30', pg_temp.uni_id(), 'Late', 'uni_plan'),
       ('fay', '23:30', '24:00', pg_temp.uni_id(), null, 'travel_from_uni'),
       ('gil', '00:00', '07:45', pg_temp.facility_id(), null, 'default'),
       ('gil', '07:45', '08:15', pg_temp.uni_id(), null, 'travel_to_uni'),
       ('gil', '08:15', '09:45', pg_temp.uni_id(), 'Analysis', 'uni_plan'),
       ('gil', '09:45', '12:15', pg_temp.uni_id(), null, 'uni_plan'),
       ('gil', '12:15', '13:45', pg_temp.uni_id(), 'Physics', 'uni_plan'),
       ('gil', '13:45', '13:55', pg_temp.uni_id(), null, 'travel_from_uni'),
       ('gil', '13:55', '14:05', pg_temp.fx('dentist'), 'Dentist', 'exception'),
       ('gil', '14:05', '14:15', pg_temp.uni_id(), null, 'travel_from_uni'),
       ('gil', '14:15', '24:00', pg_temp.facility_id(), null, 'default'))
     select pg_temp.fx(student), ('2026-11-16 ' || starts || ' Europe/Berlin')::timestamptz,
            ('2026-11-16 ' || ends || ' Europe/Berlin')::timestamptz, location, title, source, null::bigint
     from b $$,
  'board_week: To Uni, the Uni day and From Uni, split by Exceptions and cut off at midnight'
);

-- Holiday mode pauses travel along with the Uni plan.
select pg_temp.act_as_owner();
select pg_temp.set_settings(p_holiday_mode => true);
select pg_temp.act_as_staff();

select pg_temp.assert_rows(
  $$ select student_id, location_id, source from public.board_at('2026-11-16 08:00 Europe/Berlin')
     where student_id = pg_temp.fx('ada')
     union all
     select student_id, location_id, source from public.board_at('2026-11-16 07:50 Europe/Berlin')
     where student_id = pg_temp.fx('cy') $$,
  $$ values (pg_temp.fx('ada'), pg_temp.facility_id(), 'default'::text),
            (pg_temp.fx('cy'), pg_temp.fx('study_room'), 'group') $$,
  'board_at: holiday mode pauses travel, leaving the Facility or the Group plan'
);
