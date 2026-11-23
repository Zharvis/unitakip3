-- Memberships in History (see docs/CONTEXT.md, "Authorship"): joining and leaving a Group or Club
-- each leave one audit entry under group_members, with the acting user, the student, the Group or
-- Club and its kind. Memberships have no id: the entry's row id is the student's. A move is a
-- leave and a join, also when a Membership's Group is changed in place; a bulk change is one entry per student; cascades are logged as they happen.
-- Staff read the entries, a Student account can't.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Member'));
select pg_temp.remember('ben', pg_temp.create_student('Ben', 'Member'));
select pg_temp.remember('hall_a', pg_temp.create_group('Study hall A'));
select pg_temp.remember('hall_b', pg_temp.create_group('Study hall B'));
select pg_temp.remember('football', pg_temp.create_club('Football'));
select pg_temp.remember('chess', pg_temp.create_club('Chess'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset

-- The fixtures' own entries (if any) are not what this file looks at.
delete from public.audit_log where table_name = 'group_members';

-- The entries for a student so far, as (action, actor, old, new).
create function pg_temp.entries(p_student bigint)
returns table (action text, actor_id uuid, old_data jsonb, new_data jsonb)
language sql
as $$
  select action, actor_id, old_data, new_data from public.audit_log
  where table_name = 'group_members' and row_id = p_student
$$;

create function pg_temp.membership(p_student bigint, p_group bigint, p_kind text)
returns jsonb
language sql
as $$ select jsonb_build_object('student_id', p_student, 'group_id', p_group, 'group_kind', p_kind) $$;

-- ─────────────────────────────────────────────────────────────
-- Bulk join: staff put both students into a Group; one entry per student, with the actor.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as join_staff \gset
select public.set_student_group(pg_temp.fx_ids('ada', 'ben'), pg_temp.fx('hall_a'));

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'group_members' $$,
  format($$ values
    (%1$s::bigint, 'insert'::text, %3$L::uuid, null::jsonb, pg_temp.membership(%1$s, %4$s, 'group')),
    (%2$s::bigint, 'insert'::text, %3$L::uuid, null::jsonb, pg_temp.membership(%2$s, %4$s, 'group')) $$,
    pg_temp.fx('ada'), pg_temp.fx('ben'), :'join_staff', pg_temp.fx('hall_a')),
  'join: a bulk add writes one insert per student, row id = student, with actor, Group and kind'
);
delete from public.audit_log where table_name = 'group_members';

-- ─────────────────────────────────────────────────────────────
-- Move: Ada moves to another Group: a leave and a join, by the same person at the same time.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as move_staff \gset
select public.set_student_group(pg_temp.fx_ids('ada'), pg_temp.fx('hall_b'));

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select * from pg_temp.entries(%s)', pg_temp.fx('ada')),
  format($$ values
    ('delete'::text, %1$L::uuid, pg_temp.membership(%2$s, %3$s, 'group'), null::jsonb),
    ('insert'::text, %1$L::uuid, null::jsonb, pg_temp.membership(%2$s, %4$s, 'group')) $$,
    :'move_staff', pg_temp.fx('ada'), pg_temp.fx('hall_a'), pg_temp.fx('hall_b')),
  'move: leaving the old Group and joining the new one, each logged once with the actor'
);
select pg_temp.assert_eq(
  (select count(distinct changed_at) from public.audit_log where table_name = 'group_members'), 1::bigint,
  'move: the leave and the join share their time');
delete from public.audit_log where table_name = 'group_members';

-- ─────────────────────────────────────────────────────────────
-- Update: staff may also move a Membership by changing its Group in place. That is logged the
-- same way, as a leave of the old Group and a join of the new one, by the same person at the
-- same time; an update that changes nothing logs nothing.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as update_staff \gset
update public.group_members set group_id = pg_temp.fx('hall_a')
  where student_id = pg_temp.fx('ada') and group_id = pg_temp.fx('hall_b');
update public.group_members set group_id = group_id where student_id = pg_temp.fx('ada');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select * from pg_temp.entries(%s)', pg_temp.fx('ada')),
  format($$ values
    ('delete'::text, %1$L::uuid, pg_temp.membership(%2$s, %3$s, 'group'), null::jsonb),
    ('insert'::text, %1$L::uuid, null::jsonb, pg_temp.membership(%2$s, %4$s, 'group')) $$,
    :'update_staff', pg_temp.fx('ada'), pg_temp.fx('hall_b'), pg_temp.fx('hall_a')),
  'update: changing a Membership''s Group logs a leave of the old one and a join of the new one'
);
select pg_temp.assert_eq(
  (select count(distinct changed_at) from public.audit_log where table_name = 'group_members'), 1::bigint,
  'update: the leave and the join share their time');
delete from public.audit_log where table_name = 'group_members';

-- ─────────────────────────────────────────────────────────────
-- Clubs: joining and leaving are logged with kind 'club'.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as club_staff \gset
select public.set_student_clubs(pg_temp.fx('ada'), pg_temp.fx_ids('football', 'chess'));
select public.set_student_clubs(pg_temp.fx('ada'), pg_temp.fx_ids('chess'));

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select * from pg_temp.entries(%s)', pg_temp.fx('ada')),
  format($$ values
    ('insert'::text, %1$L::uuid, null::jsonb, pg_temp.membership(%2$s, %3$s, 'club')),
    ('insert'::text, %1$L::uuid, null::jsonb, pg_temp.membership(%2$s, %4$s, 'club')),
    ('delete'::text, %1$L::uuid, pg_temp.membership(%2$s, %3$s, 'club'), null::jsonb) $$,
    :'club_staff', pg_temp.fx('ada'), pg_temp.fx('football'), pg_temp.fx('chess')),
  'clubs: joining two Clubs and leaving one writes three entries with kind club'
);
delete from public.audit_log where table_name = 'group_members';

-- ─────────────────────────────────────────────────────────────
-- Cascades: deleting a Club logs each member leaving; deleting a Student logs each of their
-- Memberships ending. Both attributed to whoever deleted.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as club_admin \gset
delete from public.groups where id = pg_temp.fx('chess');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'group_members' $$,
  format($$ values (%1$s::bigint, 'delete'::text, %2$L::uuid, pg_temp.membership(%1$s, %3$s, 'club'), null::jsonb) $$,
    pg_temp.fx('ada'), :'club_admin', pg_temp.fx('chess')),
  'cascade: deleting a Club logs its member leaving, kind club, by the deleting user'
);
delete from public.audit_log where table_name = 'group_members';

select pg_temp.act_as_owner();
insert into public.group_members (group_id, student_id) values (pg_temp.fx('football'), pg_temp.fx('ben'));
delete from public.audit_log where table_name = 'group_members';

select pg_temp.act_as_admin() as student_admin \gset
delete from public.students where id = pg_temp.fx('ben');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'group_members' $$,
  format($$ values
    (%1$s::bigint, 'delete'::text, %2$L::uuid, pg_temp.membership(%1$s, %3$s, 'group'), null::jsonb),
    (%1$s::bigint, 'delete'::text, %2$L::uuid, pg_temp.membership(%1$s, %4$s, 'club'), null::jsonb) $$,
    pg_temp.fx('ben'), :'student_admin', pg_temp.fx('hall_a'), pg_temp.fx('football')),
  'cascade: deleting a Student logs each of their Memberships ending, by the deleting user'
);

-- Outside a user session the entry has no actor (History shows "System").
insert into public.group_members (group_id, student_id) values (pg_temp.fx('football'), pg_temp.fx('ada'));
select pg_temp.assert_rows(
  format($$ select actor_id from pg_temp.entries(%s) where new_data->>'group_id' = '%s' $$, pg_temp.fx('ada'), pg_temp.fx('football')),
  $$ values (null::uuid) $$,
  'system: a change outside a user session has no actor'
);

-- ─────────────────────────────────────────────────────────────
-- Staff read the entries; a Student account reads none.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert(
  (select count(*) from public.audit_log where table_name = 'group_members') > 0,
  'staff: read the Membership entries');

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq((select count(*) from public.audit_log where table_name = 'group_members'), 0::bigint,
  'student: reads no Membership entries');
