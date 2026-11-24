-- The Uni day: a gap between two Uni plan entries on the same weekday counts as Uni (see
-- docs/CONTEXT.md, "Uni day" and "Resolution rule", rule 2). A gap is a uni_plan block with no
-- title, from the end of one entry to the start of the next. It ranks with the Uni plan.
--
-- The board is evaluated on Monday 2026-11-16 at 11:00 facility time (Europe/Berlin).
--
-- Everyone but finn has the Uni entries 08:15–09:45 "Analysis" and 12:15–13:45 "Physics".
--
--   ada    nothing else                                                        → Uni (gap)
--   ben    Study hall (Group) 10:00–12:00                                      → Uni beats the Group
--   cleo   Chess (Club) 10:00–11:30                                            → Uni beats the Club
--   dan    Exception at the doctor 10:30–11:30                                 → Exception, Uni around it
--   eva    outside paused, Study hall (Group) 10:00–12:00                      → Group
--   gus    outside paused                                                      → Facility
--   finn   one Uni entry on Monday 08:15–09:45, one on Tuesday 12:15–13:45     → Facility, no gap
--
-- Holiday mode is switched on at the end, which pauses every gap.

select pg_temp.remember('season', pg_temp.create_season('Winter'));
select pg_temp.set_settings(p_active_season => pg_temp.fx('season'), p_holiday_mode => false);

select pg_temp.remember('study_room', pg_temp.create_location('Study room'));
select pg_temp.remember('chess_room', pg_temp.create_location('Chess room'));
select pg_temp.remember('doctor', pg_temp.create_location('Doctor'));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Gap'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Gap'));
select pg_temp.remember('cleo', pg_temp.create_student('Cleo', 'Gap'));
select pg_temp.remember('dan', pg_temp.create_student('Dan', 'Gap'));
select pg_temp.remember('eva', pg_temp.create_student('Eva', 'Gap', p_outside_paused => true));
select pg_temp.remember('gus', pg_temp.create_student('Gus', 'Gap', p_outside_paused => true));
select pg_temp.remember('finn', pg_temp.create_student('Finn', 'Gap'));

select pg_temp.add_uni_entry(s, 1, '08:15', '09:45', 'Analysis'),
       pg_temp.add_uni_entry(s, 1, '12:15', '13:45', 'Physics')
from unnest(pg_temp.fx_ids('ada', 'ben', 'cleo', 'dan', 'eva', 'gus')) s;
select pg_temp.add_uni_entry(pg_temp.fx('finn'), 1, '08:15', '09:45', 'Analysis');
select pg_temp.add_uni_entry(pg_temp.fx('finn'), 2, '12:15', '13:45', 'Physics');

select pg_temp.remember('study_hall', pg_temp.create_group('Study hall', pg_temp.fx_ids('ben', 'eva')));
select pg_temp.add_group_entry(pg_temp.fx('study_hall'), pg_temp.fx('season'), 1, '10:00', '12:00',
                               pg_temp.fx('study_room'), 'Homework');
select pg_temp.remember('chess', pg_temp.create_club('Chess', pg_temp.fx_ids('cleo')));
select pg_temp.add_group_entry(pg_temp.fx('chess'), pg_temp.fx('season'), 1, '10:00', '11:30',
                               pg_temp.fx('chess_room'), 'Openings');
select pg_temp.add_exception(pg_temp.fx('dan'), '2026-11-16 10:30 Europe/Berlin', '2026-11-16 11:30 Europe/Berlin',
                             pg_temp.fx('doctor'), 'Doctor');

-- The gap block every unpaused student but finn is in on Monday, for a given student.
create function pg_temp.gap(p_student bigint) returns table (
  student_id bigint, location_id bigint, title text, source text, group_id bigint,
  starts_at timestamptz, ends_at timestamptz
) language sql stable
as $$ select p_student, pg_temp.uni_id(), null::text, 'uni_plan'::text, null::bigint,
             '2026-11-16 09:45 Europe/Berlin'::timestamptz, '2026-11-16 12:15 Europe/Berlin'::timestamptz $$;

select pg_temp.act_as_staff();

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 11:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada')) $$,
  $$ values
     (pg_temp.fx('ada'), pg_temp.uni_id(), null::text, 'uni_plan'::text, null::bigint,
      '2026-11-16 09:45 Europe/Berlin'::timestamptz, '2026-11-16 12:15 Europe/Berlin'::timestamptz) $$,
  'board_at: in the gap between two same-day Uni entries, the student is at Uni, untitled, with the gap''s times'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 11:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ben', 'cleo', 'dan', 'eva', 'gus', 'finn')) $$,
  $$ select * from pg_temp.gap(pg_temp.fx('ben'))
     union all select * from pg_temp.gap(pg_temp.fx('cleo'))
     union all values
     (pg_temp.fx('dan'),  pg_temp.fx('doctor'),     'Doctor', 'exception', null,
      '2026-11-16 10:30 Europe/Berlin'::timestamptz, '2026-11-16 11:30 Europe/Berlin'::timestamptz),
     (pg_temp.fx('eva'),  pg_temp.fx('study_room'), 'Homework', 'group', pg_temp.fx('study_hall'),
      '2026-11-16 10:00 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin'),
     (pg_temp.fx('gus'),  pg_temp.facility_id(),    null, 'default', null, null, null),
     (pg_temp.fx('finn'), pg_temp.facility_id(),    null, 'default', null, null, null) $$,
  'board_at: the gap beats Group and Club entries, loses to an Exception, is paused by outside paused, '
  'and a single-entry weekday has no gap'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-17 11:00 Europe/Berlin') where student_id = pg_temp.fx('finn') $$,
  $$ values (pg_temp.fx('finn'), pg_temp.facility_id(), null::text, 'default'::text, null::bigint,
             null::timestamptz, null::timestamptz) $$,
  'board_at: no gap carries over from one weekday to another'
);

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 10:15 Europe/Berlin') where student_id = pg_temp.fx('dan')
     union all
     select * from public.board_at('2026-11-16 11:45 Europe/Berlin') where student_id = pg_temp.fx('dan') $$,
  $$ select * from pg_temp.gap(pg_temp.fx('dan')) union all select * from pg_temp.gap(pg_temp.fx('dan')) $$,
  'board_at: an Exception inside the gap covers only its own window; the student is at Uni on both sides'
);

-- Coming up next at 09:00 is the gap, starting at 09:45.
select pg_temp.assert_rows(
  $$ select * from public.board_next('2026-11-16 09:00 Europe/Berlin') where student_id = pg_temp.fx('ada') $$,
  $$ values (pg_temp.fx('ada'), '2026-11-16 09:45 Europe/Berlin'::timestamptz, pg_temp.uni_id(),
             null::text, 'uni_plan'::text, null::bigint,
             '2026-11-16 09:45 Europe/Berlin'::timestamptz, '2026-11-16 12:15 Europe/Berlin'::timestamptz) $$,
  'board_next: in a lecture, the next block is the gap after it'
);

select pg_temp.assert_rows(
  $$ select * from public.board_next('2026-11-16 11:00 Europe/Berlin') where student_id = pg_temp.fx('ada') $$,
  $$ values (pg_temp.fx('ada'), '2026-11-16 12:15 Europe/Berlin'::timestamptz, pg_temp.uni_id(),
             'Physics'::text, 'uni_plan'::text, null::bigint,
             '2026-11-16 12:15 Europe/Berlin'::timestamptz, '2026-11-16 13:45 Europe/Berlin'::timestamptz) $$,
  'board_next: in the gap, the next block is the lecture after it'
);

-- The week: Analysis, gap, Physics; ben's Group entry inside the gap leaves it whole, and dan's
-- Exception splits it.
select pg_temp.assert_rows(
  $$ select student_id, starts_at, ends_at, location_id, title, source, group_id
     from public.board_week('2026-11-18 12:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'ben', 'dan')) and starts_at < '2026-11-17 00:00 Europe/Berlin' $$,
  $$ select s, '2026-11-16 00:00 Europe/Berlin'::timestamptz, '2026-11-16 08:15 Europe/Berlin'::timestamptz,
            pg_temp.facility_id(), null::text, 'default'::text, null::bigint
     from unnest(pg_temp.fx_ids('ada', 'ben', 'dan')) s
     union all
     select s, '2026-11-16 08:15 Europe/Berlin', '2026-11-16 09:45 Europe/Berlin',
            pg_temp.uni_id(), 'Analysis', 'uni_plan', null
     from unnest(pg_temp.fx_ids('ada', 'ben', 'dan')) s
     union all
     select s, '2026-11-16 12:15 Europe/Berlin', '2026-11-16 13:45 Europe/Berlin',
            pg_temp.uni_id(), 'Physics', 'uni_plan', null
     from unnest(pg_temp.fx_ids('ada', 'ben', 'dan')) s
     union all
     select s, '2026-11-16 13:45 Europe/Berlin', '2026-11-17 00:00 Europe/Berlin',
            pg_temp.facility_id(), null, 'default', null
     from unnest(pg_temp.fx_ids('ada', 'ben', 'dan')) s
     union all values
     (pg_temp.fx('ada'), '2026-11-16 09:45 Europe/Berlin'::timestamptz, '2026-11-16 12:15 Europe/Berlin'::timestamptz,
      pg_temp.uni_id(), null::text, 'uni_plan'::text, null::bigint),
     (pg_temp.fx('ben'), '2026-11-16 09:45 Europe/Berlin', '2026-11-16 12:15 Europe/Berlin',
      pg_temp.uni_id(), null, 'uni_plan', null),
     (pg_temp.fx('dan'), '2026-11-16 09:45 Europe/Berlin', '2026-11-16 10:30 Europe/Berlin',
      pg_temp.uni_id(), null, 'uni_plan', null),
     (pg_temp.fx('dan'), '2026-11-16 10:30 Europe/Berlin', '2026-11-16 11:30 Europe/Berlin',
      pg_temp.fx('doctor'), 'Doctor', 'exception', null),
     (pg_temp.fx('dan'), '2026-11-16 11:30 Europe/Berlin', '2026-11-16 12:15 Europe/Berlin',
      pg_temp.uni_id(), null, 'uni_plan', null) $$,
  'board_week: the gap is its own block between the lectures, a Group entry inside it doesn''t split it, '
  'and an Exception does'
);

-- Holiday mode pauses the gap along with the Uni plan.
select pg_temp.act_as_owner();
select pg_temp.set_settings(p_holiday_mode => true);
select pg_temp.act_as_staff();

select pg_temp.assert_rows(
  $$ select student_id, location_id, source from public.board_at('2026-11-16 11:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'ben')) $$,
  $$ values (pg_temp.fx('ada'), pg_temp.facility_id(), 'default'::text),
            (pg_temp.fx('ben'), pg_temp.fx('study_room'), 'group') $$,
  'board_at: holiday mode pauses the gap, leaving the Facility or the Group plan'
);
