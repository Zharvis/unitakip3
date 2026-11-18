-- Regression: board_at / board_next as staff see them (see docs/CONTEXT.md, "Resolution rule").
--
-- The board is evaluated on Monday 2026-11-16 at 10:00 facility time (Europe/Berlin).
-- The hosted database holds real students too, so every query is limited to the fixtures.
--
--   ada    Uni 08:00–12:00 "Lecture", Exception at the doctor 09:30–10:30  → Exception
--   ben    Uni 08:00–12:00, member of Football (09:00–11:00)               → Uni beats the group
--   cleo   Football 09:00–11:00 and Study hall 09:30–12:00 (overlapping)   → earlier start wins
--   dan    nothing                                                         → Facility
--   eva    outside paused, Uni 08:00–12:00                                 → Facility
--   finn   inactive, Uni 08:00–12:00                                       → not on the board
--   Study hall also has an entry 08:00–13:00 in an inactive season, which must be ignored.

select pg_temp.remember('season', pg_temp.create_season('Winter'));
select pg_temp.remember('old_season', pg_temp.create_season('Summer'));
select pg_temp.set_settings(p_timezone => 'Europe/Berlin', p_active_season => pg_temp.fx('season'),
                            p_holiday_mode => false);
select pg_temp.remember('sports_hall', pg_temp.create_location('Sports hall'));
select pg_temp.remember('study_room', pg_temp.create_location('Study room'));
select pg_temp.remember('doctor', pg_temp.create_location('Doctor', 'external'));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Exception'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Uni'));
select pg_temp.remember('cleo', pg_temp.create_student('Cleo', 'Overlap'));
select pg_temp.remember('dan', pg_temp.create_student('Dan', 'Facility'));
select pg_temp.remember('eva', pg_temp.create_student('Eva', 'Paused', p_outside_paused => true));
select pg_temp.remember('finn', pg_temp.create_student('Finn', 'Inactive', p_is_active => false));

select pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '08:00', '12:00', 'Lecture');
select pg_temp.add_exception(pg_temp.fx('ada'), '2026-11-16 09:30 Europe/Berlin', '2026-11-16 10:30 Europe/Berlin',
                             pg_temp.fx('doctor'), 'Doctor');
select pg_temp.add_uni_entry(pg_temp.fx('ben'), 1, '08:00', '12:00');
select pg_temp.add_uni_entry(pg_temp.fx('eva'), 1, '08:00', '12:00');
select pg_temp.add_uni_entry(pg_temp.fx('finn'), 1, '08:00', '12:00');

select pg_temp.remember('football', pg_temp.create_group('Football', array[pg_temp.fx('ben'), pg_temp.fx('cleo')]));
select pg_temp.remember('study_hall', pg_temp.create_group('Study hall', array[pg_temp.fx('cleo')]));
select pg_temp.add_group_entry(pg_temp.fx('football'), pg_temp.fx('season'), 1, '09:00', '11:00',
                               pg_temp.fx('sports_hall'));
select pg_temp.add_group_entry(pg_temp.fx('study_hall'), pg_temp.fx('season'), 1, '09:30', '12:00',
                               pg_temp.fx('study_room'), 'Homework');
select pg_temp.add_group_entry(pg_temp.fx('study_hall'), pg_temp.fx('old_season'), 1, '08:00', '13:00',
                               pg_temp.fx('doctor'), 'Last season');

select pg_temp.act_as_staff();

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 10:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'ben', 'cleo', 'dan', 'eva', 'finn')) $$,
  $$ values
     (pg_temp.fx('ada'),  pg_temp.fx('doctor'),      'Doctor'::text, 'exception'::text, null::bigint,
      '2026-11-16 09:30 Europe/Berlin'::timestamptz, '2026-11-16 10:30 Europe/Berlin'::timestamptz),
     (pg_temp.fx('ben'),  pg_temp.uni_id(),          null, 'uni_plan', null,
      '2026-11-16 08:00 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin'),
     (pg_temp.fx('cleo'), pg_temp.fx('sports_hall'),
      (select name from public.groups where id = pg_temp.fx('football')), 'group', pg_temp.fx('football'),
      '2026-11-16 09:00 Europe/Berlin', '2026-11-16 11:00 Europe/Berlin'),
     (pg_temp.fx('dan'),  pg_temp.facility_id(),     null, 'default', null, null, null),
     (pg_temp.fx('eva'),  pg_temp.facility_id(),     null, 'default', null, null, null) $$,
  'board_at: Exception > Uni > earliest group > Facility, paused Uni skipped, inactive hidden'
);

-- Next blocks. Dan and Eva stay at the Facility, so they have no next block.
select pg_temp.assert_rows(
  $$ select * from public.board_next('2026-11-16 10:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'ben', 'cleo', 'dan', 'eva', 'finn')) $$,
  $$ values
     (pg_temp.fx('ada'),  '2026-11-16 10:30 Europe/Berlin'::timestamptz, pg_temp.uni_id(), 'Lecture'::text,
      'uni_plan'::text, null::bigint,
      '2026-11-16 08:00 Europe/Berlin'::timestamptz, '2026-11-16 12:00 Europe/Berlin'::timestamptz),
     (pg_temp.fx('ben'),  '2026-11-16 12:00 Europe/Berlin', pg_temp.facility_id(), null,
      'default', null, null, null),
     (pg_temp.fx('cleo'), '2026-11-16 11:00 Europe/Berlin', pg_temp.fx('study_room'), 'Homework',
      'group', pg_temp.fx('study_hall'),
      '2026-11-16 09:30 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin') $$,
  'board_next: each student''s next different block'
);
