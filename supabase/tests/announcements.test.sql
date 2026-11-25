-- Core Announcements (#122): schema constraints, authorship trigger, cascade on Group/Club delete,
-- and RLS across roles and live Group/Club memberships.

do $$
declare
  v_staff1       uuid := pg_temp.create_user('staff');
  v_staff2       uuid := pg_temp.create_user('staff');
  v_admin        uuid := pg_temp.create_user('admin');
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
end;
$$;
