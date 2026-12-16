-- Mark weights stay with staff (docs/CONTEXT.md, "Mark weight"; ADR 0010; #193 story 33): a Roll
-- call taker reads the marks to mark with, but never their weights. No client selects
-- roll_call_marks.weight (column privileges, as for the Block snapshot); staff and admins read
-- the weights through roll_call_mark_weights(), which returns rows to staff only.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Weights'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as taker \gset
update public.profiles set roll_call_taker = true where id = :'taker';

select pg_temp.act_as(:'taker');
select pg_temp.assert_eq((select count(*) from public.roll_call_marks where key = 'present'), 1::bigint,
  'taker: reads the marks');
select pg_temp.assert_raises('select weight from public.roll_call_marks',
  'taker: cannot select a mark''s weight', '42501');
select pg_temp.assert_raises('select * from public.roll_call_marks',
  'taker: cannot select every column either', '42501');
select pg_temp.assert_eq((select count(*) from public.roll_call_mark_weights()), 0::bigint,
  'taker: no weights through the staff read');

select pg_temp.act_as_staff();
select pg_temp.assert_raises('select weight from public.roll_call_marks',
  'staff: not through the table either', '42501');
select pg_temp.assert_rows(
  $$ select w.weight from public.roll_call_mark_weights() w join public.roll_call_marks m using (id) where m.key in ('present', 'absent') $$,
  'select 0::smallint union all select 100::smallint', 'staff: read the weights');

select pg_temp.act_as_facility_admin();
select pg_temp.assert_eq((select w.weight from public.roll_call_mark_weights() w join public.roll_call_marks m using (id) where m.key = 'present'),
  100::smallint, 'admin: read the weights');
