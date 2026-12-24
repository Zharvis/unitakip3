-- Attendance's part of the catalogue of functions clients may call: see ../client_functions.sql.
insert into pg_temp.client_functions (signature, who) values
  ('can_take_roll_calls()', 'helper'),
  ('taker_may_use_roll_call(text, timestamptz)', 'helper'),

  ('batch_update_roll_call_marks(jsonb)', 'roll_call_taker'),
  ('roll_call_candidates()', 'roll_call_taker'),
  ('roll_call_groups()', 'roll_call_taker'),
  ('roll_call_lists_used()', 'roll_call_taker'),
  ('set_roll_call_students(bigint, text, text, jsonb)', 'roll_call_taker'),
  ('start_roll_call(bigint, text, text, jsonb, boolean)', 'roll_call_taker'),

  ('my_attendance(timestamptz)', 'student'),
  ('my_rate_levels()', 'student'),

  ('roll_call_blocks(bigint, bigint)', 'staff'),
  ('roll_call_mark_weights()', 'staff'),

  ('move_roll_call_mark(bigint, boolean)', 'facility_admin'),
  ('move_roll_call_title(bigint, boolean)', 'facility_admin'),
  ('set_roll_call_mark_locations(bigint, bigint[])', 'facility_admin');

insert into pg_temp.client_functions (signature, who, args) values
  ('saved_mark_counts(timestamptz, timestamptz)', 'staff', '''2000-01-01'', ''2100-01-01''');

insert into pg_temp.client_functions (signature, who, guest_test)
select f, 'roll_call_taker', 'attendance/attendance_tenant_isolation.test.sql'
from unnest(array[
  'can_use_roll_call(bigint)',
  'copy_roll_call(bigint, jsonb, bigint)',
  'location_in_facility(bigint, bigint)',
  'record_roll_call_working_on(bigint)',
  'roll_call_prefill_mark(text, bigint, bigint)',
  'roll_call_roster(bigint)',
  'roll_call_starter_name(bigint)',
  'roll_call_titles_used_today(bigint)',
  'roll_calls_used_today(bigint)',
  'roll_calls_working_on(bigint[])',
  'save_roll_call(bigint)',
  'set_roll_call_date(bigint, timestamptz)',
  'student_is_active(bigint)'
]) f;

insert into pg_temp.client_functions (signature, who, guest_test) values
  ('update_roll_call_mark(bigint, text, text, text, boolean, smallint, boolean, bigint[], boolean)', 'facility_admin',
   'attendance/attendance_tenant_isolation.test.sql');
