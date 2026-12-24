-- Duties' part of the catalogue of functions clients may call: see ../client_functions.sql.
insert into pg_temp.client_functions (signature, who) values
  ('duties_privileged_op(text, oid)', 'helper'),

  ('duty_plan_overview()', 'student'),
  ('my_duties()', 'student'),

  ('add_duty_fair_assignment(bigint, bigint, bigint)', 'staff'),
  ('create_duty_plan_draft(bigint, text)', 'staff'),
  ('delete_archived_duty_plan(bigint, timestamptz)', 'staff'),
  ('delete_planned_round(bigint, timestamptz)', 'staff'),
  ('edit_published_duty_plan(bigint, timestamptz, text, timestamptz, jsonb)', 'staff'),
  ('publish_duty_plan_draft()', 'staff'),
  ('publish_planned_round_now(bigint, timestamptz)', 'staff'),
  ('record_duty_plan_past_round(text, timestamptz, jsonb)', 'staff'),
  ('schedule_duty_plan_draft(timestamptz)', 'staff'),
  ('set_draft_student_duties(bigint, bigint, bigint[])', 'staff'),
  ('unschedule_planned_round(bigint, timestamptz)', 'staff'),

  ('delete_duty_area(bigint)', 'facility_admin'),
  ('move_duty_area(bigint, boolean)', 'facility_admin'),
  ('move_duty_type(bigint, boolean)', 'facility_admin'),
  ('retire_duty_type(bigint, boolean)', 'facility_admin');

insert into pg_temp.client_functions (signature, who, guest_test) values
  ('undo_duty_fair_assign(bigint, bigint[], bigint[])', 'staff', 'duties/undo_fair_assign.test.sql');
