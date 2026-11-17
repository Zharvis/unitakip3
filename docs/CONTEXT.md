# Domain context — unitakip

A boarding school app. Its main feature is a **live board** that shows teachers where each
student *should* be right now. Nobody checks students in or out: the board only shows the
schedules we have on file.

## Glossary

| Term | Meaning |
|---|---|
| **User** | Anyone who signed in with Google. Has a `role`: `pending` (new, awaiting approval), `student` (reserved; no access yet), `staff` or `admin`. Only staff and admins can use the app; the others see the waiting room. |
| **Staff** | A user with the `staff` or `admin` role. |
| **Student** | A boarder who studies at university. Has one uni plan, belongs to zero or more groups. |
| **Location** | A managed place (e.g. "Sports hall", "Doctor", "Home"). Its `kind` is `external` (outside the facility) or `internal`. Two of them are **system locations** (see below). All others are custom locations, used by group plans and exceptions. |
| **System location** | A location with a fixed `role`. There are exactly two, and they can be renamed and recoloured but not deleted, and their role can't move. **Facility** (`role = facility`): where a student is when nothing else applies. **Uni** (`role = uni`): where a student is during their uni plan. |
| **Uni plan** | A student's weekly university timetable: a set of weekly entries (weekday + start/end time + optional title, e.g. a course name). Entries have **no location**: during an entry the student is at Uni. It has **no validity period**: editing it overwrites it. (Stored in `student_schedule_entries`. Formerly "student plan".) |
| **Exception** | A one-off, dated entry for one student at any location (doctor, exam, a trip home over the holidays). It overrides everything else for its time window. |
| **Group** | An internal activity group (e.g. "Football", "Study hall B") with fixed members. |
| **Season** | A named period such as "Winter" or "Summer". Seasons are reused every year. |
| **Group plan** | A group's weekly timetable *for one season*. A group can have one plan per season, and these plans are kept. |
| **Active season** | The single season currently in effect for the whole facility. An admin switches it by hand. |
| **Holiday mode** | A global manual switch. While it's on, all uni plans are paused. |
| **Outside paused** | A per-student manual switch. While it's on, that student's uni plan is paused. |

## Resolution rule: where should student S be at time T?

Times are read in the facility's time zone (`app_settings.timezone`). The rules are checked in
order, and the first match wins:

1. **Exception** of S covering T. Applies even in holiday mode or when S is paused.
2. **Uni plan** entry of S for T's weekday/time: S is at **Uni**. Skipped when holiday mode is
   on or S is *outside paused*.
3. **Group plan** entry (active season) of any group S belongs to. If two groups overlap, the
   entry that started earliest wins (ties are broken by group name).
4. **Facility**.

The uni plan always beats the group schedule. The database function
`board_at(timestamptz)` implements this rule, so every client gets the same answer.

**Coming up next** is the first moment after T where this rule gives S a different block (other
location, title, source or group), and that block. `board_next(timestamptz)` finds it by
evaluating `board_at()` at every plan-entry and exception boundary up to the end of the next
facility-local day; a student with no change in that window has no next block. The board shows it
in a popup on hover/focus of a student's name, the student page permanently at the top.

## Permissions (v1)

- All staff can **read** everything.
- Staff and admins can edit **schedule data**: uni plans, exceptions, the per-student
  pause switch, group memberships and group plans.
- Admins only: create or delete students, custom locations, groups and seasons; rename system locations; change app settings
  (active season, holiday mode, time zone); assign user roles (admin console).

## UI conventions

- Detail pages (student, group) show plans **read-only**. Plans are edited on a dedicated page
  (`/students/[id]/plan`, `/groups/[id]/plan`), reached through an **Edit** button. Adding or
  removing entries, pausing/resuming and clearing a plan happen only there.
- Exceptions and group memberships stay editable inline on the student page, since staff add
  them ad hoc.
- Icons: `lucide-react` is the app's icon library. Don't add a second one.
- Languages: every UI string comes from `locales/<code>/messages.json` and every date/time format
  from `locales/<code>/locale.json` (see the README). User data (student, group, location and season
  names) is not translated. Names are shown through the `common.fullName` / `common.sortName`
  messages, so each language controls the name order.
- IDs: every app table uses a `bigint generated always as identity` primary key, so URLs stay
  short (`/students/42`, `/groups/7/plan?season=2`). Only `profiles` keeps a uuid, because it
  mirrors `auth.users`. Parse route params and form fields with `parseId` / `idField` from
  `lib/action.ts`. A malformed route ID gives a 404.
- Authorship: exceptions and plan entries (uni and group) carry `created_by` / `updated_by` /
  `updated_at`, and every insert, update and delete on them is appended to `audit_log` with
  before/after snapshots. Triggers fill both from `auth.uid()`, so server actions don't (and
  can't) set them. `audit_log` is read-only for staff and has no foreign keys, so entries outlive
  the deleted row or user.

## Out of scope for v1

- Check-in / attendance tracking.
- Plan history and versioning.
- Entries that run past midnight.
- Importing from external calendars.
- Per-group exceptions, such as cancelling one football session.
