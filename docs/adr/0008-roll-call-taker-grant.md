# Roll call taker is one narrow grant on a Student account

At the facility, some students take Roll calls alongside staff. ADR 0003 ruled out Module roles
and per-Module grants until a real case appeared, and this is that case. We add one yes/no grant,
**Roll call taker**, that admins switch on for an active, linked Student account. It is not a
role: the User keeps the `student` role, and with it My week and My duties. The account sees
Attendance in its own shell (Roll calls only) and can start, mark, add or remove students in and
save Roll calls, and edit any open Roll call (its own row included) but no saved one; it still reads
the Roll calls it started or saved for an hour after saving, and can copy them into a new open
one. It never
deletes Roll calls, sees the Report or a student's attendance history, or sees Blocks, the
board-based Location filter or a Roll call scoped to a Location, so it learns nothing about
other students' whereabouts. The grant lapses when the account stops being an active, linked Student
account. This replaces ADR 0003's "no per-Module grants" for this one grant only.

*Amended 2026-12-20:* the same Roll call was sometimes taken twice, by a taker and a staff member
who didn't know of each other's. A taker now sees every Roll call dated today (facility-local),
open or saved and whoever took it, and may correct today's saved ones with **Edit** like staff;
this replaces "the ones it took, for an hour after saving" and "no saved one". Earlier days, the
Report, a student's history, deleting, Blocks, the Location filter and Roll calls scoped to a
Location stay out of reach, so the line this ADR draws (nothing about other students' whereabouts)
holds; what a taker newly learns is only other students' marks from today's Roll calls, which they
could already see while those were open.

Two more exceptions, on purpose:

- **The grant lives in the Core.** The `profiles` column, the access helpers and its History
  kind are Core, the one place where the Core refers to a Module (ADR 0003 says it never
  does): the admin console and sign-in already live there, and one boolean doesn't justify a
  Module-owned grants table.
- **Roll call pages have one URL in both shells.** The Roll calls list, a Roll call and
  starting one keep their `/attendance` URLs for staff and takers alike. Staff get the pages in
  `(staff)`; for everyone else the proxy serves the Roll call taker's copies in `(student)`
  (`/me/attendance/roll-calls`, re-exports of the staff pages), picked from the User's role. The
  proxy only picks the shell; each page and Server Action checks access itself.

  *Amended 2026-12-17:* the pages first sat in a `(roll-calls)` group whose layout picked the
  shell from the signed-in User. Moving between it and `(staff)` or `(student)` remounted the
  shell, and the layout's Suspense fallback blanked the screen on every visit: the whole page
  blinked. Serving each shell's pages from that shell's own group keeps the shell mounted.

## Considered options

- **A new role (e.g. `monitor`).** Rejected: a User has one role, and only the `student` role
  links a Student, so the taker would lose My week and My duties.
- **A general per-User Module grants system.** Deferred: one case doesn't justify it. Revisit
  when a second Module (e.g. Laundry booking) needs a grant.
- **Switching takers to the staff shell.** Rejected: staff pages read everything (the board, the
  Report, other students' schedules), so hiding all of that would take more work than showing
  Attendance in the Student account's shell.
