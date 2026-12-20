-- Suggesting the Roll call title from the time of day (#321): a title's optional usual time, and
-- the titles used by a Roll call today. Which title is suggested is picked by the app
-- (modules/attendance/title-suggestion.test.ts); start_roll_call() ignores p_title_suggested (#355).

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
-- Slice 2: titles used by a Roll call today, marked or not (#355: every Roll call dated today
-- counts; nothing is dropped as untouched any more). 'suggested' (morning, marked) and 'chosen'
-- (evening) are the first staff member's; 'fresh' (night, untouched) the starter's.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as(:'me');
select pg_temp.remember('suggested', pg_temp.start(pg_temp.fx('morning'), true));
update public.roll_call_students set mark_id = pg_temp.mark('present') where roll_call_id = pg_temp.fx('suggested');
select pg_temp.remember('chosen', pg_temp.start(pg_temp.fx('evening'), false));
select pg_temp.act_as_staff() as starter \gset
select pg_temp.remember('fresh', pg_temp.start(pg_temp.fx('night'), true));

select pg_temp.assert_rows(
  format($$ select t from public.roll_call_titles_used_today() t where t in (%s, %s, %s) $$,
    pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  format($$ values (%s::bigint), (%s), (%s) $$, pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  'the titles used today, by anyone''s Roll calls, untouched ones too, each once'
);

select pg_temp.assert_rows(
  format($$ select t from public.roll_call_titles_used_today(%s) t where t in (%s, %s, %s) $$,
    pg_temp.fx('fresh'), pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  format($$ values (%s::bigint), (%s) $$, pg_temp.fx('morning'), pg_temp.fx('evening')),
  'leaving out the Roll call being taken'
);

select pg_temp.act_as_owner();
alter table public.roll_calls disable trigger roll_call_lifecycle;
update public.roll_calls set started_at = now() - interval '2 days' where id = pg_temp.fx('fresh');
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

-- A Roll call taker never reads one scoped to a Location, yet sees every title used today: scope
-- 'suggested' to a Location so only the function shows it.
select pg_temp.act_as_owner();
update public.roll_calls set scope_kind = 'location', scope_label = 'Hall' where id = pg_temp.fx('suggested');
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';
select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_calls where id = pg_temp.fx('suggested')), 0::bigint,
  'fixture: the taker can''t read the Roll call scoped to a Location');
select pg_temp.assert_rows(
  format($$ select t from public.roll_call_titles_used_today() t where t in (%s, %s, %s) $$,
    pg_temp.fx('morning'), pg_temp.fx('evening'), pg_temp.fx('night')),
  format($$ values (%s::bigint), (%s) $$, pg_temp.fx('morning'), pg_temp.fx('evening')),
  'a Roll call taker gets every title used today'
);
