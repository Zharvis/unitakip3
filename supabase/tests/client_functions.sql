-- The catalogue of functions clients may call: every non-trigger function in `public` that
-- `authenticated` can execute, and who may use it. scripts/test-db.mjs loads this file and each
-- Module's `<id>/client_functions.sql` before every test file; client_functions.test.sql fails when
-- the catalogue and the database differ, and checks that each function not meant for Guests gives a
-- Guest nothing.
--
-- This file declares the Core's functions, a Module's file its own (ADR 0003).
--
-- A new function that clients call, or that an RLS policy or an invoker function calls for them:
-- 1. Declare it with who may use it, the class (`who`) its own checks or RLS enforce:
--      helper           says only who the caller is or compares its arguments, reads no one's data
--      any_user         every User with access, Guests included (ADR 0021). A Module's function for
--                       Guests goes here, checks has_module_access() and is tested with its Module
--      pending          a User in the waiting room
--      staff_or_student staff and Student accounts
--      roll_call_taker  staff and Roll call takers
--      student          Student accounts, for themselves
--      staff            staff (Facility admins included)
--      facility_admin, system_admin
-- 2. For every class but helper and any_user, the test calls it as a Guest and as someone of the
--    class, with null arguments (defaults where it has them). That counts only when the same call
--    does more for the class: the Guest is refused (42501) and the class isn't, or the Guest gets
--    nothing and the class gets something from the seeded data.
-- 3. When the test says such a call proves nothing, give arguments that do in `args` (no ids: they
--    aren't fixed). Otherwise write a test that calls it as a Guest with real ids, and name that
--    file in `guest_test`.
-- A function clients shouldn't call isn't declared: revoke its execute instead.
create temp table client_functions (
  signature  text not null, -- as in `name(bigint, timestamptz)`, so overloads are told apart
  who        text not null check (who in ('helper', 'any_user', 'pending', 'staff_or_student', 'roll_call_taker',
                                          'student', 'staff', 'facility_admin', 'system_admin')),
  args       text,
  guest_test text,
  check (args is null or guest_test is null)
);

insert into pg_temp.client_functions (signature, who) values
  ('current_facility_id()', 'helper'),
  ('current_student_id()', 'helper'),
  ('has_any_module_access()', 'helper'),
  ('has_module_access(text)', 'helper'),
  ('is_facility_admin()', 'helper'),
  ('is_roll_call_taker()', 'helper'),
  ('is_staff()', 'helper'),
  ('is_system_admin()', 'helper'),

  ('finish_onboarding()', 'any_user'),
  ('upsert_push_subscription(text, text, text, text)', 'any_user'),

  ('join_facility_by_code(text)', 'pending'),
  ('leave_facility()', 'pending'),

  ('set_student_clubs(bigint, bigint[])', 'staff'),
  ('set_student_group(bigint[], bigint)', 'staff'),

  ('get_facility_code()', 'facility_admin'),
  ('regenerate_facility_code()', 'facility_admin'),
  ('remove_pending_user_from_facility(uuid)', 'facility_admin'),
  ('set_guest_modules(uuid, text[], boolean)', 'facility_admin'),
  ('set_guest_name(uuid, text)', 'facility_admin'),

  ('create_facility(text, bigint)', 'system_admin'),
  ('system_delete_unassigned_pending_user(uuid)', 'system_admin'),
  ('system_get_facility(text)', 'system_admin'),
  ('system_list_admins_and_unassigned()', 'system_admin'),
  ('system_list_facilities()', 'system_admin'),
  ('system_list_facility_users(bigint)', 'system_admin'),
  ('system_regenerate_facility_code(bigint)', 'system_admin'),
  ('system_rename_facility(bigint, text)', 'system_admin'),
  ('system_set_facility_active(bigint, boolean)', 'system_admin'),
  ('system_set_facility_user_role(bigint, uuid, text)', 'system_admin'),
  ('system_set_system_admin_role(uuid, boolean)', 'system_admin');

insert into pg_temp.client_functions (signature, who, guest_test) values
  ('announcement_author_names(bigint[])', 'staff_or_student', 'announcements.test.sql'),
  ('student_notes(bigint)', 'staff', 'access_by_role.test.sql');
