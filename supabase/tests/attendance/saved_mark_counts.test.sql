-- saved_mark_counts(p_from, p_until), staff Home's read (modules/attendance/home-rates.ts): per
-- saved Roll call started in [p_from, p_until) and mark, unmarked as null, how many Cells have it,
-- with the Roll call's start. Open Roll calls and starts outside the window are left out. Only
-- staff get rows: a Roll call taker who reads a Roll call through RLS still gets none, and anon may
-- not call it. (That Home's rates come out as from the Cells themselves:
-- modules/attendance/home-rates.int.test.ts.)

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Counts'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Counts'));
select pg_temp.remember('cem', pg_temp.create_student('Cem', 'Counts'));
select pg_temp.remember('dan', pg_temp.create_student('Dan', 'Counts'));
select pg_temp.remember('title', pg_temp.create_roll_call_title('Counts'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';

-- Marks `p_marks` (student fixture name => mark key, null for unmarked) in Roll call `p_rc`.
create function pg_temp.mark_all(p_rc bigint, p_marks jsonb)
returns void
language sql
as $$
  update public.roll_call_students rcs set mark_id = pg_temp.mark(m.value)
  from jsonb_each_text(p_marks) m
  where rcs.roll_call_id = p_rc and rcs.student_id = pg_temp.fx(m.key);
$$;

select pg_temp.act_as_staff() as staff_user \gset
select pg_temp.remember('first', pg_temp.start_roll_call(pg_temp.fx('title'), pg_temp.fx_ids('ada', 'ben', 'cem', 'dan')));
select pg_temp.mark_all(pg_temp.fx('first'), '{"ada": "present", "ben": "absent", "cem": "present", "dan": null}');
select public.save_roll_call(pg_temp.fx('first'));
select pg_temp.remember('second', pg_temp.start_roll_call(pg_temp.fx('title'), pg_temp.fx_ids('ada', 'ben')));
select pg_temp.mark_all(pg_temp.fx('second'), '{"ada": "excused", "ben": "present"}');
select public.save_roll_call(pg_temp.fx('second'));
select pg_temp.remember('open', pg_temp.start_roll_call(pg_temp.fx('title'), pg_temp.fx_ids('ada')));
select pg_temp.mark_all(pg_temp.fx('open'), '{"ada": "absent"}');
select pg_temp.remember('before', pg_temp.start_roll_call(pg_temp.fx('title'), pg_temp.fx_ids('ada')));
select public.save_roll_call(pg_temp.fx('before'));
select pg_temp.remember('until', pg_temp.start_roll_call(pg_temp.fx('title'), pg_temp.fx_ids('ada')));
select public.save_roll_call(pg_temp.fx('until'));

select pg_temp.act_as(:'taker');
select pg_temp.remember('taken', pg_temp.start_roll_call(pg_temp.fx('title'), pg_temp.fx_ids('ada')));
select pg_temp.mark_all(pg_temp.fx('taken'), '{"ada": "present"}');
select public.save_roll_call(pg_temp.fx('taken'));

-- Into a window of its own in 2091, past the triggers that keep starts out of the future.
select pg_temp.act_as_owner();
set local session_replication_role = replica;
update public.roll_calls rc set started_at = v.at
from (values
  (pg_temp.fx('first'),  '2091-01-01 00:00:00+00'::timestamptz),
  (pg_temp.fx('second'), '2091-01-05 12:00:00+00'),
  (pg_temp.fx('open'),   '2091-01-03 12:00:00+00'),
  (pg_temp.fx('before'), '2090-12-31 23:59:59+00'),
  (pg_temp.fx('until'),  '2091-01-08 00:00:00+00'),
  (pg_temp.fx('taken'),  '2091-01-06 12:00:00+00')
) v(id, at)
where rc.id = v.id;
set local session_replication_role = origin;

select pg_temp.act_as(:'staff_user'::uuid);
select pg_temp.assert_rows(
  $$ select roll_call_id, started_at, mark_id, cells from public.saved_mark_counts('2091-01-01 00:00:00+00', '2091-01-08 00:00:00+00') $$,
  format($$ values
      (%1$s::bigint, '2091-01-01 00:00:00+00'::timestamptz, null::bigint, 1),
      (%1$s, '2091-01-01 00:00:00+00', %3$s, 2),
      (%1$s, '2091-01-01 00:00:00+00', %4$s, 1),
      (%2$s, '2091-01-05 12:00:00+00', %3$s, 1),
      (%2$s, '2091-01-05 12:00:00+00', %5$s, 1),
      (%6$s, '2091-01-06 12:00:00+00', %3$s, 1) $$,
    pg_temp.fx('first'), pg_temp.fx('second'), pg_temp.mark('present'), pg_temp.mark('absent'), pg_temp.mark('excused'), pg_temp.fx('taken')),
  'staff: per saved Roll call in [p_from, p_until) and mark, unmarked as null; open ones and starts outside left out'
);
select pg_temp.assert_eq(
  (select array_agg(roll_call_id order by ord) from public.saved_mark_counts('2091-01-01 00:00:00+00', '2091-01-08 00:00:00+00') with ordinality t(roll_call_id, started_at, mark_id, cells, ord)),
  array[pg_temp.fx('first'), pg_temp.fx('first'), pg_temp.fx('first'), pg_temp.fx('second'), pg_temp.fx('second'), pg_temp.fx('taken')],
  'staff: in a stable order (start, Roll call, mark), for paging'
);

select pg_temp.act_as_facility_admin();
select pg_temp.assert_eq((select sum(cells) from public.saved_mark_counts('2091-01-01 00:00:00+00', '2091-01-08 00:00:00+00')), 7::bigint,
  'admin: the same counts');

-- A taker reads only today's Roll calls: back to today with it.
select pg_temp.act_as_owner();
set local session_replication_role = replica;
update public.roll_calls set started_at = now() where id = pg_temp.fx('taken');
set local session_replication_role = origin;

select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_call_students where roll_call_id = pg_temp.fx('taken')), 1::bigint,
  'taker: reads the rows of the Roll call they just saved through RLS');
select pg_temp.assert_eq((select count(*) from public.saved_mark_counts(now() - interval '1 day', now() + interval '1 day')), 0::bigint,
  'taker: still no counts');

select pg_temp.act_as_pending();
select pg_temp.assert_eq((select count(*) from public.saved_mark_counts('2091-01-01 00:00:00+00', '2091-01-08 00:00:00+00')), 0::bigint,
  'pending: no counts');

select pg_temp.act_as_student_role();
select pg_temp.assert_eq((select count(*) from public.saved_mark_counts('2091-01-01 00:00:00+00', '2091-01-08 00:00:00+00')), 0::bigint,
  'student account: no counts');

select pg_temp.act_as_anon();
select pg_temp.assert_raises($$ select * from public.saved_mark_counts('2091-01-01 00:00:00+00', '2091-01-08 00:00:00+00') $$,
  'anon: cannot call saved_mark_counts()', '42501');
