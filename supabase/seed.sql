-- Development seed data. Safe to run only on an empty dev database.

insert into public.locations (id, name, kind, address, color, is_default) values
  ('00000000-0000-0000-0000-00000000a001', 'Facility',          'internal', null,              '#64748b', true),
  ('00000000-0000-0000-0000-00000000a002', 'Gymnasium Nord',    'external', 'Schulstraße 1',   '#2563eb', false),
  ('00000000-0000-0000-0000-00000000a003', 'Realschule Mitte',  'external', 'Marktplatz 5',    '#7c3aed', false),
  ('00000000-0000-0000-0000-00000000a004', 'Sports hall',       'internal', null,              '#16a34a', false),
  ('00000000-0000-0000-0000-00000000a005', 'Study room',        'internal', null,              '#ea580c', false),
  ('00000000-0000-0000-0000-00000000a006', 'Doctor',            'external', null,              '#dc2626', false);

insert into public.seasons (id, name, sort_order) values
  ('00000000-0000-0000-0000-00000000b001', 'Winter', 1),
  ('00000000-0000-0000-0000-00000000b002', 'Summer', 2);

update public.app_settings set active_season_id = '00000000-0000-0000-0000-00000000b001';

insert into public.students (id, first_name, last_name, class_label) values
  ('00000000-0000-0000-0000-00000000c001', 'Anna',  'Becker',  '9b'),
  ('00000000-0000-0000-0000-00000000c002', 'Jonas', 'Schmidt', '10a'),
  ('00000000-0000-0000-0000-00000000c003', 'Lea',   'Wagner',  '8c'),
  ('00000000-0000-0000-0000-00000000c004', 'Emir',  'Yilmaz',  '9a');

insert into public.groups (id, name, color) values
  ('00000000-0000-0000-0000-00000000d001', 'Football',     '#16a34a'),
  ('00000000-0000-0000-0000-00000000d002', 'Study hall',   '#ea580c');

insert into public.group_members (group_id, student_id) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c001'),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c004'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c001'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c002'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c003');

-- Individual weekly plans: Mon–Fri outside school.
insert into public.student_schedule_entries (student_id, weekday, start_time, end_time, location_id, title)
select s.id, d, s.start_t, s.end_t, s.loc, 'School'
from (values
  ('00000000-0000-0000-0000-00000000c001'::uuid, time '07:45', time '13:15', '00000000-0000-0000-0000-00000000a002'::uuid),
  ('00000000-0000-0000-0000-00000000c002'::uuid, time '08:00', time '15:30', '00000000-0000-0000-0000-00000000a002'::uuid),
  ('00000000-0000-0000-0000-00000000c003'::uuid, time '07:50', time '12:30', '00000000-0000-0000-0000-00000000a003'::uuid),
  ('00000000-0000-0000-0000-00000000c004'::uuid, time '08:00', time '14:00', '00000000-0000-0000-0000-00000000a003'::uuid)
) as s(id, start_t, end_t, loc)
cross join generate_series(1, 5) as d;

-- Group plans (Winter season).
insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id, title) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000b001', 2, '16:00', '17:30', '00000000-0000-0000-0000-00000000a004', 'Football training'),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000b001', 4, '16:00', '17:30', '00000000-0000-0000-0000-00000000a004', 'Football training'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 1, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 2, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 3, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 4, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework');
