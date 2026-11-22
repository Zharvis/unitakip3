-- Deleting a pending User (see docs/CONTEXT.md, "User"): only admins, only `pending` Users. The
-- account is erased entirely, and signing in again starts over as a new `pending` User.

-- An admin deletes a pending User: the profile and the sign-in record are both gone.
select pg_temp.create_user('pending') as doomed \gset
select pg_temp.act_as_admin();
select public.delete_pending_user(:'doomed');
select pg_temp.act_as_owner();
select pg_temp.assert(not exists (select 1 from public.profiles where id = :'doomed'), 'the profile is deleted');
select pg_temp.assert(not exists (select 1 from auth.users where id = :'doomed'), 'the sign-in record is deleted');

-- Only admins can delete: staff, Student accounts, pending Users and anon are refused.
select pg_temp.create_user('pending') as target \gset
select pg_temp.act_as_staff();
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'target'), 'staff cannot delete a User', '42501');
select pg_temp.act_as_student_role();
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'target'), 'a student-role User cannot delete a User', '42501');
select pg_temp.act_as_pending();
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'target'), 'a pending User cannot delete a User', '42501');
select pg_temp.act_as(:'target');
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'target'), 'a pending User cannot delete themselves', '42501');
select pg_temp.act_as_anon();
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'target'), 'anon cannot delete a User', '42501');
select pg_temp.act_as_owner();
select pg_temp.assert(exists (select 1 from auth.users where id = :'target'), 'refused callers delete nothing');

-- Only pending Users can be deleted: a User with access must lose it first.
select pg_temp.create_user('student') as student_user \gset
select pg_temp.create_user('staff') as staff_user \gset
select pg_temp.create_user('admin') as other_admin \gset
select pg_temp.act_as_admin() as admin \gset
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'student_user'), 'a student-role User cannot be deleted', '55000');
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'staff_user'), 'a staff User cannot be deleted', '55000');
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'other_admin'), 'another admin cannot be deleted', '55000');
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'admin'), 'an admin cannot delete themselves', '55000');
select pg_temp.act_as_owner();
select pg_temp.assert_eq(
  (select count(*) from public.profiles where id in (:'student_user', :'staff_user', :'other_admin', :'admin')),
  4::bigint, 'Users with access are kept');

-- A User that doesn't exist (e.g. another admin deleted it first).
select pg_temp.act_as_admin();
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', gen_random_uuid()), 'deleting a missing User fails', 'P0002');
select pg_temp.assert_raises(format('select public.delete_pending_user(%L)', :'doomed'), 'deleting an already deleted User fails', 'P0002');

-- Signing in again with the same Google account starts over as a new pending User.
select pg_temp.act_as_owner();
insert into auth.users (id, email, raw_user_meta_data, aud, role)
values (gen_random_uuid(), 'test-' || :'doomed' || '@example.test', '{"full_name": "Back again"}', 'authenticated', 'authenticated')
returning id as returned \gset
select pg_temp.assert_rows(
  format('select role::text, full_name from public.profiles where id = %L', :'returned'),
  $$select 'pending', 'Back again'$$,
  'a deleted User who signs in again is a new pending User');
