-- Core Announcements (#122): schema constraints, authorship trigger, cascade on Group/Club delete,
-- and RLS across roles and live Group/Club memberships.

do $$
declare
  v_staff1       uuid := pg_temp.create_user('staff');
  v_staff2       uuid := pg_temp.create_user('staff');
  v_admin        uuid := pg_temp.create_user('facility_admin');
  v_pending      uuid := pg_temp.create_user('pending');
  v_unlinked     uuid := pg_temp.create_user('student');

  v_active_s1    bigint := pg_temp.create_student('Ada', 'Lovelace', true);
  v_active_s2    bigint := pg_temp.create_student('Grace', 'Hopper', true);
  v_inactive_s   bigint := pg_temp.create_student('Alan', 'Turing', true);

  v_student1     uuid := pg_temp.create_student_account(v_active_s1);
  v_student2     uuid := pg_temp.create_student_account(v_active_s2);
  v_inactive_u   uuid := pg_temp.create_student_account(v_inactive_s);

  v_group1       bigint := pg_temp.create_group('Alpha', array[v_active_s1, v_inactive_s]);
  v_group2       bigint := pg_temp.create_group('Beta', array[v_active_s2]);
  v_club1        bigint := pg_temp.create_club('Robotics', array[v_active_s1]);
  v_club_temp    bigint := pg_temp.create_club('TempClub', array[v_active_s1]);

  v_ann_everyone bigint;
  v_ann_students bigint;
  v_ann_staff    bigint;
  v_ann_group1   bigint;
  v_ann_group2   bigint;
  v_ann_club1    bigint;
  v_ann_temp     bigint;
  v_ann_today    bigint;
  v_ann_future   bigint;
  v_ann_expired  bigint;
  v_ann_dst_spr  bigint;
  v_ann_dst_aut  bigint;

  v_today_berlin date := (now() at time zone 'Europe/Berlin')::date;
  v_settled      int;
  v_created_by   uuid;
  v_updated_by   uuid;
  v_created_at   timestamptz;
  v_updated_at   timestamptz;
  v_count        int;
begin
  -- Deactivate Alan after linking his Student account so we test inactive linked Student accounts.
  update public.students set is_active = false where id = v_inactive_s;

  -- ── 1. Staff and Admin can INSERT all four audiences; authorship is DB-enforced ──
  perform pg_temp.act_as(v_staff1);

  -- Even if a caller attempts to spoof created_by, set_authorship overwrites it with auth.uid().
  insert into public.announcements (title, body, audience_type, created_by)
  values ('House rules', E'Quiet hours start at 22:00.\nThank you!', 'everyone', v_admin)
  returning id, created_by, updated_by, created_at, updated_at
  into v_ann_everyone, v_created_by, v_updated_by, v_created_at, v_updated_at;

  perform pg_temp.assert_eq(v_created_by, v_staff1, 'set_authorship sets created_by to auth.uid()');
  perform pg_temp.assert_eq(v_updated_by, v_staff1, 'set_authorship sets updated_by to auth.uid()');
  perform pg_temp.assert(v_created_at is not null and v_updated_at is not null, 'set_authorship sets timestamps');

  insert into public.announcements (title, body, audience_type)
  values ('Dinner time', 'Dinner is at 18:30 today.', 'all_students')
  returning id into v_ann_students;

  insert into public.announcements (title, body, audience_type)
  values ('Staff handover', 'Please check the boiler room key.', 'all_staff')
  returning id into v_ann_staff;

  insert into public.announcements (title, body, audience_type, group_id)
  values ('Alpha meeting', 'Room 2 at 19:00.', 'group', v_group1)
  returning id into v_ann_group1;

  insert into public.announcements (title, body, audience_type, group_id)
  values ('Beta trip', 'Meet at the gate.', 'group', v_group2)
  returning id into v_ann_group2;

  -- Admin can also insert (including targeting a Club).
  perform pg_temp.act_as(v_admin);
  insert into public.announcements (title, body, audience_type, group_id)
  values ('Robotics build night', 'Bring laptops.', 'group', v_club1)
  returning id into v_ann_club1;

  insert into public.announcements (title, body, audience_type, group_id)
  values ('TempClub note', 'Will cascade on club delete.', 'group', v_club_temp)
  returning id into v_ann_temp;

  -- ── 2. Constraints: trimmed length bounds & group_id/audience_type pairing ──
  perform pg_temp.act_as(v_staff1);

  -- Exact boundary lengths (120 title, 4000 body) are accepted.
  insert into public.announcements (title, body, audience_type)
  values (repeat('a', 120), repeat('b', 4000), 'all_staff');

  -- Blank / whitespace-only title or body rejected.
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('   ', 'Body', 'everyone')$q$,
    'whitespace-only title rejected', '23514');
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values (E'\t\n ', 'Body', 'everyone')$q$,
    'tab/newline-only title rejected', '23514');
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('Title', E' \n\t ', 'everyone')$q$,
    'whitespace-only body rejected', '23514');

  -- Over-length title (>120) or body (>4000) rejected.
  perform pg_temp.assert_raises(
    format('insert into public.announcements (title, body, audience_type) values (%L, ''Body'', ''everyone'')', repeat('a', 121)),
    'title over 120 chars rejected', '23514');
  perform pg_temp.assert_raises(
    format('insert into public.announcements (title, body, audience_type) values (''Title'', %L, ''everyone'')', repeat('b', 4001)),
    'body over 4000 chars rejected', '23514');

  -- group_id required iff audience_type = 'group'.
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('Missing group', 'Body', 'group')$q$,
    'group audience without group_id rejected', '23514');
  perform pg_temp.assert_raises(
    format('insert into public.announcements (title, body, audience_type, group_id) values (''Bad'', ''Body'', ''everyone'', %s)', v_group1),
    'everyone audience with group_id rejected', '23514');
  perform pg_temp.assert_raises(
    format('insert into public.announcements (title, body, audience_type, group_id) values (''Bad'', ''Body'', ''all_students'', %s)', v_group1),
    'all_students audience with group_id rejected', '23514');
  perform pg_temp.assert_raises(
    format('insert into public.announcements (title, body, audience_type, group_id) values (''Bad'', ''Body'', ''all_staff'', %s)', v_group1),
    'all_staff audience with group_id rejected', '23514');

  -- ── 3. RLS SELECT visibility across roles ───────────────────────────────────
  -- Another Staff member sees ALL Announcements across every audience.
  perform pg_temp.act_as(v_staff2);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s, %s, %s)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1
    ),
    format('values (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1),
    'staff sees all announcements across all audiences'
  );

  -- Admin sees ALL Announcements across every audience.
  perform pg_temp.act_as(v_admin);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s, %s, %s)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1
    ),
    format('values (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1),
    'admin sees all announcements across all audiences'
  );

  -- Active linked Student 1 (in Alpha + Robotics) sees everyone, all_students, Alpha, Robotics;
  -- NEVER all_staff or Beta.
  perform pg_temp.act_as(v_student1);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s, %s, %s)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1
    ),
    format('values (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_everyone, v_ann_students, v_ann_group1, v_ann_club1),
    'student1 sees everyone, all_students, and own Group/Club announcements only'
  );

  -- Active linked Student 2 (in Beta only) sees everyone, all_students, Beta.
  perform pg_temp.act_as(v_student2);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s, %s, %s)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1
    ),
    format('values (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_everyone, v_ann_students, v_ann_group2),
    'student2 sees everyone, all_students, and Beta only'
  );

  -- ── 4. Live membership changes immediately update Student visibility ────────
  perform pg_temp.act_as_owner();
  -- Student 2 joins Robotics club; Student 1 leaves Robotics club.
  insert into public.group_members (group_id, student_id) values (v_club1, v_active_s2);
  delete from public.group_members where group_id = v_club1 and student_id = v_active_s1;

  perform pg_temp.act_as(v_student2);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s, %s, %s)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1
    ),
    format('values (%s::bigint), (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_everyone, v_ann_students, v_ann_group2, v_ann_club1),
    'joining a Club immediately makes its announcements visible to student2'
  );

  perform pg_temp.act_as(v_student1);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s, %s, %s)',
      v_ann_everyone, v_ann_students, v_ann_staff, v_ann_group1, v_ann_group2, v_ann_club1
    ),
    format('values (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_everyone, v_ann_students, v_ann_group1),
    'leaving a Club immediately hides its announcements from student1'
  );

  -- ── 5. Waiting-room roles and anon have zero access ─────────────────────────
  perform pg_temp.act_as(v_pending);
  select count(*) into v_count from public.announcements;
  perform pg_temp.assert_eq(v_count, 0, 'pending user sees zero announcements');
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('Nope', 'Nope', 'everyone')$q$,
    'pending user cannot insert announcements', '42501');

  perform pg_temp.act_as(v_unlinked);
  select count(*) into v_count from public.announcements;
  perform pg_temp.assert_eq(v_count, 0, 'unlinked student-role user sees zero announcements');
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('Nope', 'Nope', 'everyone')$q$,
    'unlinked student-role user cannot insert announcements', '42501');

  perform pg_temp.act_as(v_inactive_u);
  select count(*) into v_count from public.announcements;
  perform pg_temp.assert_eq(v_count, 0, 'inactive linked student sees zero announcements');
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('Nope', 'Nope', 'everyone')$q$,
    'inactive linked student cannot insert announcements', '42501');

  -- Active student cannot insert announcements.
  perform pg_temp.act_as(v_student1);
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('Student post', 'Nope', 'everyone')$q$,
    'active student cannot insert announcements', '42501');

  -- Anon cannot select or insert.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises('select count(*) from public.announcements', 'anon cannot read announcements', '42501');
  perform pg_temp.assert_raises(
    $q$insert into public.announcements (title, body, audience_type) values ('Anon', 'Nope', 'everyone')$q$,
    'anon cannot insert announcements', '42501');

  -- ── 6. Deleting a Group or Club cascades its Announcements and settles their Notifications ──
  perform pg_temp.act_as_service_role();
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_staff2,
    p_link => '/inbox#announcement-' || v_ann_everyone,
    p_settle_key => 'announcement:' || v_ann_everyone
  );
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_everyone,
    p_settle_key => 'announcement:' || v_ann_everyone
  );
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_students,
    p_settle_key => 'announcement:' || v_ann_students
  );
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_temp,
    p_settle_key => 'announcement:' || v_ann_temp
  );

  -- Deleting a Group or Club cascades its Announcements and settles their Notifications atomically.
  perform pg_temp.act_as_owner();
  delete from public.groups where id = v_club_temp;
  select count(*) into v_count from public.announcements where id = v_ann_temp;
  perform pg_temp.assert_eq(v_count, 0, 'deleting a Group or Club cascades its announcements');

  select count(*) into v_count
  from public.notifications
  where module = 'core'
    and settle_key = 'announcement:' || v_ann_temp
    and settled_at is not null
    and read_at is null;
  perform pg_temp.assert_eq(v_count, 1, 'Group/Club cascade delete settles the cascaded announcement notifications');

  -- ── 7. Editing Announcements (#123): any staff/admin, authorship & immutability ──
  -- Backdate created_at slightly as owner so we can verify updated_at > created_at within one tx.
  perform pg_temp.act_as_owner();
  alter table public.announcements disable trigger set_authorship;
  update public.announcements
  set created_at = now() - interval '5 minutes', updated_at = now() - interval '5 minutes'
  where id in (v_ann_everyone, v_ann_group1);
  alter table public.announcements enable trigger set_authorship;

  select created_at into v_created_at from public.announcements where id = v_ann_everyone;

  -- Another staff member (NOT the original author v_staff1) can edit any announcement.
  perform pg_temp.act_as(v_staff2);
  update public.announcements
  set title = 'House rules (updated)', body = 'Quiet hours start at 22:30.'
  where id = v_ann_everyone
  returning created_by, updated_by, created_at, updated_at
  into v_created_by, v_updated_by, v_created_at, v_updated_at;

  perform pg_temp.assert_eq(v_created_by, v_staff1, 'editing preserves original created_by');
  perform pg_temp.assert_eq(v_updated_by, v_staff2, 'editing updates updated_by to editing staff');
  perform pg_temp.assert(v_updated_at > v_created_at, 'editing advances updated_at past created_at');

  -- Admin can also edit any announcement (including one posted by staff1).
  perform pg_temp.act_as(v_admin);
  update public.announcements
  set title = 'Alpha meeting (moved)', body = 'Room 4 at 19:30.'
  where id = v_ann_group1
  returning created_by, updated_by
  into v_created_by, v_updated_by;

  perform pg_temp.assert_eq(v_created_by, v_staff1, 'admin edit preserves original created_by');
  perform pg_temp.assert_eq(v_updated_by, v_admin, 'admin edit updates updated_by to admin');

  -- Changing audience_type or group_id is rejected by trigger.
  perform pg_temp.act_as(v_staff1);
  perform pg_temp.assert_raises(
    format('update public.announcements set audience_type = ''all_staff'' where id = %s', v_ann_everyone),
    'changing audience_type from everyone to all_staff rejected', '23514');
  perform pg_temp.assert_raises(
    format('update public.announcements set audience_type = ''everyone'', group_id = null where id = %s', v_ann_group1),
    'changing audience_type from group to everyone rejected', '23514');
  perform pg_temp.assert_raises(
    format('update public.announcements set audience_type = ''group'', group_id = %s where id = %s', v_group1, v_ann_everyone),
    'changing audience_type from everyone to group rejected', '23514');
  perform pg_temp.assert_raises(
    format('update public.announcements set group_id = %s where id = %s', v_group2, v_ann_group1),
    'changing group_id on a group announcement rejected', '23514');

  -- Length constraints still apply on update.
  perform pg_temp.assert_raises(
    format('update public.announcements set title = ''   '' where id = %s', v_ann_everyone),
    'blank title rejected on update', '23514');
  perform pg_temp.assert_raises(
    format('update public.announcements set body = %L where id = %s', repeat('z', 4001), v_ann_everyone),
    'over-length body rejected on update', '23514');

  -- Non-staff roles cannot update any announcement.
  perform pg_temp.act_as(v_student1);
  update public.announcements set title = 'Hacked' where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'active student cannot update announcements');

  perform pg_temp.act_as(v_pending);
  update public.announcements set title = 'Hacked' where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'pending user cannot update announcements');

  perform pg_temp.act_as(v_unlinked);
  update public.announcements set title = 'Hacked' where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'unlinked student cannot update announcements');

  perform pg_temp.act_as(v_inactive_u);
  update public.announcements set title = 'Hacked' where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'inactive student cannot update announcements');

  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('update public.announcements set title = ''Anon'' where id = %s', v_ann_everyone),
    'anon cannot update announcements', '42501');

  -- ── 8. Deleting Announcements (#123, #124): any staff/admin, denied to non-staff, settles Notifications ──
  perform pg_temp.act_as(v_student1);
  delete from public.announcements where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'active student cannot delete announcements');

  perform pg_temp.act_as(v_pending);
  delete from public.announcements where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'pending user cannot delete announcements');

  perform pg_temp.act_as(v_unlinked);
  delete from public.announcements where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'unlinked student cannot delete announcements');

  perform pg_temp.act_as(v_inactive_u);
  delete from public.announcements where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 0, 'inactive student cannot delete announcements');

  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('delete from public.announcements where id = %s', v_ann_everyone),
    'anon cannot delete announcements', '42501');

  -- Another staff member (NOT original author v_staff1) can delete an announcement,
  -- and the AFTER DELETE trigger settles all matching unread Notifications atomically.
  perform pg_temp.act_as(v_staff2);
  delete from public.announcements where id = v_ann_everyone;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 1, 'another staff member can delete any announcement');

  -- Admin can delete an announcement authored by staff1.
  perform pg_temp.act_as(v_admin);
  delete from public.announcements where id = v_ann_group1;
  get diagnostics v_count = row_count;
  perform pg_temp.assert_eq(v_count, 1, 'admin can delete any announcement');

  perform pg_temp.act_as_owner();
  select count(*) into v_count from public.announcements where id in (v_ann_everyone, v_ann_group1);
  perform pg_temp.assert_eq(v_count, 0, 'deleted announcements are removed from table');

  select count(*) into v_count
  from public.notifications
  where module = 'core'
    and settle_key = 'announcement:' || v_ann_everyone
    and settled_at is not null
    and read_at is null;
  perform pg_temp.assert_eq(v_count, 2, 'manual announcement delete settles all matching unread notifications');

  select count(*) into v_count
  from public.notifications
  where module = 'core'
    and settle_key = 'announcement:' || v_ann_students
    and settled_at is null;
  perform pg_temp.assert_eq(v_count, 1, 'unrelated announcement notifications stay unsettled');

  -- ── 9. Optional "Show until" expiry date, RLS filtering, and automatic settling (#125) ──
  -- Verify Berlin facility-date semantics regardless of session timezone.
  set local timezone = 'America/New_York';

  perform pg_temp.act_as(v_staff1);

  -- INSERT accepts today and future Berlin dates, and rejects past Berlin dates.
  insert into public.announcements (title, body, audience_type, show_until)
  values ('Today notice', 'Visible until Berlin midnight.', 'everyone', v_today_berlin)
  returning id into v_ann_today;

  insert into public.announcements (title, body, audience_type, show_until)
  values ('Future notice', 'Visible for a week.', 'everyone', v_today_berlin + 7)
  returning id into v_ann_future;

  perform pg_temp.assert_raises(
    format(
      'insert into public.announcements (title, body, audience_type, show_until) values (''Past'', ''Nope'', ''everyone'', %L::date)',
      v_today_berlin - 1
    ),
    'inserting announcement with past Berlin show_until rejected', '23514'
  );

  -- UPDATE allows changing show_until to today/future or clearing to null, and rejects a new past date.
  update public.announcements set show_until = v_today_berlin + 3 where id = v_ann_future;
  update public.announcements set show_until = null where id = v_ann_future;
  update public.announcements set show_until = v_today_berlin + 2 where id = v_ann_future;

  perform pg_temp.assert_raises(
    format(
      'update public.announcements set show_until = %L::date where id = %s',
      v_today_berlin - 1, v_ann_future
    ),
    'updating show_until to a past Berlin date rejected', '23514'
  );

  -- Create an expired announcement (backdated as owner, simulating yesterday's expiry).
  perform pg_temp.act_as_owner();
  alter table public.announcements disable trigger check_announcement_show_until;
  insert into public.announcements (facility_id, title, body, audience_type, show_until)
  values (pg_temp.default_facility_id(), 'Yesterday notice', 'Already expired.', 'everyone', v_today_berlin - 1)
  returning id into v_ann_expired;
  alter table public.announcements enable trigger check_announcement_show_until;

  -- Keeping an unchanged show_until value on UPDATE is allowed (even if that date is now in the past).
  update public.announcements
  set title = 'Yesterday notice (typo fix)'
  where id = v_ann_expired;

  -- Changing show_until to a different past date is still rejected.
  perform pg_temp.assert_raises(
    format(
      'update public.announcements set show_until = %L::date where id = %s',
      v_today_berlin - 2, v_ann_expired
    ),
    'changing show_until to a different past date rejected', '23514'
  );

  -- RLS SELECT hides expired announcements immediately for BOTH Staff and Student accounts,
  -- while keeping indefinite (null), today, and future announcements visible.
  perform pg_temp.act_as(v_staff2);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s)',
      v_ann_students, v_ann_today, v_ann_future, v_ann_expired
    ),
    format(
      'values (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_students, v_ann_today, v_ann_future
    ),
    'staff sees null/today/future announcements and does not see expired announcements'
  );

  perform pg_temp.act_as(v_student1);
  perform pg_temp.assert_rows(
    format(
      'select id from public.announcements where id in (%s, %s, %s, %s)',
      v_ann_students, v_ann_today, v_ann_future, v_ann_expired
    ),
    format(
      'values (%s::bigint), (%s::bigint), (%s::bigint)',
      v_ann_students, v_ann_today, v_ann_future
    ),
    'student sees null/today/future announcements and does not see expired announcements'
  );

  -- settle_expired_announcement_notifications is restricted to service_role.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    'select public.settle_expired_announcement_notifications()',
    'anon cannot call settle_expired_announcement_notifications', '42501'
  );
  perform pg_temp.act_as(v_staff1);
  perform pg_temp.assert_raises(
    'select public.settle_expired_announcement_notifications()',
    'staff cannot call settle_expired_announcement_notifications', '42501'
  );
  perform pg_temp.act_as(v_student1);
  perform pg_temp.assert_raises(
    'select public.settle_expired_announcement_notifications()',
    'student cannot call settle_expired_announcement_notifications', '42501'
  );

  -- Seed unread Notifications for active (today, future) and expired announcements.
  perform pg_temp.act_as_service_role();
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_today,
    p_settle_key => 'announcement:' || v_ann_today
  );
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_future,
    p_settle_key => 'announcement:' || v_ann_future
  );
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_staff2,
    p_link => '/inbox#announcement-' || v_ann_expired,
    p_settle_key => 'announcement:' || v_ann_expired
  );
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_expired,
    p_settle_key => 'announcement:' || v_ann_expired
  );

  select public.settle_expired_announcement_notifications() into v_settled;
  perform pg_temp.assert_eq(v_settled, 2, 'settle_expired_announcement_notifications settles expired unread rows');

  -- Re-running is an idempotent no-op.
  select public.settle_expired_announcement_notifications() into v_settled;
  perform pg_temp.assert_eq(v_settled, 0, 're-running settle_expired_announcement_notifications settles 0 rows');

  perform pg_temp.act_as_owner();
  -- Expired announcement row is NOT deleted by settling.
  select count(*) into v_count from public.announcements where id = v_ann_expired;
  perform pg_temp.assert_eq(v_count, 1, 'settling expired announcements does not delete announcement rows');

  -- Expired announcement notifications are settled with read_at preserved as null.
  select count(*) into v_count
  from public.notifications
  where module = 'core'
    and settle_key = 'announcement:' || v_ann_expired
    and settled_at is not null
    and read_at is null;
  perform pg_temp.assert_eq(v_count, 2, 'expired announcement notifications are settled without touching read_at');

  -- Active (null, today, future) announcement notifications remain unsettled.
  select count(*) into v_count
  from public.notifications
  where module = 'core'
    and settle_key in (
      'announcement:' || v_ann_students,
      'announcement:' || v_ann_today,
      'announcement:' || v_ann_future
    )
    and settled_at is null;
  perform pg_temp.assert_eq(v_count, 3, 'active and indefinite announcement notifications stay unsettled');

  -- DST-safe facility midnight boundaries in Europe/Berlin:
  -- Spring forward: 2026-03-29 switches CET (UTC+1) -> CEST (UTC+2) at 02:00,
  -- so 2026-03-29 23:59:59 Berlin is 2026-03-29 21:59:59 UTC and 2026-03-30 00:00:00 Berlin is 2026-03-29 22:00:00 UTC.
  -- Fall back: 2026-10-25 switches CEST (UTC+2) -> CET (UTC+1) at 03:00,
  -- so 2026-10-25 23:59:59 Berlin is 2026-10-25 22:59:59 UTC and 2026-10-26 00:00:00 Berlin is 2026-10-25 23:00:00 UTC.
  alter table public.announcements disable trigger check_announcement_show_until;
  insert into public.announcements (facility_id, title, body, audience_type, show_until)
  values (pg_temp.default_facility_id(), 'Spring DST notice', 'Ends on spring DST day.', 'everyone', date '2026-03-29')
  returning id into v_ann_dst_spr;
  insert into public.announcements (facility_id, title, body, audience_type, show_until)
  values (pg_temp.default_facility_id(), 'Autumn DST notice', 'Ends on autumn DST day.', 'everyone', date '2026-10-25')
  returning id into v_ann_dst_aut;
  alter table public.announcements enable trigger check_announcement_show_until;

  perform pg_temp.act_as_service_role();
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_dst_spr,
    p_settle_key => 'announcement:' || v_ann_dst_spr
  );
  perform public.send_notifications(
    'core', 'announcement_posted', 'user',
    p_audience_user_id => v_student1,
    p_link => '/me/inbox#announcement-' || v_ann_dst_aut,
    p_settle_key => 'announcement:' || v_ann_dst_aut
  );

  -- 1 second before Berlin midnight after spring DST day (21:59:59 UTC): NOT expired yet.
  select public.settle_expired_announcement_notifications('2026-03-29 21:59:59 UTC'::timestamptz) into v_settled;
  perform pg_temp.assert_eq(v_settled, 0, 'spring DST: still active at 23:59:59 Berlin (21:59:59 UTC)');

  -- Exactly Berlin midnight after spring DST day (22:00:00 UTC): expired and settled.
  select public.settle_expired_announcement_notifications('2026-03-29 22:00:00 UTC'::timestamptz) into v_settled;
  perform pg_temp.assert_eq(v_settled, 1, 'spring DST: expires at 00:00:00 Berlin (22:00:00 UTC)');

  -- 1 second before Berlin midnight after autumn DST day (22:59:59 UTC): NOT expired yet.
  select public.settle_expired_announcement_notifications('2026-10-25 22:59:59 UTC'::timestamptz) into v_settled;
  perform pg_temp.assert_eq(v_settled, 0, 'autumn DST: still active at 23:59:59 Berlin (22:59:59 UTC)');

  -- Exactly Berlin midnight after autumn DST day (23:00:00 UTC): expired and settled.
  select public.settle_expired_announcement_notifications('2026-10-25 23:00:00 UTC'::timestamptz) into v_settled;
  perform pg_temp.assert_eq(v_settled, 1, 'autumn DST: expires at 00:00:00 Berlin (23:00:00 UTC)');

  -- ── 10. announcement_author_names RPC enforces active & audience visibility ──
  reset role;
  update public.profiles set full_name = 'Staff Author One' where id = v_staff1;
  update public.profiles set full_name = 'Staff Author Two' where id = v_staff2;
  update public.profiles set full_name = 'Admin Author' where id = v_admin;

  -- Create a staff-only notice authored by staff2 (never visible to students).
  perform pg_temp.act_as(v_staff2);
  insert into public.announcements (title, body, audience_type)
  values ('Staff2 internal', 'Staff only.', 'all_staff')
  returning id into v_ann_staff;

  -- Staff resolves author names for active announcements across audiences, excluding expired ones.
  perform pg_temp.act_as(v_staff1);
  select count(*) into v_count
  from public.announcement_author_names(array[v_ann_students, v_ann_staff, v_ann_expired]);
  perform pg_temp.assert_eq(v_count, 2, 'staff resolves active announcement authors and excludes expired');

  -- Student1 sees author of visible announcements, never staff2 (all_staff) or expired rows.
  perform pg_temp.act_as(v_student1);
  select count(*) into v_count
  from public.announcement_author_names(array[v_ann_students, v_ann_staff, v_ann_expired]);
  perform pg_temp.assert_eq(v_count, 1, 'student resolves only visible active announcement authors');
  select count(*) into v_count
  from public.announcement_author_names(array[v_ann_staff, v_ann_expired]);
  perform pg_temp.assert_eq(v_count, 0, 'student cannot leak staff-only or expired announcement authors');

  -- Pending, unlinked, and inactive accounts resolve zero author names.
  perform pg_temp.act_as(v_pending);
  select count(*) into v_count from public.announcement_author_names(array[v_ann_students]);
  perform pg_temp.assert_eq(v_count, 0, 'pending user resolves zero announcement authors');

  perform pg_temp.act_as(v_unlinked);
  select count(*) into v_count from public.announcement_author_names(array[v_ann_students]);
  perform pg_temp.assert_eq(v_count, 0, 'unlinked student resolves zero announcement authors');

  perform pg_temp.act_as(v_inactive_u);
  select count(*) into v_count from public.announcement_author_names(array[v_ann_students]);
  perform pg_temp.assert_eq(v_count, 0, 'inactive student resolves zero announcement authors');

  perform pg_temp.act_as_owner();
  perform pg_temp.act_as(pg_temp.create_guest());
  select count(*) into v_count from public.announcement_author_names(array[v_ann_students, v_ann_staff]);
  perform pg_temp.assert_eq(v_count, 0, 'a Guest resolves zero announcement authors');

  -- anon cannot execute announcement_author_names.
  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    format('select * from public.announcement_author_names(array[%s::bigint])', v_ann_students),
    'anon cannot call announcement_author_names',
    '42501'
  );
end;
$$;
