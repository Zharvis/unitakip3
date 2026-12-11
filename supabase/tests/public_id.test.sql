-- Shared public_id foundation (ADR 0015): format, zero-bias Crockford Base32 alphabet,
-- privilege boundaries, collision-retry loop, exhaustion guard, immutability trigger, and
-- notification link rewriting.

-- 1. generate_public_id() generates valid 6-char lowercase Crockford Base32 strings (excluding i, l, o, u).
do $$
declare
  v_id text;
  v_seen text[] := '{}';
  i int;
begin
  for i in 1..200 loop
    v_id := public.generate_public_id();
    perform pg_temp.assert(v_id ~ '^[0-9a-hjkmnp-tv-z]{6}$', 'generated public_id matches lowercase Crockford Base32');
    perform pg_temp.assert(v_id !~ '[ilouA-Z]', 'generated public_id excludes i, l, o, u and uppercase');
    v_seen := array_append(v_seen, v_id);
  end loop;
  perform pg_temp.assert((select count(distinct x) from unnest(v_seen) x) > 190, 'generated public_ids vary randomly');
end $$;

-- 2. Privilege boundaries: anon cannot call generate_public_id(); authenticated cannot call trigger functions directly.
select pg_temp.act_as_anon();
select pg_temp.assert_raises('select public.generate_public_id()', 'anon cannot call generate_public_id', '42501');
select pg_temp.assert_raises('select public.assign_public_id()', 'anon cannot call assign_public_id', '42501');
select pg_temp.assert_raises('select public.prevent_public_id_update()', 'anon cannot call prevent_public_id_update', '42501');
select pg_temp.assert_raises($$ select public.rewrite_entity_notification_links('/attendance', 'public.roll_calls') $$,
  'anon cannot call rewrite_entity_notification_links', '42501');

select pg_temp.act_as_staff();
select pg_temp.assert_raises('select public.assign_public_id()', 'authenticated cannot call assign_public_id', '42501');
select pg_temp.assert_raises('select public.prevent_public_id_update()', 'authenticated cannot call prevent_public_id_update', '42501');
select pg_temp.assert_raises($$ select public.rewrite_entity_notification_links('/attendance', 'public.roll_calls') $$,
  'authenticated cannot call rewrite_entity_notification_links', '42501');

-- 3. Trigger behavior: auto-generation, explicit override, immutability, collision retry, and exhaustion.
select pg_temp.act_as_owner();

create temp table public_id_probe (
  id int primary key,
  public_id text not null unique check (public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$'),
  label text not null default 'initial'
);

create trigger probe_assign_public_id
  before insert on pg_temp.public_id_probe
  for each row execute function public.assign_public_id();

create trigger probe_prevent_public_id_update
  before update on pg_temp.public_id_probe
  for each row execute function public.prevent_public_id_update();

insert into pg_temp.public_id_probe (id, public_id) values (1, 'aaaaaa');
insert into pg_temp.public_id_probe (id) values (2);

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' and public_id <> 'aaaaaa' from pg_temp.public_id_probe where id = 2),
  'assign_public_id populates a valid public_id when omitted'
);

-- Updating non-public_id columns succeeds; updating public_id is rejected.
update pg_temp.public_id_probe set label = 'updated' where id = 1;
select pg_temp.assert_eq((select label from pg_temp.public_id_probe where id = 1), 'updated',
  'updating other columns succeeds with immutability trigger');

select pg_temp.assert_raises(
  $$ update pg_temp.public_id_probe set public_id = 'cccccc' where id = 1 $$,
  'updating public_id is rejected by prevent_public_id_update', '23514'
);
select pg_temp.assert_raises(
  $$ update pg_temp.public_id_probe set public_id = null where id = 1 $$,
  'clearing public_id is rejected by prevent_public_id_update', '23514'
);

-- 4. public.students public_id: backfill, auto-generation, constraints, immutability, grants, and link rewriting.
select pg_temp.assert(
  (select count(*) > 0 and bool_and(public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$') and count(*) = count(distinct public_id)
   from public.students),
  'existing students have unique, valid public_ids'
);

select pg_temp.act_as_admin();
insert into public.students (first_name, last_name) values ('Ada', 'PublicId')
  returning pg_temp.remember('stu_auto', id);
insert into public.students (first_name, last_name, public_id) values ('Ben', 'PublicId', 's7x2m8')
  returning pg_temp.remember('stu_explicit', id);

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.students where id = pg_temp.fx('stu_auto')),
  'students insert auto-populates a valid public_id'
);
select pg_temp.assert_eq(
  (select public_id from public.students where id = pg_temp.fx('stu_explicit')), 's7x2m8',
  'students insert preserves valid explicit public_id'
);
select pg_temp.assert_raises(
  $$ insert into public.students (first_name, last_name, public_id) values ('Bad', 'Upper', 'S7X2M8') $$,
  'students uppercase public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.students (first_name, last_name, public_id) values ('Bad', 'Char', 'i12345') $$,
  'students disallowed char in public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.students (first_name, last_name, public_id) values ('Bad', 'Short', 'abc12') $$,
  'students short public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.students (first_name, last_name, public_id) values ('Dup', 'Id', 's7x2m8') $$,
  'students duplicate public_id fails UNIQUE constraint', '23505'
);

-- Updating other columns succeeds; updating students.public_id is rejected.
select pg_temp.act_as_staff();
update public.students set notes = 'Updated note' where id = pg_temp.fx('stu_auto');
select pg_temp.assert_eq(
  public.student_notes(pg_temp.fx('stu_auto')), 'Updated note',
  'updating other student columns succeeds with immutability trigger'
);
select pg_temp.assert_raises(
  format($$ update public.students set public_id = 'm8n7p6' where id = %s $$, pg_temp.fx('stu_auto')),
  'updating students.public_id is rejected', '23514'
);

-- Column-level SELECT grant on public_id: staff and linked student account can select it; anon cannot.
select pg_temp.assert_eq(
  (select public_id from public.students where id = pg_temp.fx('stu_explicit')), 's7x2m8',
  'staff can select students.public_id'
);
select pg_temp.act_as_owner();
select pg_temp.create_student_account(pg_temp.fx('stu_explicit')) as stu_account \gset
select pg_temp.act_as(:'stu_account');
select pg_temp.assert_eq(
  (select public_id from public.students where id = pg_temp.fx('stu_explicit')), 's7x2m8',
  'linked student account can select their own students.public_id'
);
select pg_temp.act_as_anon();
select pg_temp.assert_raises(
  'select public_id from public.students',
  'anon cannot select students.public_id', '42501'
);

-- Notification and scheduled_notification link rewriting for /students/<id> and /attendance/students/<id>.
select pg_temp.act_as_owner();
do $$
declare
  v_stu_id   bigint := pg_temp.fx('stu_auto');
  v_stu_pub  text := (select public_id from public.students where id = v_stu_id);
  v_staff    uuid := pg_temp.create_user('staff');
  v_n1       bigint;
  v_n2       bigint;
  v_n3       bigint;
  v_n4       bigint;
  v_n5       bigint;
  v_n6       bigint;
  v_s1       bigint;
  v_s2       bigint;
  v_s3       bigint;
begin
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/students/' || v_stu_id) returning id into v_n1;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/students/' || v_stu_id || '?tab=schedules#pending-submission') returning id into v_n2;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/students/' || v_stu_id || '/plan') returning id into v_n3;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'attendance', 'test', '/attendance/students/' || v_stu_id || '?from=2026-01-01&to=2026-01-31') returning id into v_n4;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/students/999999999') returning id into v_n5;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'core', 'test', '/students') returning id into v_n6;

  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('schedules', 'test', 'user', v_staff, '/students/' || v_stu_id || '?tab=schedules', now()) returning id into v_s1;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('attendance', 'test', 'user', v_staff, '/attendance/students/' || v_stu_id, now()) returning id into v_s2;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('attendance', 'test', 'user', v_staff, '/attendance/students/999999999', now()) returning id into v_s3;

  perform public.rewrite_entity_notification_links('/students', 'public.students');
  perform public.rewrite_entity_notification_links('/attendance/students', 'public.students');

  perform pg_temp.assert_eq((select link from public.notifications where id = v_n1),
    '/students/' || v_stu_pub, 'rewrites exact /students/<id> notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n2),
    '/students/' || v_stu_pub || '?tab=schedules#pending-submission', 'preserves query and hash on /students/<id>');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n3),
    '/students/' || v_stu_pub || '/plan', 'preserves subpath on /students/<id>/plan');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n4),
    '/attendance/students/' || v_stu_pub || '?from=2026-01-01&to=2026-01-31', 'rewrites /attendance/students/<id> preserving query');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n5),
    '/students/999999999', 'leaves missing target /students/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n6),
    '/students', 'leaves /students untouched');

  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s1),
    '/students/' || v_stu_pub || '?tab=schedules', 'rewrites scheduled_notifications /students/<id>');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s2),
    '/attendance/students/' || v_stu_pub, 'rewrites scheduled_notifications /attendance/students/<id>');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s3),
    '/attendance/students/999999999', 'leaves scheduled_notifications missing target untouched');
end $$;

-- 5. public.groups public_id: backfill (Groups and Clubs), auto-generation, constraints, immutability, and link rewriting.
select pg_temp.assert(
  (select count(*) > 0 and bool_and(public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$') and count(*) = count(distinct public_id)
   from public.groups),
  'existing groups and clubs have unique, valid public_ids'
);

select pg_temp.act_as_admin();
insert into public.groups (name, kind) values ('Group Auto PublicId', 'group')
  returning pg_temp.remember('grp_auto', id);
insert into public.groups (name, kind, public_id) values ('Club Auto PublicId', 'club', 'c7x2m8')
  returning pg_temp.remember('club_explicit', id);
insert into public.groups (name, kind) values ('Club Auto Generated', 'club')
  returning pg_temp.remember('club_auto', id);

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.groups where id = pg_temp.fx('grp_auto')),
  'groups insert auto-populates a valid public_id for a Group'
);
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.groups where id = pg_temp.fx('club_auto')),
  'groups insert auto-populates a valid public_id for a Club'
);
select pg_temp.assert_eq(
  (select public_id from public.groups where id = pg_temp.fx('club_explicit')), 'c7x2m8',
  'groups insert preserves valid explicit public_id'
);
select pg_temp.assert_raises(
  $$ insert into public.groups (name, kind, public_id) values ('Bad Upper', 'group', 'C7X2M8') $$,
  'groups uppercase public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.groups (name, kind, public_id) values ('Bad Char', 'club', 'u12345') $$,
  'groups disallowed char in public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.groups (name, kind, public_id) values ('Bad Short', 'group', 'abc12') $$,
  'groups short public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.groups (name, kind, public_id) values ('Dup Id', 'group', 'c7x2m8') $$,
  'groups duplicate public_id fails UNIQUE constraint', '23505'
);

-- Updating other columns succeeds; updating groups.public_id is rejected.
update public.groups set description = 'Updated desc' where id = pg_temp.fx('grp_auto');
select pg_temp.assert_eq(
  (select description from public.groups where id = pg_temp.fx('grp_auto')), 'Updated desc',
  'updating other group columns succeeds with immutability trigger'
);
select pg_temp.assert_raises(
  format($$ update public.groups set public_id = 'm8n7p6' where id = %s $$, pg_temp.fx('grp_auto')),
  'updating groups.public_id is rejected', '23514'
);

-- Notification and scheduled_notification link rewriting for /groups/<id> and /clubs/<id>.
select pg_temp.act_as_owner();
do $$
declare
  v_grp_id   bigint := pg_temp.fx('grp_auto');
  v_grp_pub  text := (select public_id from public.groups where id = v_grp_id);
  v_club_id  bigint := pg_temp.fx('club_auto');
  v_club_pub text := (select public_id from public.groups where id = v_club_id);
  v_staff    uuid := pg_temp.create_user('staff');
  v_n1       bigint;
  v_n2       bigint;
  v_n3       bigint;
  v_n4       bigint;
  v_n5       bigint;
  v_s1       bigint;
  v_s2       bigint;
begin
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'core', 'test', '/groups/' || v_grp_id) returning id into v_n1;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/groups/' || v_grp_id || '/plan') returning id into v_n2;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/clubs/' || v_club_id || '/plan?foo=bar') returning id into v_n3;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'core', 'test', '/groups/999999999') returning id into v_n4;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'core', 'test', '/groups') returning id into v_n5;

  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('core', 'test', 'user', v_staff, '/groups/' || v_grp_id, now()) returning id into v_s1;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('schedules', 'test', 'user', v_staff, '/clubs/' || v_club_id || '/plan', now()) returning id into v_s2;

  perform public.rewrite_entity_notification_links('/groups', 'public.groups');
  perform public.rewrite_entity_notification_links('/clubs', 'public.groups');

  perform pg_temp.assert_eq((select link from public.notifications where id = v_n1),
    '/groups/' || v_grp_pub, 'rewrites exact /groups/<id> notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n2),
    '/groups/' || v_grp_pub || '/plan', 'preserves subpath on /groups/<id>/plan');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n3),
    '/clubs/' || v_club_pub || '/plan?foo=bar', 'rewrites /clubs/<id>/plan preserving query');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n4),
    '/groups/999999999', 'leaves missing target /groups/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n5),
    '/groups', 'leaves /groups untouched');

  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s1),
    '/groups/' || v_grp_pub, 'rewrites scheduled_notifications /groups/<id>');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s2),
    '/clubs/' || v_club_pub || '/plan', 'rewrites scheduled_notifications /clubs/<id>/plan');
end $$;

-- 6. public.uni_plan_submissions public_id: RPC auto-generation, direct insert, constraints, immutability, and link rewriting.
select pg_temp.assert(
  (select count(*) = count(distinct public_id)
      and not exists (
        select 1 from public.uni_plan_submissions
        where public_id is null or public_id !~ '^[0-9a-hjkmnp-tv-z]{6}$'
      )
   from public.uni_plan_submissions),
  'any existing uni_plan_submissions have unique, valid public_ids'
);

select pg_temp.act_as_owner();
select pg_temp.remember('sub_stu_1', pg_temp.create_student('Uni', 'SubOne'));
select pg_temp.remember('sub_stu_2', pg_temp.create_student('Uni', 'SubTwo'));
select pg_temp.create_student_account(pg_temp.fx('sub_stu_1')) as sub_account_1 \gset

select pg_temp.act_as(:'sub_account_1');
select pg_temp.remember('sub_rpc_1', public.submit_uni_plan(
  '[{"weekday": 1, "start_time": "09:00", "end_time": "10:00", "title": "Math"}]'::jsonb
));
select pg_temp.remember('sub_rpc_2', public.submit_uni_plan('[]'::jsonb));

select pg_temp.act_as_owner();
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_1')),
  'submit_uni_plan auto-populates a valid public_id'
);
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$'
      and public_id <> (select public_id from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_1'))
   from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_2')),
  'submit_uni_plan assigns distinct public_ids across submissions'
);

insert into public.uni_plan_submissions (student_id, status, reviewed_at, public_id)
values (pg_temp.fx('sub_stu_2'), 'confirmed', now(), 'v7x2m8')
  returning pg_temp.remember('sub_explicit', id);
insert into public.uni_plan_submissions (student_id, status)
values (pg_temp.fx('sub_stu_2'), 'pending')
  returning pg_temp.remember('sub_direct_auto', id);

select pg_temp.assert_eq(
  (select public_id from public.uni_plan_submissions where id = pg_temp.fx('sub_explicit')), 'v7x2m8',
  'uni_plan_submissions insert preserves valid explicit public_id'
);
select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.uni_plan_submissions where id = pg_temp.fx('sub_direct_auto')),
  'uni_plan_submissions direct insert auto-populates a valid public_id'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, public_id) values (%s, 'withdrawn', 'V7X2M8') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions uppercase public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, public_id) values (%s, 'withdrawn', 'u12345') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions disallowed char in public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, public_id) values (%s, 'withdrawn', 'abc12') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions short public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  format($$ insert into public.uni_plan_submissions (student_id, status, public_id) values (%s, 'withdrawn', 'v7x2m8') $$, pg_temp.fx('sub_stu_2')),
  'uni_plan_submissions duplicate public_id fails UNIQUE constraint', '23505'
);

-- Confirming/updating other columns succeeds; updating uni_plan_submissions.public_id is rejected.
select pg_temp.act_as_staff();
select public.confirm_uni_plan_submission(pg_temp.fx('sub_rpc_2'));
select pg_temp.assert_eq(
  (select status::text from public.uni_plan_submissions where id = pg_temp.fx('sub_rpc_2')), 'confirmed',
  'confirming submission succeeds with immutability trigger'
);
select pg_temp.act_as_owner();
select pg_temp.assert_raises(
  format($$ update public.uni_plan_submissions set public_id = 'm8n7p6' where id = %s $$, pg_temp.fx('sub_rpc_2')),
  'updating uni_plan_submissions.public_id is rejected', '23514'
);

-- Notification and scheduled_notification link rewriting for /submissions/<id>.
do $$
declare
  v_sub_id   bigint := pg_temp.fx('sub_rpc_1');
  v_sub_pub  text := (select public_id from public.uni_plan_submissions where id = v_sub_id);
  v_staff    uuid := pg_temp.create_user('staff');
  v_n1       bigint;
  v_n2       bigint;
  v_n3       bigint;
  v_n4       bigint;
  v_s1       bigint;
  v_s2       bigint;
begin
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions/' || v_sub_id) returning id into v_n1;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions/' || v_sub_id || '?from=inbox#top') returning id into v_n2;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions/999999999') returning id into v_n3;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'schedules', 'test', '/submissions') returning id into v_n4;

  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('schedules', 'test', 'user', v_staff, '/submissions/' || v_sub_id, now()) returning id into v_s1;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('schedules', 'test', 'user', v_staff, '/submissions/999999999', now()) returning id into v_s2;

  perform public.rewrite_entity_notification_links('/submissions', 'public.uni_plan_submissions');

  perform pg_temp.assert_eq((select link from public.notifications where id = v_n1),
    '/submissions/' || v_sub_pub, 'rewrites exact /submissions/<id> notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n2),
    '/submissions/' || v_sub_pub || '?from=inbox#top', 'preserves query and hash on /submissions/<id>');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n3),
    '/submissions/999999999', 'leaves missing target /submissions/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n4),
    '/submissions', 'leaves /submissions untouched');

  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s1),
    '/submissions/' || v_sub_pub, 'rewrites scheduled_notifications /submissions/<id>');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s2),
    '/submissions/999999999', 'leaves scheduled_notifications missing target untouched');
end $$;

-- 7. public.duty_plans public_id: backfill, draft/past-round/publish/edit RPCs, direct insert, constraints, immutability, and link rewriting.
select pg_temp.assert(
  (select count(*) > 0 and bool_and(public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$') and count(*) = count(distinct public_id)
   from public.duty_plans),
  'existing duty_plans have unique, valid public_ids'
);

-- Clear seeded duty_plans inside this rolled-back transaction so singleton draft/active slots start empty.
select pg_temp.act_as_service_role();
delete from public.duty_plans;
select pg_temp.act_as_owner();

insert into public.duty_types (name, code, position)
  values (pg_temp.unique_name('Duty PublicId'), 'DPID', 1)
  returning pg_temp.remember('dp_type', id);
select pg_temp.remember('dp_stu', pg_temp.create_student('Duty', 'PublicId'));

select pg_temp.act_as_staff() as dp_staff \gset
select pg_temp.remember('dp_draft_1', public.create_duty_plan_draft(null, 'Draft PublicId'));

select pg_temp.assert(
  (select public_id ~ '^[0-9a-hjkmnp-tv-z]{6}$' from public.duty_plans where id = pg_temp.fx('dp_draft_1')),
  'create_duty_plan_draft auto-populates a valid public_id'
);

insert into public.duty_assignments (duty_plan_id, duty_type_id, student_id)
values (pg_temp.fx('dp_draft_1'), pg_temp.fx('dp_type'), pg_temp.fx('dp_stu'));

do $$
declare
  v_draft_pub text := (select public_id from public.duty_plans where id = pg_temp.fx('dp_draft_1'));
  v_past_id   bigint;
  v_past_pub  text;
  v_updated   timestamptz;
begin
  perform public.publish_duty_plan_draft();
  perform pg_temp.assert_eq(
    (select public_id from public.duty_plans where id = pg_temp.fx('dp_draft_1')),
    v_draft_pub,
    'publish_duty_plan_draft preserves public_id'
  );

  v_past_id := public.record_duty_plan_past_round(
    'Past Round PublicId',
    now() - interval '7 days',
    jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('dp_stu'), 'duty_type_id', pg_temp.fx('dp_type')))
  );
  perform pg_temp.remember('dp_past', v_past_id);
  v_past_pub := (select public_id from public.duty_plans where id = v_past_id);
  perform pg_temp.assert(
    v_past_pub ~ '^[0-9a-hjkmnp-tv-z]{6}$' and v_past_pub <> v_draft_pub,
    'record_duty_plan_past_round auto-populates a valid, distinct public_id'
  );

  select updated_at into v_updated from public.duty_plans where id = v_past_id;
  perform public.edit_published_duty_plan(
    v_past_id,
    v_updated,
    'Past Round Edited',
    now() - interval '8 days',
    jsonb_build_array(jsonb_build_object('student_id', pg_temp.fx('dp_stu'), 'duty_type_id', pg_temp.fx('dp_type')))
  );
  perform pg_temp.assert_eq(
    (select public_id from public.duty_plans where id = v_past_id),
    v_past_pub,
    'edit_published_duty_plan preserves public_id'
  );
end $$;

-- Direct draft insert: preserves explicit valid public_id, rejects invalid/duplicate, and prevents update.
select pg_temp.act_as_owner();
insert into public.duty_plans (status, title, public_id)
values ('draft', 'Explicit Draft', 'd7x2m8')
  returning pg_temp.remember('dp_explicit', id);

select pg_temp.assert_eq(
  (select public_id from public.duty_plans where id = pg_temp.fx('dp_explicit')), 'd7x2m8',
  'duty_plans direct insert preserves valid explicit public_id'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (status, title, public_id) values ('draft', 'Bad Upper', 'D7X2M8') $$,
  'duty_plans uppercase public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (status, title, public_id) values ('draft', 'Bad Char', 'i12345') $$,
  'duty_plans disallowed char in public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (status, title, public_id) values ('draft', 'Bad Short', 'abc12') $$,
  'duty_plans short public_id fails CHECK constraint', '23514'
);
select pg_temp.assert_raises(
  $$ insert into public.duty_plans (status, title, public_id) values ('draft', 'Dup Id', 'd7x2m8') $$,
  'duty_plans duplicate public_id fails UNIQUE constraint', '23505'
);

-- Updating other draft columns succeeds; updating duty_plans.public_id is rejected.
select pg_temp.act_as(:'dp_staff');
update public.duty_plans set title = 'Updated Draft' where id = pg_temp.fx('dp_explicit');
select pg_temp.assert_eq(
  (select title from public.duty_plans where id = pg_temp.fx('dp_explicit')), 'Updated Draft',
  'updating other duty_plans columns succeeds with immutability trigger'
);
select pg_temp.assert_raises(
  format($$ update public.duty_plans set public_id = 'm8n7p6' where id = %s $$, pg_temp.fx('dp_explicit')),
  'updating duty_plans.public_id is rejected', '23514'
);

-- Notification and scheduled_notification link rewriting for /duties/<id>.
select pg_temp.act_as_owner();
do $$
declare
  v_plan_id  bigint := pg_temp.fx('dp_past');
  v_plan_pub text := (select public_id from public.duty_plans where id = v_plan_id);
  v_staff    uuid := pg_temp.create_user('staff');
  v_n1       bigint;
  v_n2       bigint;
  v_n3       bigint;
  v_n4       bigint;
  v_n5       bigint;
  v_s1       bigint;
  v_s2       bigint;
begin
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/' || v_plan_id) returning id into v_n1;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/' || v_plan_id || '/edit?tab=1#top') returning id into v_n2;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/999999999') returning id into v_n3;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/archive') returning id into v_n4;
  insert into public.notifications (user_id, module, kind, link)
  values (v_staff, 'duties', 'test', '/duties/draft') returning id into v_n5;

  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('duties', 'test', 'user', v_staff, '/duties/' || v_plan_id || '/edit', now()) returning id into v_s1;
  insert into public.scheduled_notifications (module, kind, audience_type, audience_user_id, link, send_at)
  values ('duties', 'test', 'user', v_staff, '/duties/999999999', now()) returning id into v_s2;

  perform public.rewrite_entity_notification_links('/duties', 'public.duty_plans');

  perform pg_temp.assert_eq((select link from public.notifications where id = v_n1),
    '/duties/' || v_plan_pub, 'rewrites exact /duties/<id> notification link');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n2),
    '/duties/' || v_plan_pub || '/edit?tab=1#top', 'preserves subpath, query, and hash on /duties/<id>/edit');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n3),
    '/duties/999999999', 'leaves missing target /duties/<id> untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n4),
    '/duties/archive', 'leaves /duties/archive untouched');
  perform pg_temp.assert_eq((select link from public.notifications where id = v_n5),
    '/duties/draft', 'leaves /duties/draft untouched');

  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s1),
    '/duties/' || v_plan_pub || '/edit', 'rewrites scheduled_notifications /duties/<id>/edit');
  perform pg_temp.assert_eq((select link from public.scheduled_notifications where id = v_s2),
    '/duties/999999999', 'leaves scheduled_notifications missing target untouched');
end $$;

-- Collision retry: stub generate_public_id() in this rolled-back transaction to collide twice then yield 'bbbbbb'.
create or replace function public.generate_public_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_step int := coalesce(nullif(current_setting('test.gen_step', true), '')::int, 0) + 1;
begin
  perform set_config('test.gen_step', v_step::text, true);
  if current_setting('test.gen_mode', true) = 'exhaust' then
    return 'aaaaaa';
  end if;
  if v_step <= 2 then
    return 'aaaaaa';
  end if;
  return 'bbbbbb';
end;
$$;

select set_config('test.gen_step', '0', true);
select set_config('test.gen_mode', 'retry', true);
insert into pg_temp.public_id_probe (id) values (3);
select pg_temp.assert_eq((select public_id from pg_temp.public_id_probe where id = 3), 'bbbbbb',
  'assign_public_id retries on collision until unique');
select pg_temp.assert_eq(current_setting('test.gen_step', true), '3',
  'assign_public_id consumed 2 colliding attempts before succeeding on the 3rd');

-- Exhaustion after 20 collisions raises an error.
select set_config('test.gen_mode', 'exhaust', true);
select pg_temp.assert_raises(
  $$ insert into pg_temp.public_id_probe (id) values (4) $$,
  'assign_public_id raises when 20 attempts all collide', '23505'
);
