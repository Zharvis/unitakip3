-- The resolution rule reads times in Berlin time (see docs/CONTEXT.md, "Resolution rule"). The
-- facility is in Germany, so there is no time zone to configure, and the session's time zone
-- doesn't matter.
--
--   ada    Uni Monday 08:00–12:00 (Berlin wall time), in winter (CET) and in summer (CEST)

select pg_temp.assert(
  not exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'app_settings' and column_name = 'timezone'),
  'app_settings has no time zone setting'
);

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Berlin'));
select pg_temp.add_uni_entry(pg_temp.fx('ada'), 1, '08:00', '12:00');

select pg_temp.act_as_staff();
set local timezone = 'America/New_York';

select pg_temp.assert_rows(
  $$ select source, starts_at, ends_at from public.board_at('2026-11-16 07:30 UTC')
     where student_id = pg_temp.fx('ada') $$,
  $$ values ('uni_plan'::text, '2026-11-16 07:00 UTC'::timestamptz, '2026-11-16 11:00 UTC'::timestamptz) $$,
  'board_at: in winter, Monday 08:00 Berlin is 07:00 UTC'
);

select pg_temp.assert_rows(
  $$ select source, starts_at, ends_at from public.board_at('2026-07-06 06:30 UTC')
     where student_id = pg_temp.fx('ada') $$,
  $$ values ('uni_plan'::text, '2026-07-06 06:00 UTC'::timestamptz, '2026-07-06 10:00 UTC'::timestamptz) $$,
  'board_at: in summer, Monday 08:00 Berlin is 06:00 UTC'
);

select pg_temp.assert_rows(
  $$ select change_at, source from public.board_next('2026-07-06 05:00 UTC')
     where student_id = pg_temp.fx('ada') $$,
  $$ values ('2026-07-06 06:00 UTC'::timestamptz, 'uni_plan'::text) $$,
  'board_next: the next block starts at Berlin 08:00'
);

select pg_temp.assert_eq(
  (select min(starts_at) from public.board_week('2026-07-08 12:00 UTC') where student_id = pg_temp.fx('ada')),
  '2026-07-05 22:00 UTC'::timestamptz,
  'board_week: the week starts at Berlin midnight on Monday'
);
