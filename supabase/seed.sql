-- Development seed data. Safe to run only on an empty dev database.

-- Facility and Uni (the system locations) are created by the migrations.
update public.locations set color = '#64748b' where role = 'facility';
update public.locations set color = '#2563eb', address = 'Universitätsplatz 1' where role = 'uni';

-- Custom locations, used by group plans and one-off entries.
insert into public.locations (id, name, kind, address, color) values
  ('00000000-0000-0000-0000-00000000a004', 'Sports hall',       'internal', null,              '#16a34a'),
  ('00000000-0000-0000-0000-00000000a005', 'Study room',        'internal', null,              '#ea580c'),
  ('00000000-0000-0000-0000-00000000a006', 'Doctor',            'external', null,              '#dc2626'),
  ('00000000-0000-0000-0000-00000000a007', 'Home',              'external', null,              '#7c3aed');

insert into public.seasons (id, name, sort_order) values
  ('00000000-0000-0000-0000-00000000b001', 'Winter', 1),
  ('00000000-0000-0000-0000-00000000b002', 'Summer', 2);

update public.app_settings set active_season_id = '00000000-0000-0000-0000-00000000b001';

insert into public.students (id, first_name, last_name) values
  ('00000000-0000-0000-0000-00000000c001', 'Anna',  'Becker'),
  ('00000000-0000-0000-0000-00000000c002', 'Jonas', 'Schmidt'),
  ('00000000-0000-0000-0000-00000000c003', 'Lea',   'Wagner'),
  ('00000000-0000-0000-0000-00000000c004', 'Emir',  'Yilmaz');

insert into public.groups (id, name, color) values
  ('00000000-0000-0000-0000-00000000d001', 'Football',     '#16a34a'),
  ('00000000-0000-0000-0000-00000000d002', 'Study hall',   '#ea580c');

insert into public.group_members (group_id, student_id) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c001'),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000c004'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c001'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c002'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000c003');

-- Uni plans: Mon–Fri lectures. Entries have no location: the student is at Uni.
insert into public.student_schedule_entries (student_id, weekday, start_time, end_time, title)
select s.id, d, s.start_t, s.end_t, null
from (values
  ('00000000-0000-0000-0000-00000000c001'::uuid, time '08:15', time '13:15'),
  ('00000000-0000-0000-0000-00000000c002'::uuid, time '10:00', time '15:30'),
  ('00000000-0000-0000-0000-00000000c003'::uuid, time '08:00', time '12:30'),
  ('00000000-0000-0000-0000-00000000c004'::uuid, time '09:00', time '14:00')
) as s(id, start_t, end_t)
cross join generate_series(1, 5) as d;

-- Group plans (Winter season).
insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id, title) values
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000b001', 2, '16:00', '17:30', '00000000-0000-0000-0000-00000000a004', 'Football training'),
  ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000b001', 4, '16:00', '17:30', '00000000-0000-0000-0000-00000000a004', 'Football training'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 1, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 2, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 3, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework'),
  ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000b001', 4, '15:00', '16:30', '00000000-0000-0000-0000-00000000a005', 'Homework');
