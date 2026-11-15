-- Development seed data. Safe to run only on an empty dev database.

-- Facility and Uni (the system locations) are created by the migrations.
update public.locations set color = '#64748b' where role = 'facility';
update public.locations set color = '#2563eb', address = 'Universitätsplatz 1' where role = 'uni';

-- Custom locations, used by group plans and one-off entries.
-- Ids are explicit so dev URLs are predictable (Facility = 1 and Uni = 2 come from the migrations).
insert into public.locations (id, name, kind, address, color) overriding system value values
  (3, 'Sports hall',       'internal', null,              '#16a34a'),
  (4, 'Study room',        'internal', null,              '#ea580c'),
  (5, 'Doctor',            'external', null,              '#dc2626'),
  (6, 'Home',              'external', null,              '#7c3aed');

insert into public.seasons (id, name, sort_order) overriding system value values
  (1, 'Winter', 1),
  (2, 'Summer', 2);

update public.app_settings set active_season_id = 1;

insert into public.students (id, first_name, last_name) overriding system value values
  (1, 'Anna',  'Becker'),
  (2, 'Jonas', 'Schmidt'),
  (3, 'Lea',   'Wagner'),
  (4, 'Emir',  'Yilmaz');

insert into public.groups (id, name, color) overriding system value values
  (1, 'Football',     '#16a34a'),
  (2, 'Study hall',   '#ea580c');

insert into public.group_members (group_id, student_id) values
  (1, 1),
  (1, 4),
  (2, 1),
  (2, 2),
  (2, 3);

-- Uni plans: Mon–Fri lectures. Entries have no location: the student is at Uni.
insert into public.student_schedule_entries (student_id, weekday, start_time, end_time, title)
select s.id, d, s.start_t, s.end_t, null
from (values
  (1, time '08:15', time '13:15'),
  (2, time '10:00', time '15:30'),
  (3, time '08:00', time '12:30'),
  (4, time '09:00', time '14:00')
) as s(id, start_t, end_t)
cross join generate_series(1, 5) as d;

-- Group plans (Winter season).
insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id, title) values
  (1, 1, 2, '16:00', '17:30', 3, 'Football training'),
  (1, 1, 4, '16:00', '17:30', 3, 'Football training'),
  (2, 1, 1, '15:00', '16:30', 4, 'Homework'),
  (2, 1, 2, '15:00', '16:30', 4, 'Homework'),
  (2, 1, 3, '15:00', '16:30', 4, 'Homework'),
  (2, 1, 4, '15:00', '16:30', 4, 'Homework');

-- Explicit ids bypass the identity sequences, so move them past the seeded rows.
select setval(pg_get_serial_sequence('public.locations', 'id'), (select max(id) from public.locations));
select setval(pg_get_serial_sequence('public.seasons', 'id'), (select max(id) from public.seasons));
select setval(pg_get_serial_sequence('public.students', 'id'), (select max(id) from public.students));
select setval(pg_get_serial_sequence('public.groups', 'id'), (select max(id) from public.groups));
