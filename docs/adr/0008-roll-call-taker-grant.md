# Roll call taker is one narrow grant on a Student account

At the facility, some students take Roll calls alongside staff. ADR 0003 ruled out Module roles
and per-Module grants until a real case appeared, and this is that case. We add one yes/no grant,
**Roll call taker**, that admins switch on for an active, linked Student account. It is not a
role: the User keeps the `student` role, and with it My week and My duties. The account sees
Attendance in its own shell (Roll calls only) and can start, mark, add or remove students in and
save Roll calls, edit any open Roll call (its own row included), and edit Roll calls it started
on the same facility day. It never deletes Roll calls, sees the Report or a student's attendance
history, or sees Blocks or the board-based Location filter, so it learns nothing about other
students' whereabouts. The grant lapses when the account stops being an active, linked Student
account. This replaces ADR 0003's "no per-Module grants" for this one grant only.

## Considered options

- **A new role (e.g. `monitor`).** Rejected: a User has one role, and only the `student` role
  links a Student, so the taker would lose My week and My duties.
- **A general per-User Module grants system.** Deferred: one case doesn't justify it. Revisit
  when a second Module (e.g. Laundry booking) needs a grant.
- **Switching takers to the staff shell.** Rejected: staff pages read everything (the board, the
  Report, other students' schedules), so hiding all of that would take more work than showing
  Attendance in the Student account's shell.
