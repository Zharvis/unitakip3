-- Suggesting the Roll call title from the time of day (#321): a title's optional usual time, a
-- Roll call started under a suggested title (title_suggested), what clears the suggestion, the
-- untouched rule counting a suggested title as none, and the titles used by a Roll call today.
-- Which title is suggested is picked by the app (modules/attendance/title-suggestion.test.ts).

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Suggest'));
select pg_temp.remember('morning', pg_temp.create_roll_call_title('Morning suggest'));
select pg_temp.remember('evening', pg_temp.create_roll_call_title('Evening suggest'));
select pg_temp.remember('night', pg_temp.create_roll_call_title('Night suggest'));

create function pg_temp.start(p_title bigint, p_suggested boolean)
returns bigint
language sql
as $$
  select public.start_roll_call(p_title, 'selection', null,
    jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('ada'))), p_suggested)
$$;

-- ─────────────────────────────────────────────────────────────
-- Slice 1: admins give a title an optional usual time; staff read it.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_facility_admin();
update public.roll_call_titles set usual_time = '07:30' where id = pg_temp.fx('morning');
update public.roll_call_titles set usual_time = '23:00' where id = pg_temp.fx('night');

select pg_temp.act_as_staff() as me \gset
select pg_temp.assert_rows(
  format($$ select id, usual_time from public.roll_call_titles where id in (%s, %s, %s) $$,
    pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  format($$ values (%s::bigint, '07:30'::time), (%s, null), (%s, '23:00') $$,
    pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  'staff read each title''s usual time, null when it has none'
);

update public.roll_call_titles set usual_time = '12:00' where id = pg_temp.fx('evening');
select pg_temp.act_as_owner();
select pg_temp.assert_eq((select usual_time from public.roll_call_titles where id = pg_temp.fx('evening')), null::time,
  'staff can''t set a usual time (admins only)');

-- ─────────────────────────────────────────────────────────────
-- Slice 2: a suggested title, and what clears it.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'me');
select pg_temp.remember('suggested', pg_temp.start(pg_temp.fx('morning'), true));
select pg_temp.assert_rows(
  format($$ select title_id, title_suggested from public.roll_calls where id = %s $$, pg_temp.fx('suggested')),
  format($$ values (%s::bigint, true) $$, pg_temp.fx('morning')),
  'start_roll_call can start under a suggested title'
);
-- Touched, so starting the next ones keeps it.
update public.roll_call_students set note = 'kept' where roll_call_id = pg_temp.fx('suggested');

select pg_temp.remember('chosen', pg_temp.start(pg_temp.fx('evening'), false));
select pg_temp.remember('untitled', pg_temp.start(null, true));
select pg_temp.assert_rows(
  format($$ select id, title_suggested from public.roll_calls where id in (%s, %s) $$, pg_temp.fx('chosen'), pg_temp.fx('untitled')),
  format($$ values (%s::bigint, false), (%s, false) $$, pg_temp.fx('chosen'), pg_temp.fx('untitled')),
  'a title passed as chosen, or no title at all, is never a suggestion'
);

update public.roll_calls set title_suggested = true where id = pg_temp.fx('chosen');
select pg_temp.assert_eq((select title_suggested from public.roll_calls where id = pg_temp.fx('chosen')), false,
  'a client can''t mark a title as suggested');

update public.roll_calls set title_suggested = false where id = pg_temp.fx('suggested');
select pg_temp.assert_eq((select title_suggested from public.roll_calls where id = pg_temp.fx('suggested')), true,
  'nor clear the suggestion without choosing a title');

update public.roll_calls set title_id = pg_temp.fx('night') where id = pg_temp.fx('suggested');
select pg_temp.assert_rows(
  format($$ select title_id, title_suggested from public.roll_calls where id = %s $$, pg_temp.fx('suggested')),
  format($$ values (%s::bigint, false) $$, pg_temp.fx('night')),
  'choosing another title clears the suggestion'
);

-- ─────────────────────────────────────────────────────────────
-- Slice 3: a Roll call titled only by suggestion is still untouched.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as starter \gset
select pg_temp.remember('abandoned', pg_temp.start(pg_temp.fx('morning'), true));
select pg_temp.remember('marked', pg_temp.start(pg_temp.fx('morning'), true));
update public.roll_call_students set mark_id = pg_temp.mark('present') where roll_call_id = pg_temp.fx('marked');
select pg_temp.remember('picked', pg_temp.start(pg_temp.fx('morning'), true));
update public.roll_calls set title_id = pg_temp.fx('evening') where id = pg_temp.fx('picked');
select pg_temp.remember('fresh', pg_temp.start(pg_temp.fx('morning'), true));

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select id from public.roll_calls where started_by = %L $$, :'starter'),
  format($$ values (%s::bigint), (%s), (%s) $$, pg_temp.fx('marked'), pg_temp.fx('picked'), pg_temp.fx('fresh')),
  'starting drops an untouched Roll call titled only by suggestion; marked and chosen ones stay'
);

-- ─────────────────────────────────────────────────────────────
-- Slice 4: titles used by a Roll call today. 'suggested' (night) and 'chosen' (evening) are the
-- first staff member's; 'marked' (morning) and 'picked' (evening) the starter's; 'fresh'
-- (morning) is an untouched suggestion and doesn't count.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'starter');
select pg_temp.assert_rows(
  format($$ select t from public.roll_call_titles_used_today() t where t in (%s, %s, %s) $$,
    pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  format($$ values (%s::bigint), (%s), (%s) $$, pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  'the titles used today, by anyone''s Roll calls, each once'
);

select pg_temp.assert_rows(
  format($$ select t from public.roll_call_titles_used_today(%s) t where t in (%s, %s, %s) $$,
    pg_temp.fx('suggested'), pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  format($$ values (%s::bigint), (%s) $$, pg_temp.fx('morning'), pg_temp.fx('evening')),
  'leaving out the Roll call being taken'
);

select pg_temp.act_as_owner();
alter table public.roll_calls disable trigger roll_call_lifecycle;
update public.roll_calls set started_at = now() - interval '2 days' where id = pg_temp.fx('suggested');
alter table public.roll_calls enable trigger roll_call_lifecycle;
select pg_temp.act_as(:'starter');
select pg_temp.assert_rows(
  format($$ select t from public.roll_call_titles_used_today() t where t = %s $$, pg_temp.fx('night')),
  $$ select 1::bigint where false $$,
  'a Roll call from another day doesn''t count'
);

select pg_temp.act_as_student_role();
select pg_temp.assert_eq((select count(*) from public.roll_call_titles_used_today()), 0::bigint,
  'someone who can''t take Roll calls gets none');

-- A Roll call taker reads only open Roll calls (and their own recent ones), yet sees every title
-- used today: 'chosen' and 'picked' are open, 'marked' too; save 'marked' so only the function shows it.
select pg_temp.act_as(:'starter');
select public.save_roll_call(pg_temp.fx('marked'));
select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';
select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('marked')), 0::bigint,
  'fixture: the taker can''t read the saved Roll call');
select pg_temp.assert_rows(
  format($$ select t from public.roll_call_titles_used_today() t where t in (%s, %s, %s) $$,
    pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  format($$ values (%s::bigint), (%s) $$, pg_temp.fx('morning'), pg_temp.fx('evening')),
  'a Roll call taker gets every title used today'
);
