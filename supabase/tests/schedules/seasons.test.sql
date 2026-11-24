-- Renaming and reordering Seasons (see docs/CONTEXT.md, "Season"). Admins rename a Season in place
-- and move it up or down; staff and Student accounts see the Seasons but can't change them. A
-- rename keeps the Season's plans and its place as Active season.

select pg_temp.remember('winter', pg_temp.create_season('Winter'));
select pg_temp.remember('spring', pg_temp.create_season('Spring'));
select pg_temp.remember('summer', pg_temp.create_season('Summer'));
select pg_temp.remember('chess', pg_temp.create_club('Chess'));
select pg_temp.add_group_entry(pg_temp.fx('chess'), pg_temp.fx('winter'), 1, '14:00', '15:00', pg_temp.facility_id());
select pg_temp.set_settings(p_active_season => pg_temp.fx('winter'));

-- Our three Seasons in a known order, ahead of any others: Winter, Spring, Summer.
update public.seasons set sort_order = -3 where id = pg_temp.fx('winter');
update public.seasons set sort_order = -2 where id = pg_temp.fx('spring');
update public.seasons set sort_order = -1 where id = pg_temp.fx('summer');

-- Our Seasons' ids in Settings order (the order of getSeasons: sort_order, then name).
create function pg_temp.our_order()
returns bigint[]
language sql
as $$
  select array_agg(id order by sort_order, name, id)
  from public.seasons
  where id = any(pg_temp.fx_ids('winter', 'spring', 'summer'))
$$;

-- ─────────────────────────────────────────────────────────────
-- Admins rename; plans and the Active season stay.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin();
select pg_temp.unique_name('Wnter') as new_name \gset
update public.seasons set name = :'new_name' where id = pg_temp.fx('winter');
select pg_temp.assert_eq((select name from public.seasons where id = pg_temp.fx('winter')), :'new_name',
  'admin: renames a Season');
select pg_temp.assert_eq(
  (select count(*) from public.group_schedule_entries where season_id = pg_temp.fx('winter')), 1::bigint,
  'admin: a renamed Season keeps its plans');
select pg_temp.assert_eq((select active_season_id from public.schedules_settings), pg_temp.fx('winter'),
  'admin: a renamed Season stays the Active season');

select pg_temp.assert_raises(
  format('update public.seasons set name = %L where id = %s',
    (select name from public.seasons where id = pg_temp.fx('spring')), pg_temp.fx('winter')),
  'admin: a rename to a name that is taken is refused', '23505');
select pg_temp.assert_raises(
  format('update public.seasons set name = %L where id = %s', '  ', pg_temp.fx('winter')),
  'admin: a rename to an empty name is refused', '23514');

-- ─────────────────────────────────────────────────────────────
-- Admins move a Season up or down; the order is rewritten.
-- ─────────────────────────────────────────────────────────────
select pg_temp.assert_eq(public.move_season(pg_temp.fx('summer'), true), true, 'admin: moves Summer up');
select pg_temp.assert_eq(pg_temp.our_order(), pg_temp.fx_ids('winter', 'summer', 'spring'),
  'admin: Summer is now before Spring');
select pg_temp.assert_eq(public.move_season(pg_temp.fx('winter'), false), true, 'admin: moves Winter down');
select pg_temp.assert_eq(pg_temp.our_order(), pg_temp.fx_ids('summer', 'winter', 'spring'),
  'admin: Winter is now after Summer');

-- The first Season can't move up: nothing changes.
select pg_temp.act_as_owner();
update public.seasons set sort_order = -100 where id = pg_temp.fx('summer');
select pg_temp.act_as_admin();
select pg_temp.assert_eq(public.move_season(pg_temp.fx('summer'), true), false, 'admin: the first Season stays first');
select pg_temp.assert_eq(pg_temp.our_order(), pg_temp.fx_ids('summer', 'winter', 'spring'),
  'admin: order unchanged after a move past the top');

-- Seasons sharing a sort order are told apart by name, as the list shows them, and moving one
-- gives every Season its own place.
select pg_temp.act_as_owner();
update public.seasons set sort_order = -50 where id = any(pg_temp.fx_ids('winter', 'spring', 'summer'));
select array_agg(id order by name, id) as by_name from public.seasons
  where id = any(pg_temp.fx_ids('winter', 'spring', 'summer')) \gset
select pg_temp.act_as_admin();
select public.move_season((:'by_name'::bigint[])[3], true);
select pg_temp.assert_eq(pg_temp.our_order(),
  array[(:'by_name'::bigint[])[1], (:'by_name'::bigint[])[3], (:'by_name'::bigint[])[2]],
  'admin: with a shared sort order, the last by name moves above the middle one');
select pg_temp.assert_eq(
  (select count(distinct sort_order) from public.seasons), (select count(*) from public.seasons),
  'admin: after a move every Season has its own sort order');

select pg_temp.assert_raises('select public.move_season(0, true)', 'admin: moving an unknown Season is refused', '22023');

-- ─────────────────────────────────────────────────────────────
-- Staff and Student accounts see the Seasons but can't rename or reorder them.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_owner();
select pg_temp.our_order() as before_order \gset
select name as winter_name from public.seasons where id = pg_temp.fx('winter') \gset
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Seasons'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

select pg_temp.act_as_staff();
select pg_temp.assert_eq(pg_temp.our_order(), :'before_order'::bigint[], 'staff: see the Seasons in order');
update public.seasons set name = 'Staff rename' where id = pg_temp.fx('winter');
update public.seasons set sort_order = 99 where id = pg_temp.fx('winter');
select pg_temp.assert_raises(format('select public.move_season(%s, false)', pg_temp.fx('summer')),
  'staff: cannot reorder Seasons', '42501');

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq(pg_temp.our_order(), :'before_order'::bigint[], 'student: sees the Seasons in order');
update public.seasons set name = 'Student rename' where id = pg_temp.fx('winter');
select pg_temp.assert_raises(format('select public.move_season(%s, false)', pg_temp.fx('summer')),
  'student: cannot reorder Seasons', '42501');

select pg_temp.act_as_anon();
select pg_temp.assert_raises(format('select public.move_season(%s, false)', pg_temp.fx('summer')),
  'anon: cannot call move_season', '42501');

select pg_temp.act_as_owner();
select pg_temp.assert_eq((select name from public.seasons where id = pg_temp.fx('winter')), :'winter_name',
  'staff and students: the name is unchanged');
select pg_temp.assert_eq(pg_temp.our_order(), :'before_order'::bigint[], 'staff and students: the order is unchanged');
