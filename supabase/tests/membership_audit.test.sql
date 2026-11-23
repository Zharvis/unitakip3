-- Memberships in History (see docs/CONTEXT.md, "Authorship"): joining and leaving a Group or Club
-- each leave one audit entry under group_members, with the acting user, the student, the Group or
-- Club and its kind. Memberships have no id: the entry's row id is the student's. A move is a
-- leave and a join; a bulk change is one entry per student; cascades are logged as they happen.
-- Staff read the entries, a Student account can't.

select pg_temp.create_student('Ada', 'Member') as ada \gset
select pg_temp.create_student('Ben', 'Member') as ben \gset
select pg_temp.create_group('Study hall A') as hall_a \gset
select pg_temp.create_group('Study hall B') as hall_b \gset
select pg_temp.create_club('Football') as football \gset
select pg_temp.create_club('Chess') as chess \gset
select pg_temp.create_student_account(:ada) as ada_user \gset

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
select public.set_student_group(array[:ada, :ben]::bigint[], :hall_a);

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'group_members' $$,
  format($$ values
    (%1$s::bigint, 'insert'::text, %3$L::uuid, null::jsonb, pg_temp.membership(%1$s, %4$s, 'group')),
    (%2$s::bigint, 'insert'::text, %3$L::uuid, null::jsonb, pg_temp.membership(%2$s, %4$s, 'group')) $$,
    :ada, :ben, :'join_staff', :hall_a),
  'join: a bulk add writes one insert per student, row id = student, with actor, Group and kind'
);
delete from public.audit_log where table_name = 'group_members';

-- ─────────────────────────────────────────────────────────────
-- Move: Ada moves to another Group: a leave and a join, by the same person at the same time.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as move_staff \gset
select public.set_student_group(array[:ada]::bigint[], :hall_b);

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select * from pg_temp.entries(%s)', :ada),
  format($$ values
    ('delete'::text, %1$L::uuid, pg_temp.membership(%2$s, %3$s, 'group'), null::jsonb),
    ('insert'::text, %1$L::uuid, null::jsonb, pg_temp.membership(%2$s, %4$s, 'group')) $$,
    :'move_staff', :ada, :hall_a, :hall_b),
  'move: leaving the old Group and joining the new one, each logged once with the actor'
);
select pg_temp.assert_eq(
  (select count(distinct changed_at) from public.audit_log where table_name = 'group_members'), 1::bigint,
  'move: the leave and the join share their time');
delete from public.audit_log where table_name = 'group_members';

-- ─────────────────────────────────────────────────────────────
-- Clubs: joining and leaving are logged with kind 'club'.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as club_staff \gset
select public.set_student_clubs(:ada, array[:football, :chess]::bigint[]);
select public.set_student_clubs(:ada, array[:chess]::bigint[]);

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format('select * from pg_temp.entries(%s)', :ada),
  format($$ values
    ('insert'::text, %1$L::uuid, null::jsonb, pg_temp.membership(%2$s, %3$s, 'club')),
    ('insert'::text, %1$L::uuid, null::jsonb, pg_temp.membership(%2$s, %4$s, 'club')),
    ('delete'::text, %1$L::uuid, pg_temp.membership(%2$s, %3$s, 'club'), null::jsonb) $$,
    :'club_staff', :ada, :football, :chess),
  'clubs: joining two Clubs and leaving one writes three entries with kind club'
);
delete from public.audit_log where table_name = 'group_members';

-- ─────────────────────────────────────────────────────────────
-- Cascades: deleting a Club logs each member leaving; deleting a Student logs each of their
-- Memberships ending. Both attributed to whoever deleted.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as club_admin \gset
delete from public.groups where id = :chess;

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'group_members' $$,
  format($$ values (%1$s::bigint, 'delete'::text, %2$L::uuid, pg_temp.membership(%1$s, %3$s, 'club'), null::jsonb) $$,
    :ada, :'club_admin', :chess),
  'cascade: deleting a Club logs its member leaving, kind club, by the deleting user'
);
delete from public.audit_log where table_name = 'group_members';

select pg_temp.act_as_owner();
insert into public.group_members (group_id, student_id) values (:football, :ben);
delete from public.audit_log where table_name = 'group_members';

select pg_temp.act_as_admin() as student_admin \gset
delete from public.students where id = :ben;

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  $$ select row_id, action, actor_id, old_data, new_data from public.audit_log where table_name = 'group_members' $$,
  format($$ values
    (%1$s::bigint, 'delete'::text, %2$L::uuid, pg_temp.membership(%1$s, %3$s, 'group'), null::jsonb),
    (%1$s::bigint, 'delete'::text, %2$L::uuid, pg_temp.membership(%1$s, %4$s, 'club'), null::jsonb) $$,
    :ben, :'student_admin', :hall_a, :football),
  'cascade: deleting a Student logs each of their Memberships ending, by the deleting user'
);

-- Outside a user session the entry has no actor (History shows "System").
insert into public.group_members (group_id, student_id) values (:football, :ada);
select pg_temp.assert_rows(
  format($$ select actor_id from pg_temp.entries(%s) where new_data->>'group_id' = '%s' $$, :ada, :football),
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
