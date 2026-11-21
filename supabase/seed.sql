-- Development seed data, loaded by `pnpm db:reset` (supabase db reset) on the local stack.
-- Safe to run only on an empty dev database. Never run it against production.
--
-- Ids are explicit so dev URLs are predictable. Facility (1) and Uni (2) and the app_settings row
-- come from the migrations. Weekdays: 1 = Mon … 7 = Sun. One-off entries are placed relative to
-- the day of the reset, in the app's time zone, so the board always has something to show.

-- ─────────────────────────────────────────────────────────────
-- Dev logins (the "Dev only" form on /login), email / password:
--   admin@example.test    / admin     admin
--   staff@example.test    / staff     staff
--   student@example.test  / student   student account, linked to Mia Hoffmann
-- The passwords are shorter than Auth's minimum length; that only applies when setting one.
-- ─────────────────────────────────────────────────────────────
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt(u.password, extensions.gen_salt('bf')), now(),
       '{"provider": "email", "providers": ["email"]}', jsonb_build_object('full_name', u.full_name), now(), now(),
       '', '', '', ''
from (values
  ('00000000-0000-0000-0000-00000000a001'::uuid, 'admin@example.test',   'admin',   'Dev Admin'),
  ('00000000-0000-0000-0000-00000000a002'::uuid, 'staff@example.test',   'staff',   'Dev Staff'),
  ('00000000-0000-0000-0000-00000000a003'::uuid, 'student@example.test', 'student', 'Mia Hoffmann')
) as u(id, email, password, full_name);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, 'email',
       jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), now(), now(), now()
from auth.users;

-- The new-user trigger created the profiles as `pending`; the student link is set further down.
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000a001';
update public.profiles set role = 'staff' where id = '00000000-0000-0000-0000-00000000a002';

-- ─────────────────────────────────────────────────────────────
-- Locations
-- ─────────────────────────────────────────────────────────────
update public.locations set color = '#64748b' where role = 'facility';
update public.locations set color = '#2563eb', address = 'Universitätsplatz 1' where role = 'uni';

insert into public.locations (id, name, kind, address, color) overriding system value values
  (3, 'Sports hall',   'internal', null,               '#16a34a'),
  (4, 'Study room',    'internal', null,               '#ea580c'),
  (5, 'Music room',    'internal', null,               '#db2777'),
  (6, 'Swimming pool', 'external', 'Badstraße 12',     '#0891b2'),
  (7, 'Doctor',        'external', null,               '#dc2626'),
  (8, 'Home',          'external', null,               '#7c3aed');

-- ─────────────────────────────────────────────────────────────
-- Seasons and settings
-- ─────────────────────────────────────────────────────────────
insert into public.seasons (id, name, sort_order) overriding system value values
  (1, 'Winter', 1),
  (2, 'Summer', 2);

update public.app_settings set active_season_id = 1;

-- ─────────────────────────────────────────────────────────────
-- Students: 12, each with a different week
-- ─────────────────────────────────────────────────────────────
insert into public.students (id, first_name, last_name, notes, outside_paused) overriding system value values
  (1,  'Anna',   'Becker',   null,                                         false),
  (2,  'Jonas',  'Schmidt',  null,                                         false),
  (3,  'Lea',    'Wagner',   'Allergic to nuts.',                          false),
  (4,  'Emir',   'Yilmaz',   null,                                         false),
  (5,  'Mia',    'Hoffmann', 'Has a student account (student@example.test).', false),
  (6,  'Can',    'Demir',    null,                                         false),
  (7,  'Sofia',  'Rossi',    null,                                         false),
  (8,  'Lukas',  'Meyer',    null,                                         false),
  (9,  'Elif',   'Kaya',     null,                                         false),
  (10, 'Noah',   'Fischer',  'Gap year: no uni plan.',                     false),
  (11, 'Zeynep', 'Arslan',   null,                                         false),
  (12, 'Ben',    'Weber',    'Internship this term: uni plan paused.',     true);

update public.profiles set role = 'student', student_id = 5 where id = '00000000-0000-0000-0000-00000000a003';

-- Uni plans. Entries have no location: during them the student is at Uni.
insert into public.student_schedule_entries (student_id, weekday, start_time, end_time, title) values
  -- Anna: early mornings, Mon–Fri
  (1, 1, '08:15', '13:15', 'Medicine'),
  (1, 2, '08:15', '13:15', 'Medicine'),
  (1, 3, '08:15', '13:15', 'Medicine'),
  (1, 4, '08:15', '13:15', 'Medicine'),
  (1, 5, '08:15', '11:30', 'Medicine'),
  -- Jonas: late starts, Mon–Thu
  (2, 1, '10:00', '15:30', 'Computer science'),
  (2, 2, '10:00', '15:30', 'Computer science'),
  (2, 3, '11:00', '16:30', 'Computer science'),
  (2, 4, '10:00', '14:00', 'Computer science'),
  -- Lea: short mornings, Mon–Fri
  (3, 1, '08:00', '10:00', 'Biology'),
  (3, 2, '08:00', '12:30', 'Biology'),
  (3, 3, '08:00', '10:00', 'Biology'),
  (3, 4, '08:00', '12:30', 'Biology'),
  (3, 5, '08:00', '10:00', 'Biology'),
  -- Emir: long Mon/Wed, short Fri
  (4, 1, '09:00', '17:00', 'Mechanical engineering'),
  (4, 3, '09:00', '17:00', 'Mechanical engineering'),
  (4, 5, '09:00', '12:00', 'Workshop'),
  -- Mia: split days with a lunch break back at the facility
  (5, 1, '08:00', '12:00', 'Law'),
  (5, 1, '14:00', '17:30', 'Law tutorial'),
  (5, 3, '08:00', '12:00', 'Law'),
  (5, 3, '14:00', '17:30', 'Law tutorial'),
  (5, 5, '10:00', '12:00', 'Law'),
  -- Can: two full days
  (6, 2, '09:00', '16:00', 'Economics'),
  (6, 4, '09:00', '16:00', 'Economics'),
  -- Sofia: afternoons, Mon–Thu
  (7, 1, '12:00', '18:00', 'Architecture'),
  (7, 2, '12:00', '18:00', 'Architecture'),
  (7, 3, '13:00', '18:00', 'Architecture'),
  (7, 4, '12:00', '16:00', 'Architecture'),
  -- Lukas: Mon/Wed/Fri mornings plus a Tuesday evening lab
  (8, 1, '08:30', '11:45', 'Chemistry'),
  (8, 2, '13:00', '19:00', 'Chemistry lab'),
  (8, 3, '08:30', '11:45', 'Chemistry'),
  (8, 5, '08:30', '11:45', 'Chemistry'),
  -- Elif: irregular, one late Thursday
  (9, 1, '10:00', '14:00', 'Psychology'),
  (9, 2, '08:00', '10:00', 'Statistics'),
  (9, 2, '12:00', '16:00', 'Psychology'),
  (9, 4, '14:00', '20:00', 'Psychology'),
  -- Noah: no uni plan
  -- Zeynep: two hours every weekday plus a Saturday seminar
  (11, 1, '08:00', '10:00', 'Mathematics'),
  (11, 2, '08:00', '10:00', 'Mathematics'),
  (11, 3, '08:00', '10:00', 'Mathematics'),
  (11, 4, '08:00', '10:00', 'Mathematics'),
  (11, 5, '08:00', '10:00', 'Mathematics'),
  (11, 6, '09:00', '13:00', 'Seminar'),
  -- Ben: a regular plan, but paused (outside_paused), so the board ignores it
  (12, 1, '09:30', '13:00', 'Business'),
  (12, 2, '09:30', '13:00', 'Business'),
  (12, 3, '09:30', '13:00', 'Business'),
  (12, 4, '09:30', '13:00', 'Business'),
  (12, 5, '09:30', '13:00', 'Business');

-- ─────────────────────────────────────────────────────────────
-- Activity groups and their Winter plans
-- ─────────────────────────────────────────────────────────────
insert into public.groups (id, name, color, description) overriding system value values
  (1, 'Football',   '#16a34a', 'Training twice a week in the sports hall.'),
  (2, 'Study hall', '#ea580c', 'Supervised homework time.'),
  (3, 'Choir',      '#db2777', null),
  (4, 'Swimming',   '#0891b2', 'At the public pool.');

insert into public.group_members (group_id, student_id) values
  (1, 2), (1, 4), (1, 6), (1, 10),
  (2, 1), (2, 3), (2, 8), (2, 10), (2, 11),
  (3, 3), (3, 5), (3, 9),
  (4, 4), (4, 7), (4, 12);

insert into public.group_schedule_entries (group_id, season_id, weekday, start_time, end_time, location_id, title) values
  (1, 1, 2, '16:30', '18:00', 3, 'Football training'),
  (1, 1, 4, '16:30', '18:00', 3, 'Football training'),
  (1, 1, 6, '10:00', '12:00', 3, 'Match'),
  (2, 1, 1, '15:00', '16:30', 4, 'Homework'),
  (2, 1, 2, '15:00', '16:30', 4, 'Homework'),
  (2, 1, 3, '15:00', '16:30', 4, 'Homework'),
  (2, 1, 4, '15:00', '16:30', 4, 'Homework'),
  (3, 1, 3, '18:00', '19:30', 5, 'Choir rehearsal'),
  (4, 1, 1, '19:00', '20:00', 6, 'Swimming'),
  (4, 1, 5, '17:00', '18:30', 6, 'Swimming'),
  -- Summer season (not active): football moves outdoors to the evening.
  (1, 2, 2, '18:00', '19:30', 3, 'Football training'),
  (1, 2, 4, '18:00', '19:30', 3, 'Football training');

-- ─────────────────────────────────────────────────────────────
-- One-off entries, relative to today in the app's time zone
-- ─────────────────────────────────────────────────────────────
insert into public.student_exceptions (student_id, starts_at, ends_at, location_id, title, note)
select e.student_id,
       (today + e.start_offset) at time zone tz,
       (today + e.end_offset) at time zone tz,
       e.location_id, e.title, e.note
from (select timezone as tz, date_trunc('day', now() at time zone timezone) as today from public.app_settings) s
cross join (values
  -- Lea at the doctor this morning
  (3,  interval '10 hours',          interval '11 hours 30 minutes', 7, 'Doctor',       'Dentist appointment'),
  -- Can home from tomorrow evening for two nights
  (6,  interval '1 day 17 hours',    interval '3 days 18 hours',     8, 'Weekend home', null),
  -- Noah helps in the sports hall this afternoon
  (10, interval '13 hours',          interval '15 hours',            3, 'Sports hall setup', null),
  -- Sofia stayed home last week (ended, still listed for a few days)
  (7,  interval '-6 days',           interval '-4 days',             8, 'Sick at home', null)
) as e(student_id, start_offset, end_offset, location_id, title, note);

-- ─────────────────────────────────────────────────────────────
-- Explicit ids bypass the identity sequences, so move them past the seeded rows.
-- ─────────────────────────────────────────────────────────────
select setval(pg_get_serial_sequence('public.locations', 'id'), (select max(id) from public.locations));
select setval(pg_get_serial_sequence('public.seasons', 'id'), (select max(id) from public.seasons));
select setval(pg_get_serial_sequence('public.students', 'id'), (select max(id) from public.students));
select setval(pg_get_serial_sequence('public.groups', 'id'), (select max(id) from public.groups));
