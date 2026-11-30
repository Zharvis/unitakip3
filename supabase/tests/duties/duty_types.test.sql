-- Duties' managed list of Duty types (Spec #134, #147): staff read them, only admins
-- change them, and anon / pending / Student accounts see nothing and cannot write or call RPCs.
-- Every change is audited and attributed. Admins reorder the list via move_duty_type() and
-- retire/restore via retire_duty_type(). Each Duty type has a required, unique 1–4 character
-- uppercase alphanumeric short code across active and retired entries.

insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Kitchen cleanup'), 'KC', E'Wipe counters\nSweep floor', 1);
select pg_temp.remember('kitchen', (select max(id) from public.duty_types));
select pg_temp.remember('ada', pg_temp.create_student('Ada', 'Duty'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as student_account \gset

create function pg_temp.sees_duty_types() returns boolean language sql stable
as $$
  select exists (select 1 from public.duty_types where id = pg_temp.fx('kitchen'))
$$;

-- Anonymous users cannot read, write, or invoke RPCs.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select * from public.duty_types', 'anon cannot read duty_types', '42501');
select pg_temp.assert_raises($$ select public.move_duty_type(pg_temp.fx('kitchen'), true) $$,
  'anon cannot call move_duty_type', '42501');
select pg_temp.assert_raises($$ select public.retire_duty_type(pg_temp.fx('kitchen'), true) $$,
  'anon cannot call retire_duty_type', '42501');
select pg_temp.assert_raises($$ select public.duty_type_backfill_code('Kitchen', '{}') $$,
  'anon cannot call internal backfill helper', '42501');

-- Pending users see nothing and cannot write or invoke RPCs.
select pg_temp.act_as_pending();
select pg_temp.assert(not pg_temp.sees_duty_types(), 'pending user sees no duty_types');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values ('Hacked', 'HK') $$,
  'pending user cannot insert duty_types', '42501');
select pg_temp.assert_raises($$ select public.move_duty_type(pg_temp.fx('kitchen'), true) $$,
  'pending user cannot reorder duty_types', '42501');
select pg_temp.assert_raises($$ select public.retire_duty_type(pg_temp.fx('kitchen'), true) $$,
  'pending user cannot retire duty_types', '42501');

-- Unlinked student-role user sees nothing and cannot write.
select pg_temp.act_as_student_role();
select pg_temp.assert(not pg_temp.sees_duty_types(), 'unlinked student user sees no duty_types');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values ('Hacked', 'HK') $$,
  'unlinked student user cannot insert duty_types', '42501');

-- Linked active Student account sees nothing and cannot write or call RPCs.
select pg_temp.act_as(:'student_account');
select pg_temp.assert(not pg_temp.sees_duty_types(), 'linked Student account sees no duty_types');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values ('Hacked', 'HK') $$,
  'linked Student account cannot insert duty_types', '42501');
select pg_temp.assert_raises($$ select public.move_duty_type(pg_temp.fx('kitchen'), true) $$,
  'linked Student account cannot reorder duty_types', '42501');
select pg_temp.assert_raises($$ select public.retire_duty_type(pg_temp.fx('kitchen'), true) $$,
  'linked Student account cannot retire duty_types', '42501');

-- Non-admin Staff read duty_types but cannot insert, update, delete, reorder, or retire.
select pg_temp.act_as_staff();
select pg_temp.assert(pg_temp.sees_duty_types(), 'staff read duty_types');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values ('Hacked', 'HK') $$,
  'staff cannot insert duty_types', '42501');
update public.duty_types set name = 'Hacked', code = 'HK' where id = pg_temp.fx('kitchen');
delete from public.duty_types where id = pg_temp.fx('kitchen');
select pg_temp.assert(
  (select name from public.duty_types where id = pg_temp.fx('kitchen')) <> 'Hacked'
  and (select code from public.duty_types where id = pg_temp.fx('kitchen')) = 'KC',
  'staff cannot update or delete duty_types'
);
select pg_temp.assert_raises($$ select public.move_duty_type(pg_temp.fx('kitchen'), true) $$,
  'staff cannot reorder duty_types', '42501');
select pg_temp.assert_raises($$ select public.retire_duty_type(pg_temp.fx('kitchen'), true) $$,
  'staff cannot retire duty_types', '42501');
select pg_temp.assert_raises($$ select public.duty_type_backfill_code('Kitchen', '{}') $$,
  'authenticated staff cannot call internal backfill helper', '42501');

-- Admins add, edit (preserving line breaks), retire/restore via RPC, and delete; every change is audited.
select pg_temp.act_as_admin() as admin \gset
insert into public.duty_types (name, code, description, position)
  values (pg_temp.unique_name('Hallway care'), 'HC', E'Sweep hallway\nEmpty bins', 2);
select pg_temp.remember('hallway', (select max(id) from public.duty_types));

select pg_temp.assert_eq(
  (select description from public.duty_types where id = pg_temp.fx('hallway')),
  E'Sweep hallway\nEmpty bins',
  'description preserves line breaks'
);

update public.duty_types
  set name = pg_temp.unique_name('Hallway & stairs'), code = 'HS', description = null
  where id = pg_temp.fx('hallway');
select pg_temp.assert(
  (select description is null and code = 'HS' from public.duty_types where id = pg_temp.fx('hallway')),
  'admin can edit name, code, and clear description'
);

select pg_temp.assert_eq(
  public.retire_duty_type(pg_temp.fx('hallway'), true),
  jsonb_build_object('active_cleared', 0, 'draft_cleared', 0, 'affected_students', '[]'::jsonb),
  'retire_duty_type returns zero counts when unused'
);
select pg_temp.assert(
  (select retired_at is not null from public.duty_types where id = pg_temp.fx('hallway')),
  'retire_duty_type(true) sets retired_at'
);

-- A retired Duty type's code stays reserved (cannot collide with a newly added active Duty type).
select pg_temp.assert_raises(
  $$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Hallway shadow'), 'HS') $$,
  'duplicate code against a retired duty_type is refused',
  '23505'
);

-- Staff still see retired entries.
select pg_temp.act_as_staff();
select pg_temp.assert(
  (select retired_at is not null from public.duty_types where id = pg_temp.fx('hallway')),
  'staff can read retired duty_types'
);

select pg_temp.act_as(:'admin');
select pg_temp.assert_eq(
  public.retire_duty_type(pg_temp.fx('hallway'), false),
  jsonb_build_object('active_cleared', 0, 'draft_cleared', 0, 'affected_students', '[]'::jsonb),
  'retire_duty_type(false) restores and returns zero counts'
);
select pg_temp.assert(
  (select retired_at is null from public.duty_types where id = pg_temp.fx('hallway')),
  'retire_duty_type(false) clears retired_at'
);

select pg_temp.assert_raises($$ select public.retire_duty_type(-1, true) $$,
  'retire_duty_type rejects unknown id', '22023');

delete from public.duty_types where id = pg_temp.fx('hallway');
select pg_temp.assert(
  not exists (select 1 from public.duty_types where id = pg_temp.fx('hallway')),
  'admin deletes unused duty_type'
);

-- Validation constraints: blank name, >120 chars, blank/overlong description, case-insensitive trimmed uniqueness.
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values ('   ', 'BN') $$,
  'blank name is refused', '23514');
select pg_temp.assert_raises(format($$ insert into public.duty_types (name, code) values (%L, 'LN') $$, repeat('a', 121)),
  'name over 120 chars is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code, description) values (pg_temp.unique_name('Blank desc'), 'BD', E'  \n\t ') $$,
  'whitespace-only description is refused', '23514');
select pg_temp.assert_raises(format($$ insert into public.duty_types (name, code, description) values (pg_temp.unique_name('Long desc'), 'LD', %L) $$, repeat('b', 1001)),
  'description over 1000 chars is refused', '23514');

-- Case-insensitive trimmed name uniqueness.
select pg_temp.assert_raises(
  format($$ insert into public.duty_types (name, code) values (%L, 'DN') $$,
    '  ' || upper((select name from public.duty_types where id = pg_temp.fx('kitchen'))) || '  '),
  'duplicate name differing only by case and whitespace is refused', '23505');

-- Short code constraints: required, trimmed, uppercase, 1–4 Unicode letters/digits, unique across all rows.
select pg_temp.assert_raises($$ insert into public.duty_types (name) values (pg_temp.unique_name('No code')) $$,
  'null code is refused', '23502');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Empty code'), '') $$,
  'empty code is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Blank code'), '   ') $$,
  'whitespace-only code is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Lower code'), 'ab') $$,
  'lowercase code is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Mixed code'), 'Ab') $$,
  'mixed-case code is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Lower unicode'), 'çö') $$,
  'lowercase Unicode code is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Padded code'), ' AB ') $$,
  'untrimmed code is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Spaced code'), 'A B') $$,
  'code with internal space is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Hyphen code'), 'AB-1') $$,
  'code with punctuation is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Underscore code'), 'A_B') $$,
  'code with underscore is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Long code'), 'ABCDE') $$,
  'code over 4 chars is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Long unicode'), 'ÇÖÜŞĞ') $$,
  'Unicode code over 4 chars is refused', '23514');
select pg_temp.assert_raises($$ insert into public.duty_types (name, code) values (pg_temp.unique_name('Dup active code'), 'KC') $$,
  'duplicate code against an active duty_type is refused', '23505');

-- Valid Unicode letters and digits (1..4 uppercase) are accepted.
insert into public.duty_types (name, code, position) values
  (pg_temp.unique_name('One char'), 'A', 50),
  (pg_temp.unique_name('Alnum code'), 'Y1', 51),
  (pg_temp.unique_name('Turkish German'), 'ÇÖÜŞ', 52),
  (pg_temp.unique_name('More Turkish'), 'ĞİD3', 53);
select pg_temp.assert_eq(
  (select count(*) from public.duty_types where code in ('A', 'Y1', 'ÇÖÜŞ', 'ĞİD3')),
  4::bigint,
  '1-4 char uppercase ASCII, digit, and Unicode codes are accepted'
);

-- Audit log & authorship verification (including code changes in old_data/new_data).
select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select action, actor_id from public.audit_log
            where table_name = 'duty_types' and row_id = %s $$, pg_temp.fx('hallway')),
  format($$ values ('insert'::text, %1$L::uuid), ('update', %1$L::uuid), ('update', %1$L::uuid),
                   ('update', %1$L::uuid), ('delete', %1$L::uuid) $$, :'admin'),
  'every change to a duty_type is audited and attributed to the admin'
);
select pg_temp.assert_eq(
  (select (old_data ->> 'code') || '->' || (new_data ->> 'code')
   from public.audit_log
   where table_name = 'duty_types' and row_id = pg_temp.fx('hallway') and action = 'update'
   order by id asc limit 1),
  'HC->HS',
  'audit_log captures duty_types.code before and after an update'
);
select pg_temp.act_as(:'admin');
update public.duty_types set description = 'Updated note' where id = pg_temp.fx('kitchen');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select created_by from public.duty_types where id = pg_temp.fx('kitchen')) is null
  and (select updated_by from public.duty_types where id = pg_temp.fx('kitchen')) = :'admin'::uuid,
  true,
  'authorship is maintained by set_authorship trigger'
);

-- Deterministic collision-free backfill helper verification.
select pg_temp.assert_eq(public.duty_type_backfill_code('Kitchen cleanup', '{}'), 'KC',
  'backfill derives multi-word initials');
select pg_temp.assert_eq(public.duty_type_backfill_code('Çay Ocağı', '{}'), 'ÇO',
  'backfill handles Turkish Unicode initials');
select pg_temp.assert_eq(public.duty_type_backfill_code('Abdestlik', '{}'), 'AB',
  'backfill derives 2-char single-word prefix');
select pg_temp.assert_eq(public.duty_type_backfill_code('Ütü', '{}'), 'ÜT',
  'backfill handles German/Turkish single-word prefix');
select pg_temp.assert_eq(public.duty_type_backfill_code('One Two Three Four Five', '{}'), 'OTTF',
  'backfill caps initials at 4 chars');
select pg_temp.assert_eq(public.duty_type_backfill_code('---', '{}'), 'D',
  'backfill falls back to D for punctuation-only names');
select pg_temp.assert_eq(public.duty_type_backfill_code('Kitchen cleanup', array['kc']), 'KC2',
  'backfill appends numeric suffix on case-insensitive collision');
select pg_temp.assert_eq(public.duty_type_backfill_code('One Two Three Four', array['OTTF']), 'OTT2',
  'backfill truncates 4-char base to stay within 4 chars on collision');

-- Reordering: move_duty_type swaps with neighbour in (position, name, id) order, renumbers, no-ops at ends.
insert into public.duty_types (name, code, position) values (pg_temp.unique_name('Tea service'), 'TS', 1000);
select pg_temp.remember('tea', (select max(id) from public.duty_types));
insert into public.duty_types (name, code, position) values (pg_temp.unique_name('Trash duty'), 'TD', 1001);
select pg_temp.remember('trash', (select max(id) from public.duty_types));

select pg_temp.act_as(:'admin');
select pg_temp.assert_eq(public.move_duty_type(pg_temp.fx('trash'), false), false,
  'the last duty_type cannot move down');
select pg_temp.assert_eq(public.move_duty_type(pg_temp.fx('trash'), true), true,
  'moving trash up succeeds');
select pg_temp.assert(
  (select position from public.duty_types where id = pg_temp.fx('trash'))
    < (select position from public.duty_types where id = pg_temp.fx('tea')),
  'trash now precedes tea'
);
select pg_temp.assert_eq(
  public.move_duty_type(
    (select id from public.duty_types order by position, name, id limit 1),
    true
  ),
  false,
  'the first duty_type cannot move up'
);
select pg_temp.assert_raises($$ select public.move_duty_type(-1, true) $$,
  'moving an unknown duty_type fails', '22023');
