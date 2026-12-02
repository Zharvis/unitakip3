# Feature ideas — unitakip

Ideas that are not built and not yet specified, checked 2026-11-24 against the app at commit
`ef265dd`. Items tagged **(out of scope)** touch the "Out of scope" lists in
[`CONTEXT.md`](CONTEXT.md); revisit those lists before building them. Decisions about unitakip as a
facility platform with Modules are on the map
[Wayfinder: unitakip as a facility platform with Modules](https://github.com/Zharvis/unitakip3/issues/75).

## Built from a spec

These ideas were specified and have shipped. The specs record what was built and what was left
out.

- **Exceptions at scale** (edit in place, several students at once, an overview, adding from the
  board): [#46](https://github.com/Zharvis/unitakip3/issues/46). Left out there: recurring
  Exceptions and templates, warnings when Exceptions overlap, and students requesting Exceptions
  (see below).
- **History of every change that moves students on the board** (Holiday mode, the then Active
  season, pausing, Memberships, Students): [#47](https://github.com/Zharvis/unitakip3/issues/47).
- **The board on the phone** (a student's day in a sheet, Changing soon, headcount):
  [#48](https://github.com/Zharvis/unitakip3/issues/48). Left out there: instant updates through
  Supabase Realtime, and the day timeline, kiosk mode and print (see below).
- **Keeping schedule data current** (Needs attention, semester rollover, Holiday periods, and the
  since-removed Seasons): [#49](https://github.com/Zharvis/unitakip3/issues/49).
- **Per-Group and per-Club Archived plans** replacing facility-wide Seasons (archive, activate,
  rename, delete): [#167](https://github.com/Zharvis/unitakip3/issues/167), ADR 0007. Left out
  there: scheduled activation of an Archived plan (see below).

## Open ideas

### Schedules

1. **Scheduled activation of an Archived plan.** Let staff pick a date on which a Group or Club's
   Archived plan becomes its active plan, instead of pressing Activate on the right day, the way
   Holiday periods made flipping Holiday mode by hand mostly unnecessary. It needs its own decision
   on what happens to edits made to the active plan in between, probably an ADR.
2. **Students requesting Exceptions.** A Student account proposes an Exception (a weekend at home, a
   doctor's visit) and staff confirm or reject it, like a Uni plan submission. Today students can't
   submit Exceptions at all, so this changes that rule in `CONTEXT.md`.

### Reaching staff and students

3. **Notifications**, e.g. "an Exception ends in 15 minutes", "3 students are due back at 22:00".
   Decided as a Core capability: an in-app inbox with Web Push as optional delivery, and no email
   (ADR 0005). The first kinds are about Uni plan submissions; other kinds still need deciding.
   **(out of scope: email)**
4. **An offline shell.** The app already has a web manifest, so it can be added to a phone's home
   screen, but without a network it shows nothing. A service worker could keep the last loaded
   board and My week readable, clearly marked as stale.
5. **A calendar feed of My week.** A private ICS link a student adds to their phone's calendar, so
   their Blocks show next to their other appointments. This only exports; importing from external
   calendars stays out of scope.

### Seeing the board differently

6. **CSV export and print.** Export students, plans and Exceptions as CSV for backups and the
   school office; print the board, or one location's list, for evacuation drills and duty
   handovers.
7. **A day timeline view.** One row per student, hours across the top, a coloured Block for each
   source. Useful for night staff and planning.
8. **Kiosk mode** (a wall display). A full-screen, read-only, large-text board for a staff-room
   TV, reached through a token link so it doesn't need a staff login.

### Bigger directions (would change the product)

9. **Check-in and automatic presence detection:** compare where a student should be with where
   they actually are, and flag students who haven't come back. **(out of scope)**: unitakip
   records what staff observe and never detects presence, and nothing a Module records changes
   the board. Staff-taken **Roll calls** were decided instead as the **Attendance** Module, the
   next one after Schedules (see the platform map linked above).
