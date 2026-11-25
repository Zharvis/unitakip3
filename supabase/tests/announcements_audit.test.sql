-- Core Announcements in History (#126, ADR 0006):
-- Creating, editing, and removing an Announcement (including Group/Club ON DELETE CASCADE) each
-- append one entry to public.audit_log under table_name = 'announcements', skipping bookkeeping-only
-- updates and preserving group_kind and group_name for Group/Club Announcements. Expiring past
-- show_until (and settling expired Notifications) writes no audit_log delete entry.

select pg_temp.remember('ada', pg_temp.create_student('Ada', 'AnnAudit'));
select pg_temp.create_student_account(pg_temp.fx('ada')) as ada_user \gset
select pg_temp.remember('hall_a', pg_temp.create_group('Study hall A', pg_temp.fx_ids('ada')));
select pg_temp.remember('robotics', pg_temp.create_club('Robotics', pg_temp.fx_ids('ada')));
select pg_temp.remember('chess', pg_temp.create_club('Chess', pg_temp.fx_ids('ada')));
select name as hall_a_name from public.groups where id = pg_temp.fx('hall_a') \gset
select name as robotics_name from public.groups where id = pg_temp.fx('robotics') \gset
select name as chess_name from public.groups where id = pg_temp.fx('chess') \gset

delete from public.audit_log where table_name = 'announcements';

create function pg_temp.ann_entries(p_id bigint)
returns table (action text, actor_id uuid, actor_email text, old_data jsonb, new_data jsonb)
language sql
as $$
  select action, actor_id, actor_email, old_data, new_data
  from public.audit_log
  where table_name = 'announcements' and row_id = p_id
  order by id
$$;

-- ─────────────────────────────────────────────────────────────
-- 1. INSERT: everyone (indefinite), all_students (with show_until), Group, and Club.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as creator \gset
select email as creator_email from public.profiles where id = :'creator' \gset

insert into public.announcements (title, body, audience_type)
  values ('Quiet hours', 'Starts at 22:00.', 'everyone')
  returning pg_temp.remember('ann_everyone', id);

insert into public.announcements (title, body, audience_type, show_until)
  values ('Dinner moved', 'Tonight at 19:00.', 'all_students', ((now() at time zone 'Europe/Berlin')::date + 2))
  returning pg_temp.remember('ann_students', id);

insert into public.announcements (title, body, audience_type, group_id)
  values ('Hall meeting', 'Room 3.', 'group', pg_temp.fx('hall_a'))
  returning pg_temp.remember('ann_group', id);

insert into public.announcements (title, body, audience_type, group_id)
  values ('Soldering lab', 'Bring kits.', 'group', pg_temp.fx('robotics'))
  returning pg_temp.remember('ann_club', id);

insert into public.announcements (title, body, audience_type, group_id)
  values ('Chess night', 'Tables ready.', 'group', pg_temp.fx('chess'))
  returning pg_temp.remember('ann_chess', id);

select pg_temp.act_as_owner();

select pg_temp.assert_rows(
  format('select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s)', pg_temp.fx('ann_everyone')),
  format($$ values (
    'insert'::text,
    %1$L::uuid,
    %2$L::text,
    null::jsonb,
    jsonb_build_object(
      'title', 'Quiet hours',
      'body', 'Starts at 22:00.',
      'audience_type', 'everyone',
      'group_id', null,
      'show_until', null
    )
  ) $$, :'creator', :'creator_email'),
  'insert: everyone announcement logs snapshot without group_kind/group_name and with actor'
);

select pg_temp.assert_rows(
  format('select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s)', pg_temp.fx('ann_students')),
  format($$ values (
    'insert'::text,
    %1$L::uuid,
    %2$L::text,
    null::jsonb,
    jsonb_build_object(
      'title', 'Dinner moved',
      'body', 'Tonight at 19:00.',
      'audience_type', 'all_students',
      'group_id', null,
      'show_until', ((now() at time zone 'Europe/Berlin')::date + 2)
    )
  ) $$, :'creator', :'creator_email'),
  'insert: dated announcement records show_until in snapshot'
);

select pg_temp.assert_rows(
  format('select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s)', pg_temp.fx('ann_group')),
  format($$ values (
    'insert'::text,
    %1$L::uuid,
    %2$L::text,
    null::jsonb,
    jsonb_build_object(
      'title', 'Hall meeting',
      'body', 'Room 3.',
      'audience_type', 'group',
      'group_id', %3$s,
      'show_until', null,
      'group_kind', 'group',
      'group_name', %4$L
    )
  ) $$, :'creator', :'creator_email', pg_temp.fx('hall_a'), :'hall_a_name'),
  'insert: group announcement includes group_kind and group_name in snapshot'
);

select pg_temp.assert_rows(
  format('select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s)', pg_temp.fx('ann_club')),
  format($$ values (
    'insert'::text,
    %1$L::uuid,
    %2$L::text,
    null::jsonb,
    jsonb_build_object(
      'title', 'Soldering lab',
      'body', 'Bring kits.',
      'audience_type', 'group',
      'group_id', %3$s,
      'show_until', null,
      'group_kind', 'club',
      'group_name', %4$L
    )
  ) $$, :'creator', :'creator_email', pg_temp.fx('robotics'), :'robotics_name'),
  'insert: club announcement includes group_kind=club and group_name in snapshot'
);

-- ─────────────────────────────────────────────────────────────
-- 2. UPDATE: meaningful edits log before/after; bookkeeping-only / no-op updates are skipped.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as editor \gset
select email as editor_email from public.profiles where id = :'editor' \gset

update public.announcements
   set title = 'Quiet hours (updated)',
       show_until = ((now() at time zone 'Europe/Berlin')::date + 5)
 where id = pg_temp.fx('ann_everyone');

-- Clear show_until back to null on ann_students.
update public.announcements
   set show_until = null
 where id = pg_temp.fx('ann_students');

-- No-op / bookkeeping-only updates must NOT write audit entries.
update public.announcements
   set title = title, body = body, show_until = show_until
 where id = pg_temp.fx('ann_everyone');

select pg_temp.act_as_owner();
update public.announcements
   set updated_at = now() - interval '1 hour', updated_by = null
 where id = pg_temp.fx('ann_everyone');

select pg_temp.assert_eq(
  (select count(*) from public.audit_log where table_name = 'announcements' and row_id = pg_temp.fx('ann_everyone')),
  2::bigint,
  'update: meaningful edit logs once; no-op and bookkeeping-only updates write no entry'
);

select pg_temp.assert_rows(
  format($$ select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s) where action = 'update' $$, pg_temp.fx('ann_everyone')),
  format($$ values (
    'update'::text,
    %1$L::uuid,
    %2$L::text,
    jsonb_build_object(
      'title', 'Quiet hours',
      'body', 'Starts at 22:00.',
      'audience_type', 'everyone',
      'group_id', null,
      'show_until', null
    ),
    jsonb_build_object(
      'title', 'Quiet hours (updated)',
      'body', 'Starts at 22:00.',
      'audience_type', 'everyone',
      'group_id', null,
      'show_until', ((now() at time zone 'Europe/Berlin')::date + 5)
    )
  ) $$, :'editor', :'editor_email'),
  'update: captures before/after title and show_until with editor actor'
);

select pg_temp.assert_rows(
  format($$ select action, old_data->>'show_until', new_data->>'show_until' from pg_temp.ann_entries(%s) where action = 'update' $$, pg_temp.fx('ann_students')),
  format($$ values ('update'::text, (%s)::text, null::text) $$, quote_literal(((now() at time zone 'Europe/Berlin')::date + 2)::text)),
  'update: clearing show_until to null is recorded as a meaningful change'
);

-- ─────────────────────────────────────────────────────────────
-- 3. Manual DELETE by Staff: logs delete with snapshot and deleter actor.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff() as remover \gset
select email as remover_email from public.profiles where id = :'remover' \gset

delete from public.announcements where id = pg_temp.fx('ann_group');

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s) where action = 'delete' $$, pg_temp.fx('ann_group')),
  format($$ values (
    'delete'::text,
    %1$L::uuid,
    %2$L::text,
    jsonb_build_object(
      'title', 'Hall meeting',
      'body', 'Room 3.',
      'audience_type', 'group',
      'group_id', %3$s,
      'show_until', null,
      'group_kind', 'group',
      'group_name', %4$L
    ),
    null::jsonb
  ) $$, :'remover', :'remover_email', pg_temp.fx('hall_a'), :'hall_a_name'),
  'delete: manual Staff delete preserves group_kind and group_name with deleter actor'
);

-- ─────────────────────────────────────────────────────────────
-- 4. ON DELETE CASCADE when deleting Groups/Clubs (including after rename & multi-row delete):
--    preserves exact current group_kind and group_name even though the groups row is already gone!
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_admin() as cascade_admin \gset
select email as cascade_admin_email from public.profiles where id = :'cascade_admin' \gset

-- Rename Robotics before deleting both Clubs in a single DELETE statement.
update public.groups set name = 'Robotics & AI' where id = pg_temp.fx('robotics');
delete from public.groups where id in (pg_temp.fx('robotics'), pg_temp.fx('chess'));

select pg_temp.act_as_owner();
select pg_temp.assert_rows(
  format($$ select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s) where action = 'delete' $$, pg_temp.fx('ann_club')),
  format($$ values (
    'delete'::text,
    %1$L::uuid,
    %2$L::text,
    jsonb_build_object(
      'title', 'Soldering lab',
      'body', 'Bring kits.',
      'audience_type', 'group',
      'group_id', %3$s,
      'show_until', null,
      'group_kind', 'club',
      'group_name', 'Robotics & AI'
    ),
    null::jsonb
  ) $$, :'cascade_admin', :'cascade_admin_email', pg_temp.fx('robotics')),
  'cascade delete: preserves club kind and renamed club name when Club is deleted'
);

select pg_temp.assert_rows(
  format($$ select action, actor_id, actor_email, old_data, new_data from pg_temp.ann_entries(%s) where action = 'delete' $$, pg_temp.fx('ann_chess')),
  format($$ values (
    'delete'::text,
    %1$L::uuid,
    %2$L::text,
    jsonb_build_object(
      'title', 'Chess night',
      'body', 'Tables ready.',
      'audience_type', 'group',
      'group_id', %3$s,
      'show_until', null,
      'group_kind', 'club',
      'group_name', %4$L
    ),
    null::jsonb
  ) $$, :'cascade_admin', :'cascade_admin_email', pg_temp.fx('chess'), :'chess_name'),
  'cascade delete: multi-row group delete preserves each Club''s kind and name'
);

-- ─────────────────────────────────────────────────────────────
-- 5. Expiring past show_until and running settle_expired_announcement_notifications
--    must NOT write any delete entry to audit_log.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
insert into public.announcements (title, body, audience_type, show_until)
  values ('Expiring soon', 'Ends today.', 'everyone', (now() at time zone 'Europe/Berlin')::date)
  returning pg_temp.remember('ann_expiring', id);

select pg_temp.act_as_service_role();
select public.send_notifications(
  'core', 'announcement_posted', 'user',
  p_audience_user_id => :'ada_user',
  p_link => '/me/inbox#announcement-' || pg_temp.fx('ann_expiring'),
  p_settle_key => 'announcement:' || pg_temp.fx('ann_expiring')
);

-- Simulate the day after show_until: settles the notification, writes ZERO audit_log deletes.
select pg_temp.assert_eq(
  public.settle_expired_announcement_notifications(now() + interval '2 days'),
  1,
  'expiry: settle_expired_announcement_notifications settles the expired notification'
);

select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
    where table_name = 'announcements'
      and row_id = pg_temp.fx('ann_expiring')
      and action = 'delete'),
  0::bigint,
  'expiry: expiring past show_until writes no audit_log delete entry'
);
select pg_temp.assert_eq(
  (select count(*) from public.audit_log
    where table_name = 'announcements'
      and row_id = pg_temp.fx('ann_expiring')),
  1::bigint,
  'expiry: only the original insert audit entry exists'
);

-- ─────────────────────────────────────────────────────────────
-- 6. RLS on audit_log: Staff can read Announcement entries; Student accounts read none.
-- ─────────────────────────────────────────────────────────────
select pg_temp.act_as_staff();
select pg_temp.assert(
  (select count(*) from public.audit_log where table_name = 'announcements') > 0,
  'staff: read Announcement audit entries'
);

select pg_temp.act_as(:'ada_user');
select pg_temp.assert_eq(
  (select count(*) from public.audit_log where table_name = 'announcements'),
  0::bigint,
  'student: reads no Announcement audit entries'
);
