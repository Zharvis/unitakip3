# The Roster is a Core area, and Modules add Panels to its pages

ADR 0004 left `/students`, `/groups` and `/clubs` with Schedules, because Schedules was the only
Module when they were built. With Attendance and Duties shipped, staff had to enter Schedules to
reach Students, Groups and Clubs, which ADR 0003 already counts as Core, and a Student had one page
in Schedules and another in Attendance. So the three become the **Roster**: a Core area with its
own place in the navigation and its own tile on Home, beside the Modules but not one of them.

- **One page each.** A Student, Group or Club has exactly one page, owned by the Core. A Module
  shows what it knows there as a **Panel**, which the page reads through the registry
  (`modules/registry.ts`), like Home reads `hubSummary`. The Core still never imports a Module.
- **A Module sizes its own Panel.** Schedules' Student panel keeps everything the old page did
  (now and next, the Uni plan, reviewing a submission, Exceptions) and its Group panel keeps the
  weekly plan and the Archived plans. Attendance's Student panel is a summary that links to
  `/attendance/students/[id]`, which stays. Duties' shows the Student's current Duties.
- **URLs stay.** `/students`, `/groups` and `/clubs` keep their URLs; Schedules gives up the
  prefixes. The plan editors (`/students/[id]/plan`, `/groups/[id]/plan`, `/clubs/[id]/plan`)
  remain Schedules pages in Schedules' route group, under URLs the Roster owns, so the navigation
  shows them as part of the Roster.
- **The Students list is a plain roster.** Its Uni plan columns, sort and review queue move to a
  **Uni plans** section in Schedules, which carries the waiting count. Schedules' sections become
  Live board, Exceptions and Uni plans.
- **Staff only.** The Student account's shell does not change.

## Considered options

- **The Roster as a fourth Module.** Rejected: every Module depends on it, and Modules may not
  depend on each other's data (ADR 0003).
- **A `/roster/...` URL prefix.** Rejected for the reason ADR 0004 rejected `/schedules/board`:
  it breaks links and bookmarks for no gain.
- **Each Module keeps its own student page.** Rejected: staff would look in a different place per
  Module for the same Student, and each new Module would add one more.
- **A "Plans" section in Schedules for the plan editors.** Rejected: a Group plan has no name and
  belongs to exactly one Group, so the list would repeat the Groups list.
