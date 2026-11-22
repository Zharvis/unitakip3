-- Club blocks: Club plan entries in board_at / board_next / board_week (see docs/CONTEXT.md,
-- "Club plan" and "Resolution rule"). Group and Club plans are one tier, below Exception and Uni
-- plan; overlaps follow the existing tie-break (earliest start, then name).
--
-- The board is evaluated on Monday 2026-11-16 at 10:00 facility time (Europe/Berlin).
--
--   ada    Chess 09:00–11:00 "Openings", then Painting 11:00–12:00         → Club, then another Club
--   ben    Uni 08:00–12:00, member of Chess                                → Uni beats the Club
--   cleo   Chess 09:00–11:00, Exception at the doctor 09:30–10:30          → Exception beats the Club
--   dan    Study hall (Group) 09:30–12:00 and Chess (Club) 09:00–11:00     → earlier start wins: Club
--   eva    Study hall (Group) 09:30–12:00 and Late club 09:45–12:00        → earlier start wins: Group
--   finn   Yard duty (Group) and Art (Club), both 09:00–11:00               → same start, name wins: Art
--   gus    Choir (Club), which only has an entry in an inactive season     → Facility

select pg_temp.remember('season', pg_temp.create_season('Winter'));
select pg_temp.remember('old_season', pg_temp.create_season('Summer'));
select pg_temp.set_settings(p_timezone => 'Europe/Berlin', p_active_season => pg_temp.fx('season'),
                            p_holiday_mode => false);
select pg_temp.remember('chess_room', pg_temp.create_location('Chess room'));
select pg_temp.remember('art_room', pg_temp.create_location('Art room'));
select pg_temp.remember('study_room', pg_temp.create_location('Study room'));
select pg_temp.remember('yard', pg_temp.create_location('Yard'));
select pg_temp.remember('doctor', pg_temp.create_location('Doctor'));

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Club'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Club'));
select pg_temp.remember('cleo', pg_temp.create_student('Cleo', 'Club'));
select pg_temp.remember('dan', pg_temp.create_student('Dan', 'Club'));
select pg_temp.remember('eva', pg_temp.create_student('Eva', 'Club'));
select pg_temp.remember('finn', pg_temp.create_student('Finn', 'Club'));
select pg_temp.remember('gus', pg_temp.create_student('Gus', 'Club'));

select pg_temp.add_uni_entry(pg_temp.fx('ben'), 1, '08:00', '12:00');
select pg_temp.add_exception(pg_temp.fx('cleo'), '2026-11-16 09:30 Europe/Berlin', '2026-11-16 10:30 Europe/Berlin',
                             pg_temp.fx('doctor'), 'Doctor');

select pg_temp.remember('chess', pg_temp.create_club('Chess',
  pg_temp.fx_ids('ada', 'ben', 'cleo', 'dan')));
select pg_temp.remember('painting', pg_temp.create_club('Painting', pg_temp.fx_ids('ada')));
select pg_temp.remember('late_club', pg_temp.create_club('Late club', pg_temp.fx_ids('eva')));
select pg_temp.remember('art', pg_temp.create_club('Art', pg_temp.fx_ids('finn')));
select pg_temp.remember('choir', pg_temp.create_club('Choir', pg_temp.fx_ids('gus')));
select pg_temp.remember('study_hall', pg_temp.create_group('Study hall', pg_temp.fx_ids('dan', 'eva')));
select pg_temp.remember('yard_duty', pg_temp.create_group('Yard duty', pg_temp.fx_ids('finn')));

select pg_temp.add_group_entry(pg_temp.fx('chess'), pg_temp.fx('season'), 1, '09:00', '11:00',
                               pg_temp.fx('chess_room'), 'Openings');
select pg_temp.add_group_entry(pg_temp.fx('painting'), pg_temp.fx('season'), 1, '11:00', '12:00',
                               pg_temp.fx('art_room'));
select pg_temp.add_group_entry(pg_temp.fx('late_club'), pg_temp.fx('season'), 1, '09:45', '12:00',
                               pg_temp.fx('chess_room'));
select pg_temp.add_group_entry(pg_temp.fx('art'), pg_temp.fx('season'), 1, '09:00', '11:00',
                               pg_temp.fx('art_room'));
select pg_temp.add_group_entry(pg_temp.fx('choir'), pg_temp.fx('old_season'), 1, '08:00', '13:00',
                               pg_temp.fx('art_room'), 'Last season');
select pg_temp.add_group_entry(pg_temp.fx('study_hall'), pg_temp.fx('season'), 1, '09:30', '12:00',
                               pg_temp.fx('study_room'), 'Homework');
select pg_temp.add_group_entry(pg_temp.fx('yard_duty'), pg_temp.fx('season'), 1, '09:00', '11:00',
                               pg_temp.fx('yard'));

-- Untitled entries take the group's name as title (as for Group entries).
create function pg_temp.name_of(p_group bigint) returns text language sql stable
as $$ select name from public.groups where id = p_group $$;

select pg_temp.act_as_staff();

select pg_temp.assert_rows(
  $$ select * from public.board_at('2026-11-16 10:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'ben', 'cleo', 'dan', 'eva', 'finn', 'gus')) $$,
  $$ values
     (pg_temp.fx('ada'),  pg_temp.fx('chess_room'), 'Openings'::text, 'club'::text, pg_temp.fx('chess'),
      '2026-11-16 09:00 Europe/Berlin'::timestamptz, '2026-11-16 11:00 Europe/Berlin'::timestamptz),
     (pg_temp.fx('ben'),  pg_temp.uni_id(),         null, 'uni_plan', null,
      '2026-11-16 08:00 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin'),
     (pg_temp.fx('cleo'), pg_temp.fx('doctor'),     'Doctor', 'exception', null,
      '2026-11-16 09:30 Europe/Berlin', '2026-11-16 10:30 Europe/Berlin'),
     (pg_temp.fx('dan'),  pg_temp.fx('chess_room'), 'Openings', 'club', pg_temp.fx('chess'),
      '2026-11-16 09:00 Europe/Berlin', '2026-11-16 11:00 Europe/Berlin'),
     (pg_temp.fx('eva'),  pg_temp.fx('study_room'), 'Homework', 'group', pg_temp.fx('study_hall'),
      '2026-11-16 09:30 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin'),
     (pg_temp.fx('finn'), pg_temp.fx('art_room'),   pg_temp.name_of(pg_temp.fx('art')), 'club', pg_temp.fx('art'),
      '2026-11-16 09:00 Europe/Berlin', '2026-11-16 11:00 Europe/Berlin'),
     (pg_temp.fx('gus'),  pg_temp.facility_id(),    null, 'default', null, null, null) $$,
  'board_at: Club entries resolve as source club, one tier with Groups, below Exception and Uni'
);

-- A change from one Club block to another is a next block.
select pg_temp.assert_rows(
  $$ select * from public.board_next('2026-11-16 10:00 Europe/Berlin')
     where student_id = any(pg_temp.fx_ids('ada', 'dan')) $$,
  $$ values
     (pg_temp.fx('ada'), '2026-11-16 11:00 Europe/Berlin'::timestamptz, pg_temp.fx('art_room'),
      pg_temp.name_of(pg_temp.fx('painting')), 'club'::text, pg_temp.fx('painting'),
      '2026-11-16 11:00 Europe/Berlin'::timestamptz, '2026-11-16 12:00 Europe/Berlin'::timestamptz),
     (pg_temp.fx('dan'), '2026-11-16 11:00 Europe/Berlin', pg_temp.fx('study_room'),
      'Homework', 'group', pg_temp.fx('study_hall'),
      '2026-11-16 09:30 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin') $$,
  'board_next: Club blocks, and a Club to Club change, are next blocks'
);

select pg_temp.assert_rows(
  $$ select student_id, starts_at, ends_at, location_id, title, source, group_id
     from public.board_week('2026-11-18 12:00 Europe/Berlin')
     where student_id = pg_temp.fx('ada') and starts_at < '2026-11-17 00:00 Europe/Berlin' $$,
  $$ values
     (pg_temp.fx('ada'), '2026-11-16 00:00 Europe/Berlin'::timestamptz, '2026-11-16 09:00 Europe/Berlin'::timestamptz,
      pg_temp.facility_id(), null::text, 'default'::text, null::bigint),
     (pg_temp.fx('ada'), '2026-11-16 09:00 Europe/Berlin', '2026-11-16 11:00 Europe/Berlin',
      pg_temp.fx('chess_room'), 'Openings', 'club', pg_temp.fx('chess')),
     (pg_temp.fx('ada'), '2026-11-16 11:00 Europe/Berlin', '2026-11-16 12:00 Europe/Berlin',
      pg_temp.fx('art_room'), pg_temp.name_of(pg_temp.fx('painting')), 'club', pg_temp.fx('painting')),
     (pg_temp.fx('ada'), '2026-11-16 12:00 Europe/Berlin', '2026-11-17 00:00 Europe/Berlin',
      pg_temp.facility_id(), null, 'default', null) $$,
  'board_week: Club blocks, split where one Club block follows another'
);

-- A Student account sees its own Club blocks in My week.
select pg_temp.act_as_owner();
select pg_temp.act_as(pg_temp.create_student_account(pg_temp.fx('ada')));

select pg_temp.assert_rows(
  $$ select student_id, starts_at, source, group_id from public.board_week('2026-11-18 12:00 Europe/Berlin')
     where source = 'club' $$,
  $$ values
     (pg_temp.fx('ada'), '2026-11-16 09:00 Europe/Berlin'::timestamptz, 'club'::text, pg_temp.fx('chess')),
     (pg_temp.fx('ada'), '2026-11-16 11:00 Europe/Berlin', 'club', pg_temp.fx('painting')) $$,
  'board_week: a Student account sees its own Club blocks'
);
