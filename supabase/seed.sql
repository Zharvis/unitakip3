-- Development seed data, loaded by `pnpm db:reset` (supabase db reset) on the local stack.
-- Safe to run only on an empty dev database. Never run it against production.
--
-- Ids are explicit so dev URLs are predictable. Facility (1) and Uni (2) and the settings rows
-- come from the migrations. Weekdays: 1 = Mon … 7 = Sun. One-off entries are placed relative to
-- the day of the reset, in Berlin time (the facility's time), so the board always has something to show.

-- ─────────────────────────────────────────────────────────────
-- Dev logins (the "Dev only" buttons on /login, listed in lib/dev-auth.ts), email / password:
--   admin@example.test    / admin     facility_admin
--   system@example.test   / system    system_admin (platform-only, facility_id = null)
--   staff@example.test    / staff     staff
--   student@example.test  / student   student account, linked to Mia Hoffmann
--   student3@example.test / student3  student account, linked to Anna Becker
--   taker@example.test    / taker     student account, linked to Jonas Schmidt, Roll call taker
--   admin2@example.test   / admin2    facility_admin of the Second Facility
--   student2@example.test / student2  student account in the Second Facility, linked to Paul Richter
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
  ('00000000-0000-0000-0000-00000000a000'::uuid, 'system@example.test',  'system',  'Dev System Admin'),
  ('00000000-0000-0000-0000-00000000a001'::uuid, 'admin@example.test',   'admin',   'Dev Facility Admin'),
  ('00000000-0000-0000-0000-00000000a002'::uuid, 'staff@example.test',   'staff',   'Dev Staff'),
  ('00000000-0000-0000-0000-00000000a003'::uuid, 'student@example.test', 'student', 'Mia Hoffmann'),
  ('00000000-0000-0000-0000-00000000a004'::uuid, 'student3@example.test', 'student3', 'Anna Becker'),
  ('00000000-0000-0000-0000-00000000a005'::uuid, 'taker@example.test',    'taker',    'Jonas Schmidt'),
  ('00000000-0000-0000-0000-00000000a006'::uuid, 'admin2@example.test',   'admin2',   'Dev Facility Admin 2'),
  ('00000000-0000-0000-0000-00000000a007'::uuid, 'student2@example.test', 'student2', 'Paul Richter')
) as u(id, email, password, full_name);

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, 'email',
       jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), now(), now(), now()
from auth.users;

-- The new-user trigger created the profiles as `pending` without a Facility; promote the seeded
-- dev accounts (keeping system_admin platform-only with facility_id = null).
update public.profiles
set role = 'system_admin',
    facility_id = null
where id = '00000000-0000-0000-0000-00000000a000';
update public.profiles
set role = 'facility_admin',
    facility_id = (select id from public.facilities order by id limit 1)
where id = '00000000-0000-0000-0000-00000000a001';
update public.profiles
set role = 'staff',
    facility_id = (select id from public.facilities order by id limit 1)
where id = '00000000-0000-0000-0000-00000000a002';

-- ─────────────────────────────────────────────────────────────
-- Locations
-- ─────────────────────────────────────────────────────────────
update public.locations set color = '#717171'
where role = 'facility' and facility_id = (select id from public.facilities order by id limit 1);
update public.locations set color = '#2e76b4'
where role = 'uni' and facility_id = (select id from public.facilities order by id limit 1);

insert into public.locations (id, facility_id, name, color) overriding system value
select l.id, (select id from public.facilities order by id limit 1), l.name, l.color
from (values
  (3, 'Sports hall',   '#4b853e'),
  (4, 'Study room',    '#b65928'),
  (5, 'Music room',    '#ad4b71'),
  (6, 'Swimming pool', '#068683'),
  (7, 'Doctor',        '#b94644'),
  (8, 'Home',          '#7e5db1')
) as l(id, name, color);

-- ─────────────────────────────────────────────────────────────
-- Students: 12, each with a different week
-- ─────────────────────────────────────────────────────────────
insert into public.students (id, facility_id, first_name, last_name, notes, outside_paused) overriding system value
select s.id, (select id from public.facilities order by id limit 1), s.first_name, s.last_name, s.notes, s.outside_paused
from (values
  (1,  'Anna',   'Becker',   'Has a student account (student3@example.test).', false),
  (2,  'Jonas',  'Schmidt',  'Roll call taker (taker@example.test).',      false),
  (3,  'Lea',    'Wagner',   'Allergic to nuts.',                          false),
  (4,  'Emir',   'Yilmaz',   null,                                         false),
  (5,  'Mia',    'Hoffmann', 'Has a student account (student@example.test).', false),
  (6,  'Can',    'Demir',    null,                                         false),
  (7,  'Sofia',  'Rossi',    null,                                         false),
  (8,  'Lukas',  'Meyer',    null,                                         false),
  (9,  'Elif',   'Kaya',     null,                                         false),
  (10, 'Noah',   'Fischer',  'Gap year: no uni plan.',                     false),
  (11, 'Zeynep', 'Arslan',   null,                                         false),
  (12, 'Ben',    'Weber',    'Internship this term: uni plan paused.',     true)
) as s(id, first_name, last_name, notes, outside_paused);

update public.profiles
set role = 'student',
    student_id = 5,
    facility_id = (select id from public.facilities order by id limit 1)
where id = '00000000-0000-0000-0000-00000000a003';
update public.profiles
set role = 'student',
    student_id = 1,
    facility_id = (select id from public.facilities order by id limit 1)
where id = '00000000-0000-0000-0000-00000000a004';
update public.profiles
set role = 'student',
    student_id = 2,
    facility_id = (select id from public.facilities order by id limit 1)
where id = '00000000-0000-0000-0000-00000000a005';
-- A separate update: changing the role or link withdraws the grant (keep_student_link).
update public.profiles
set roll_call_taker = true
where id = '00000000-0000-0000-0000-00000000a005';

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
-- Groups and Clubs and their active weekly plans (plus an Archived plan on Football). A student
-- is in at most one Group (Study hall) and any number of Clubs.
-- ─────────────────────────────────────────────────────────────
insert into public.groups (id, facility_id, name, color, description, kind) overriding system value
select g.id, (select id from public.facilities order by id limit 1), g.name, g.color, g.description, g.kind
from (values
  (1, 'Football',   '#4b853e', 'Training twice a week in the sports hall.', 'club'::public.group_kind),
  (2, 'Study hall', '#b65928', 'Supervised homework time.',                 'group'::public.group_kind),
  (3, 'Choir',      '#ad4b71', null,                                        'club'::public.group_kind),
  (4, 'Swimming',   '#068683', 'At the public pool.',                       'club'::public.group_kind)
) as g(id, name, color, description, kind);

insert into public.group_members (group_id, student_id) values
  (1, 2), (1, 4), (1, 6), (1, 10),
  (2, 1), (2, 3), (2, 8), (2, 10), (2, 11),
  (3, 3), (3, 5), (3, 9),
  (4, 4), (4, 7), (4, 12);

insert into public.group_schedule_entries (group_id, weekday, start_time, end_time, location_id, title) values
  (1, 2, '16:30', '18:00', 3, 'Football training'),
  (1, 4, '16:30', '18:00', 3, 'Football training'),
  (1, 6, '10:00', '12:00', 3, 'Match'),
  (2, 1, '15:00', '16:30', 4, 'Homework'),
  (2, 2, '15:00', '16:30', 4, 'Homework'),
  (2, 3, '15:00', '16:30', 4, 'Homework'),
  (2, 4, '15:00', '16:30', 4, 'Homework'),
  (3, 3, '18:00', '19:30', 5, 'Choir rehearsal'),
  (4, 1, '19:00', '20:00', 6, 'Swimming'),
  (4, 5, '17:00', '18:30', 6, 'Swimming');

-- Archived plan on Football: summer timetable saved for later reuse.
with summer as (
  insert into public.group_plan_archives (group_id, name)
  values (1, 'Summer')
  returning id
)
insert into public.group_plan_archive_entries (archive_id, weekday, start_time, end_time, location_id, title)
select summer.id, e.weekday, e.start_time, e.end_time, e.location_id, e.title
from summer
cross join (values
  (2, '18:00'::time, '19:30'::time, 3, 'Football training'),
  (4, '18:00'::time, '19:30'::time, 3, 'Football training')
) as e(weekday, start_time, end_time, location_id, title);

-- ─────────────────────────────────────────────────────────────
-- One-off entries, relative to today in Berlin time
-- ─────────────────────────────────────────────────────────────
insert into public.student_exceptions (student_id, starts_at, ends_at, location_id, title, note)
select e.student_id,
       (today + e.start_offset) at time zone 'Europe/Berlin',
       (today + e.end_offset) at time zone 'Europe/Berlin',
       e.location_id, e.title, e.note
from (select date_trunc('day', now() at time zone 'Europe/Berlin') as today) s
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
-- Attendance: extra marks with weights and links, titles, and four weeks of saved Roll calls
-- (relative to today in Berlin time) plus one open Roll call, so the Report has data to show.
-- Present (1), absent (2) and excused (3) come from the migrations.
-- ─────────────────────────────────────────────────────────────
insert into public.roll_call_marks (id, facility_id, name, code, color, weight, position) overriding system value
select m.id, (select id from public.facilities order by id limit 1), m.name, m.code, m.color, m.weight, m.position
from (values
  (4, 'Late',   'l', '#ca8a04', 50,   4),
  (5, 'Home',   'h', '#7e5db1', null, 5),
  (6, 'At uni', 'u', '#2e76b4', null, 6),
  (7, 'Sick',   's', '#0891b2', null, 7)
) as m(id, name, code, color, weight, position);

-- Mark links: an Exception at Home prefills "Home", one at Uni prefills "At uni".
insert into public.roll_call_mark_locations (facility_id, mark_id, location_id)
select (select id from public.facilities order by id limit 1), l.mark_id, l.location_id
from (values (5, 8), (6, 2)) as l(mark_id, location_id);

insert into public.roll_call_titles (id, facility_id, name, position) overriding system value
select t.id, (select id from public.facilities order by id limit 1), t.name, t.position
from (values
  (1, 'Morning roll call', 1),
  (2, 'Study hall',        2),
  (3, 'Evening roll call', 3),
  (4, 'Night check',       4)
) as t(id, name, position);

-- Roll calls are backdated, which the app never does: their triggers stamp now() on start, save
-- and every mark. Switch them off for the seed rows, while keeping public_id assignment active.
alter table public.roll_calls disable trigger user;
alter table public.roll_calls enable trigger roll_calls_assign_public_id;
alter table public.roll_call_students disable trigger user;

-- Morning and evening every day, Study hall (its Group only) Mon–Thu, a night check Fri/Sat;
-- only those started at least 15 minutes before the reset.
create temporary table seed_roll_calls as
select row_number() over (order by x.started_at)::bigint as id, x.*
from (
  select s.title_id, s.scope_kind, s.scope_label, n as days_ago,
         extract(isodow from t.today - make_interval(days => n))::int as weekday,
         (t.today - make_interval(days => n) + s.at) at time zone 'Europe/Berlin' as started_at
  from (select date_trunc('day', now() at time zone 'Europe/Berlin') as today) t
  cross join generate_series(0, 27) as n
  cross join (values
    (1::bigint, interval '7 hours 30 minutes',  'everyone', null::text,   array[1, 2, 3, 4, 5, 6, 7]),
    (2::bigint, interval '15 hours',            'group',    'Study hall', array[1, 2, 3, 4]),
    (3::bigint, interval '21 hours 30 minutes', 'everyone', null::text,   array[1, 2, 3, 4, 5, 6, 7]),
    (4::bigint, interval '23 hours',            'everyone', null::text,   array[5, 6])
  ) as s(title_id, at, scope_kind, scope_label, weekdays)
  where extract(isodow from t.today - make_interval(days => n))::int = any(s.weekdays)
) x
where x.started_at < now() - interval '15 minutes';

-- Staff take most Roll calls, the admin every third.
insert into public.roll_calls (
  id, facility_id, title_id, status, scope_kind, scope_label, started_at, started_by, saved_at, saved_by,
  created_at, created_by, updated_at, updated_by
) overriding system value
select rc.id, (select id from public.facilities order by id limit 1), rc.title_id, 'saved', rc.scope_kind, rc.scope_label, rc.started_at, u.id,
       rc.started_at + interval '10 minutes', u.id, rc.started_at, u.id, rc.started_at + interval '10 minutes', u.id
from seed_roll_calls rc
cross join lateral (
  select case when rc.id % 3 = 0 then '00000000-0000-0000-0000-00000000a001'
              else '00000000-0000-0000-0000-00000000a002' end::uuid as id
) u;

-- Marks are a deterministic hash of (Roll call, student), skewed by how often each student
-- misses (Ben most, Mia least). Sofia's "Sick at home" Exception gave her a Prefilled "Home";
-- Can goes home at weekends; about one row in a hundred is left unmarked.
insert into public.roll_call_students (
  facility_id, roll_call_id, student_id, mark_id, note, marked_by, marked_at, mark_prefilled,
  block_label, block_source, block_location_name, block_location_color, block_location_id
)
select (select id from public.facilities order by id limit 1),
       r.roll_call_id, r.student_id, r.mark_id,
       case when r.mark_id = 4 and r.h % 4 = 0 then 'Missed the bus'
            when r.mark_id = 2 and r.h % 3 = 0 then 'Not in the room, phone off' end,
       case when r.mark_id is null or r.prefilled then null else r.taker end,
       case when r.mark_id is null then null
            when r.prefilled then r.started_at
            else r.started_at + make_interval(mins => r.h % 8) end,
       r.prefilled,
       case when r.prefilled then 'Sick at home' end,
       case when r.prefilled then 'exception' end,
       case when r.prefilled then 'Home' end,
       case when r.prefilled then '#7e5db1' end,
       case when r.prefilled then 8 end
from (
  select rc.id as roll_call_id, st.id as student_id, rc.started_at, p.started_by as taker, h.h,
         sofia_sick as prefilled,
         case
           when sofia_sick then 5
           when st.id = 6 and rc.weekday in (6, 7) then 5
           when h.h = 99 then null
           when h.h < m.miss then 2
           when h.h < m.miss + 5 then 4
           when h.h < m.miss + 7 then 3
           when h.h < m.miss + 8 then 7
           when rc.weekday in (6, 7) and h.h >= 92 then 5
           when rc.title_id = 1 and st.id in (1, 3, 11) and rc.weekday <= 5 and h.h >= 88 then 6
           else 1
         end as mark_id
  from seed_roll_calls rc
  join public.roll_calls p on p.id = rc.id
  join public.students st
    on rc.scope_kind = 'everyone'
    or st.id in (select student_id from public.group_members where group_id = 2)
  cross join lateral (select abs(hashtext(rc.id || ':' || st.id)) % 100 as h) h
  cross join lateral (select st.id = 7 and rc.days_ago in (5, 6) as sofia_sick) s
  join (values (1, 2), (2, 8), (3, 4), (4, 6), (5, 1), (6, 5), (7, 10), (8, 3), (9, 7), (10, 12), (11, 2), (12, 22))
    as m(student_id, miss) on m.student_id = st.id
  where st.is_active
) r;

-- One open, untitled Roll call started a few minutes ago, half marked.
insert into public.roll_calls (
  id, facility_id, title_id, status, scope_kind, started_at, started_by, created_at, created_by, updated_at, updated_by
) overriding system value
select (select count(*) + 1 from seed_roll_calls),
       (select id from public.facilities order by id limit 1),
       null, 'open', 'everyone', now() - interval '5 minutes',
       '00000000-0000-0000-0000-00000000a002', now() - interval '5 minutes',
       '00000000-0000-0000-0000-00000000a002', now(), '00000000-0000-0000-0000-00000000a002';

insert into public.roll_call_students (facility_id, roll_call_id, student_id, mark_id, marked_by, marked_at)
select (select id from public.facilities order by id limit 1),
       (select max(id) from public.roll_calls), s.id,
       case when s.id <= 6 then 1 end,
       case when s.id <= 6 then '00000000-0000-0000-0000-00000000a002'::uuid end,
       case when s.id <= 6 then now() - interval '3 minutes' end
from public.students s
where s.is_active;

drop table seed_roll_calls;
alter table public.roll_calls enable trigger user;
alter table public.roll_call_students enable trigger user;

-- ─────────────────────────────────────────────────────────────
-- Duties: areas and types (one retired), six archived weekly rounds, the active round published
-- three days ago, and an open draft with one Duty type left unassigned. The default area
-- "General" (1) comes from the migrations.
-- ─────────────────────────────────────────────────────────────
-- General goes last: a Duty type added in the app lands in the default area, so it shows at the end.
insert into public.duty_areas (id, facility_id, name, position) overriding system value
select a.id, (select id from public.facilities order by id limit 1), a.name, a.position
from (values
  (2, 'Kitchen',     1),
  (3, 'Hallways',    2),
  (4, 'Common room', 3)
) as a(id, name, position);
update public.duty_areas set position = 4 where is_default;

insert into public.duty_types (id, facility_id, area_id, name, code, description, position, retired_at) overriding system value
select dt.id, (select id from public.facilities order by id limit 1), dt.area_id, dt.name, dt.code, dt.description, dt.position, dt.retired_at
from (values
  (1,  2, 'Breakfast setup', 'BRK',  'Lay the tables by 7:00 and put out bread, cheese and tea.',          1, null::timestamptz),
  (2,  2, 'Dinner cleanup',  'DIN',  'Clear and wipe the tables, sweep the dining room.',                    2, null),
  (3,  2, 'Dishwasher',      'DW',   'Run the dishwasher after dinner and empty it in the morning.',         3, null),
  (4,  2, 'Tea service',     'TEA',  'Make tea for the evening study hour.',                                 4, null),
  (5,  3, 'Hallway sweep',   'HALL', 'Sweep and mop the ground-floor hallway.',                              1, null),
  (6,  3, 'Stairs',          'STR',  null,                                                                   2, null),
  (7,  3, 'Trash out',       'TR',   'Take the bins to the street on Monday and Thursday evenings.',        3, null),
  (8,  4, 'Tidy up',         'TIDY', 'Cushions, books and games back in place before 22:00.',               1, null),
  (9,  4, 'Plants',          'PLT',  'Water the plants twice a week.',                                       2, null),
  (10, 1, 'Shoe rack',       'SHOE', null,                                                                   1, null),
  (11, 1, 'Laundry room',    'LND',  'Retired: the laundry room got its own booking system.',               2, now() - interval '20 days')
) as dt(id, area_id, name, code, description, position, retired_at);

-- Plans skip their guards the same way: published plans can't be inserted directly,
-- while keeping public_id assignment active.
alter table public.duty_plans disable trigger user;
alter table public.duty_plans enable trigger duty_plans_assign_public_id;
alter table public.duty_assignments disable trigger user;

-- Rounds 1–6 archived and 7 active, a week apart; 8 is the open draft.
insert into public.duty_plans (id, facility_id, status, title, published_at, published_by, created_at, created_by, updated_at, updated_by)
overriding system value
select r, (select id from public.facilities order by id limit 1), status, title, published_at, case when status = 'draft' then null else actor end, coalesce(published_at, now()) - interval '1 day', actor,
       coalesce(published_at, now()), actor
from (values
  (1, 'archived'::public.duty_plan_status, 'Start of term'),
  (2, 'archived', null),
  (3, 'archived', null),
  (4, 'archived', 'Exam weeks'),
  (5, 'archived', null),
  (6, 'archived', null),
  (7, 'active',   null),
  (8, 'draft',    'Next week')
) as p(r, status, title)
cross join lateral (
  select case when p.status = 'draft' then null
              else now() - interval '3 days' - make_interval(weeks => 7 - p.r) end as published_at,
         '00000000-0000-0000-0000-00000000a002'::uuid as actor
) x;

-- Each Duty type rotates through the students, one per round; the busier kitchen Duties take two.
-- The retired Laundry room only appears in rounds before it was retired; the draft leaves Plants open.
insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id, created_at, created_by)
select p.facility_id, p.id, t.id, ((t.id * 5 + p.id * 3 + extra) % 12) + 1, coalesce(p.published_at, now()) - interval '1 day',
       '00000000-0000-0000-0000-00000000a002'
from public.duty_plans p
cross join public.duty_types t
cross join lateral (select unnest(case when t.id in (2, 3) then array[0, 6] else array[0] end) as extra) e
where (t.retired_at is null or p.id <= 4)
  and not (p.status = 'draft' and t.id = 9);

-- Mia (the student login) also makes tea this round, so her Duties page has something to highlight.
insert into public.duty_assignments (facility_id, duty_plan_id, duty_type_id, student_id, created_at, created_by)
values ((select id from public.facilities order by id limit 1), 7, 4, 5, now() - interval '4 days', '00000000-0000-0000-0000-00000000a002');

alter table public.duty_plans enable trigger user;
alter table public.duty_assignments enable trigger user;

-- ─────────────────────────────────────────────────────────────
-- Explicit ids bypass the identity sequences, so move them past the seeded rows.
-- ─────────────────────────────────────────────────────────────
select setval(pg_get_serial_sequence('public.locations', 'id'), (select max(id) from public.locations));
select setval(pg_get_serial_sequence('public.students', 'id'), (select max(id) from public.students));
select setval(pg_get_serial_sequence('public.groups', 'id'), (select max(id) from public.groups));
select setval(pg_get_serial_sequence('public.roll_call_marks', 'id'), (select max(id) from public.roll_call_marks));
select setval(pg_get_serial_sequence('public.roll_call_titles', 'id'), (select max(id) from public.roll_call_titles));
select setval(pg_get_serial_sequence('public.roll_calls', 'id'), (select max(id) from public.roll_calls));
select setval(pg_get_serial_sequence('public.duty_areas', 'id'), (select max(id) from public.duty_areas));
select setval(pg_get_serial_sequence('public.duty_types', 'id'), (select max(id) from public.duty_types));
select setval(pg_get_serial_sequence('public.duty_plans', 'id'), (select max(id) from public.duty_plans));

-- ─────────────────────────────────────────────────────────────
-- Second Facility: its own admin and one Student account, to try tenant isolation. Set up like
-- create_facility() does for a new Facility without a source. Last, after the sequences moved
-- past the explicit ids above, so its rows take fresh ids and the data above stays in the first Facility.
-- ─────────────────────────────────────────────────────────────
insert into public.facilities (name) values ('Second Facility');
select public.schedules_seed_facility((select id from public.facilities where name = 'Second Facility'));
select public.attendance_seed_facility((select id from public.facilities where name = 'Second Facility'));
select public.duties_seed_facility((select id from public.facilities where name = 'Second Facility'));

insert into public.students (facility_id, first_name, last_name, notes)
values ((select id from public.facilities where name = 'Second Facility'), 'Paul', 'Richter',
        'Has a student account (student2@example.test).');

update public.profiles
set role = 'facility_admin',
    facility_id = (select id from public.facilities where name = 'Second Facility')
where id = '00000000-0000-0000-0000-00000000a006';
update public.profiles
set role = 'student',
    student_id = (select id from public.students where first_name = 'Paul' and last_name = 'Richter'),
    facility_id = (select id from public.facilities where name = 'Second Facility')
where id = '00000000-0000-0000-0000-00000000a007';
