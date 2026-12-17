-- Core Announcements: RLS on announcement_dismissals (#228). Only Student accounts dismiss; one reads only its own
-- dismissals and dismisses only Announcements they can read; nobody undoes or edits one.

do $$
declare
  v_s1       bigint := pg_temp.create_student('Ada', 'Lovelace', true);
  v_s2       bigint := pg_temp.create_student('Grace', 'Hopper', true);
  v_student1 uuid := pg_temp.create_student_account(v_s1);
  v_student2 uuid := pg_temp.create_student_account(v_s2);
  v_club     bigint := pg_temp.create_club('Chess', array[v_s1]);
  v_everyone bigint;
  v_chess    bigint;
begin
  insert into public.announcements (facility_id, title, body, audience_type)
    values (pg_temp.default_facility_id(), 'House rules', 'Quiet after 22:00.', 'everyone') returning id into v_everyone;
  insert into public.announcements (facility_id, title, body, audience_type, group_id)
    values (pg_temp.default_facility_id(), 'Chess night', 'Bring a board.', 'group', v_club) returning id into v_chess;

  perform pg_temp.act_as_anon();
  perform pg_temp.assert_raises(
    'select * from public.announcement_dismissals',
    'anon cannot read announcement_dismissals', '42501');

  -- Ada dismisses what she can read, for herself only.
  perform pg_temp.act_as(v_student1);
  insert into public.announcement_dismissals (announcement_id) values (v_everyone), (v_chess);
  perform pg_temp.assert_eq(
    (select count(*)::int from public.announcement_dismissals), 2,
    'a Student account reads its own dismissals');
  perform pg_temp.assert_raises(
    format('insert into public.announcement_dismissals (user_id, announcement_id) values (%L, %s)', v_student2, v_everyone),
    'a User cannot dismiss for someone else', '42501');
  perform pg_temp.assert_raises(
    format('delete from public.announcement_dismissals where announcement_id = %s', v_everyone),
    'a dismissal cannot be undone', '42501');

  -- Grace can't dismiss a Club's Announcement she isn't a Member of, nor see Ada's dismissals.
  perform pg_temp.act_as(v_student2);
  perform pg_temp.assert_eq(
    (select count(*)::int from public.announcement_dismissals), 0,
    'a Student account does not read others'' dismissals');
  perform pg_temp.assert_raises(
    format('insert into public.announcement_dismissals (announcement_id) values (%s)', v_chess),
    'a Student account cannot dismiss an Announcement it cannot read', '42501');

  -- Only Student accounts dismiss: staff, admins and unlinked student-role users can't, even what
  -- they can read.
  perform pg_temp.act_as_staff();
  perform pg_temp.assert_raises(
    format('insert into public.announcement_dismissals (announcement_id) values (%s)', v_everyone),
    'staff cannot dismiss an Announcement', '42501');
  perform pg_temp.act_as_facility_admin();
  perform pg_temp.assert_raises(
    format('insert into public.announcement_dismissals (announcement_id) values (%s)', v_everyone),
    'an admin cannot dismiss an Announcement', '42501');
  perform pg_temp.act_as_student_role();
  perform pg_temp.assert_raises(
    format('insert into public.announcement_dismissals (announcement_id) values (%s)', v_everyone),
    'an unlinked student-role user cannot dismiss an Announcement', '42501');

  -- Removing the Announcement removes its dismissals.
  perform pg_temp.act_as_owner();
  delete from public.announcements where id = v_everyone;
  perform pg_temp.assert_eq(
    (select count(*)::int from public.announcement_dismissals where announcement_id = v_everyone), 0,
    'removing an Announcement removes its dismissals');
end $$;
