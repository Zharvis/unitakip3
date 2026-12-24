-- Schedules' part of the catalogue of functions clients may call: see ../client_functions.sql.
insert into pg_temp.client_functions (signature, who) values
  ('board_at(timestamptz)', 'staff_or_student'),
  ('board_week(timestamptz)', 'staff_or_student'),
  ('holiday_at(timestamptz)', 'staff_or_student'),
  ('uni_plan_last_changed(bigint)', 'staff_or_student'),

  ('submit_uni_plan(jsonb)', 'student'),

  ('activate_group_plan_archive(bigint, text, boolean)', 'staff'),
  ('archive_group_plan(bigint, text)', 'staff'),
  ('confirm_uni_plan_submission(bigint)', 'staff'),
  ('reject_uni_plan_submission(bigint, text)', 'staff');

-- A fixed Monday morning: whether anything comes next depends on the time.
insert into pg_temp.client_functions (signature, who, args) values
  ('board_next(timestamptz)', 'staff_or_student', '''2097-01-07 07:00+01''');

insert into pg_temp.client_functions (signature, who, guest_test) values
  ('travel_windows()', 'staff_or_student', 'schedules/travel_time.test.sql'),
  ('withdraw_uni_plan_submission(bigint)', 'student', 'schedules/uni_plan_submission.test.sql');
