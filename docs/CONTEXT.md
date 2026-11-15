# Domain context — unitakip

A boarding school app. Its main feature is a **live board** that shows teachers where each
student *should* be right now. Nobody checks students in or out: the board only shows the
schedules we have on file.

## Glossary

| Term | Meaning |
|---|---|
| **Staff** | A logged-in user. Either a `teacher` or an `admin`. |
| **Student** | A boarder. Has one individual weekly plan, belongs to zero or more groups. |
| **Location** | A managed place (e.g. "Gymnasium Nord", "Sports hall", "Study room 2"). Its `kind` is `external` (outside the facility) or `internal`. Exactly one location is the **default location** (the facility itself). |
| **Student plan** | A student's individual weekly timetable, usually outside school. It's a set of weekly entries (weekday + start/end time + location). It has **no validity period**: editing it overwrites it. |
| **Exception** | A one-off, dated entry for one student (doctor, exam, excursion). It overrides everything else for its time window. |
| **Group** | An internal activity group (e.g. "Football", "Study hall B") with fixed members. |
| **Season** | A named period such as "Winter" or "Summer". Seasons are reused every year. |
| **Group plan** | A group's weekly timetable *for one season*. A group can have one plan per season, and these plans are kept. |
| **Active season** | The single season currently in effect for the whole facility. An admin switches it by hand. |
| **Holiday mode** | A global manual switch. While it's on, all student plans are paused. |
| **Outside paused** | A per-student manual switch. While it's on, that student's plan is paused. |

## Resolution rule: where should student S be at time T?

Times are read in the facility's time zone (`app_settings.timezone`). The rules are checked in
order, and the first match wins:

1. **Exception** of S covering T. Applies even in holiday mode or when S is paused.
2. **Student plan** entry of S for T's weekday/time. Skipped when holiday mode is on or S is
   *outside paused*.
3. **Group plan** entry (active season) of any group S belongs to. If two groups overlap, the
   entry that started earliest wins (ties are broken by group name).
4. **Default location** (the facility).

The individual schedule always beats the group schedule. The database function
`board_at(timestamptz)` implements this rule, so every client gets the same answer.

## Permissions (v1)

- All staff can **read** everything.
- Teachers and admins can edit **schedule data**: student plans, exceptions, the per-student
  pause switch, group memberships and group plans.
- Admins only: create or delete students, locations, groups and seasons; change app settings
  (active season, holiday mode, time zone); change staff roles.

## Out of scope for v1

- Check-in / attendance tracking.
- Plan history and versioning.
- Entries that run past midnight.
- Importing from external calendars.
- Per-group exceptions, such as cancelling one football session.
