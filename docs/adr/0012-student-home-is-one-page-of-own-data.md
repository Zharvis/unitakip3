# A Student account's Home is one page of their own data, not tiles per Module

Students don't need to know what a Module is; they need today's plan, their Duties and their own
attendance in one place. So a Student account's Home stops being Home's tile-per-Module grid and
becomes one page of the student's own data, while staff Home keeps its tiles. Home stays a Core
page that owns no data: each Module contributes its parts through the registry
(`modules/registry.ts`), as it does for Home's tiles and the Roster's Panels (ADR 0011), and the
Core still never imports a Module. Only the Student account's shell changes.

- **What it shows, in order:** open Roll calls (Roll call takers only, while any are open), pinned
  Announcements, now and next with the rest of today, a preview of tomorrow, their own Duties
  ("No duties" when none) and the **My attendance** calendar. On wide screens Duties and
  attendance sit in a side column.
- **No Module names.** Sections are named for what they show, not where they come from; the
  student's drawer is a flat list (Home, My week, Duties, My attendance, Inbox, and Roll calls for
  takers).
- **Students see their own attendance.** This lifts the earlier out-of-scope rule: a Student
  account sees its own marks from saved Roll calls and its own Attendance rate with its Rate band,
  never notes, who gave a mark, unmarked rows or open Roll calls (docs/CONTEXT.md, "My attendance").

## Considered options

- **Keep tiles, let each Module offer a larger student tile.** Rejected: it still groups the page
  by Module, which is the structure students shouldn't have to learn.
- **A bespoke dashboard in the Core that reads each Module's data.** Rejected: the Core never
  refers to a Module (ADR 0003); contributions through the registry keep that rule.

## Consequences

- The rate a student sees moves when an admin changes a Mark weight (ADR 0010), with nothing new
  marked.
