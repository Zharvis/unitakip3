# Feature ideas — unitakip

A brainstorm of missing and useful features, written 2026-11-16 against the app at commit `5ac732a`.
Items tagged **(v1 out-of-scope)** are listed as out of scope in [`CONTEXT.md`](CONTEXT.md);
revisit that list before building them.

## Gaps that hurt soon

1. **Inviting staff and resetting passwords.** Settings can change a staff member's role, but
   there's no way to invite a teacher or reset a password from the app. New staff have to be
   created in the Supabase dashboard. Add an admin "Invite staff" form (`inviteUserByEmail`) and a
   "forgot password" link on the login page. This also makes it easier to recover after a hosted
   DB reset wipes staff accounts.
2. **Who changed what.** No table records who made a change, and there's no `created_by` column.
   When someone asks "who added this exception?", nobody can answer. Start with `created_by` /
   `updated_by` on exceptions and plan entries; better, a small `audit_log` table filled by
   triggers.
3. **Warnings when schedules overlap.** The resolution rule settles overlaps silently (an
   exception hides group practice, two groups collide and the earliest one wins). Warn on the plan
   edit pages and the student page when a new entry overlaps another one.
4. **A board that updates itself.** The board refreshes every 60 s. Supabase Realtime on the
   schedule tables would update it as soon as another teacher adds an exception. At minimum, show
   "last updated hh:mm".

## Making the board more useful

5. **Coming up next.** For each student, show where they go next and when ("→ Football at
   16:00").
6. **Filters.** By group, by location kind (who is outside the building right now), by paused or
   one-off students.
7. **A day timeline view.** One row per student, hours across the top, colored blocks for each
   source. Useful for night staff and planning.
8. **Wall display or kiosk mode.** Full-screen, read-only, large-text board for a staff-room TV,
   reachable with a token link so it doesn't need a staff login.
9. **Print or PDF** of the board, or of one location's list, for evacuation drills and duty
   handovers.

## Making schedule entry faster

10. **Exception templates and recurring exceptions** (e.g. "Home every second weekend", a weekly
    therapy session).
11. **Bulk exceptions** for many students or a whole group (class trip, exam week).
12. **Copy a group plan from one season to another.** Seasons are reused every year, so most plans
    start as a copy of last year's.
13. **Import a uni plan** by pasting a table or uploading a CSV/ICS file.
    **(v1 out-of-scope: importing from external calendars)**
14. **Cancel a single group session** (e.g. "no football on 3 Dec").
    **(v1 out-of-scope: per-group exceptions)**

## Admin and operations

15. **Scheduled holiday mode and season switching.** Let admins set date ranges instead of flipping
    the switch by hand on the right day.
16. **Archive students** instead of deleting them. `students.is_active` already exists; this mostly
    needs UI and filtering.
17. **More student details:** emergency contact, room number, photo (Supabase Storage). Photos help
    staff recognise students on the board.
18. **CSV export** of students, plans and exceptions, for backups and the school office.

## Bigger directions (would change the product)

19. **Attendance and check-in:** compare where a student should be with where they actually are,
    and flag students who haven't come back. **(v1 out-of-scope)**
20. **Notifications:** e.g. "an exception ends in 15 minutes", "3 students are due back at 22:00",
    by email or web push.
21. **Read-only views for students or parents** of their own schedule.
22. **PWA** so staff can install the app on their phones while on duty.

## Suggested order

1. Staff invites (1), coming up next (5), season copy (12), scheduled holiday mode (15). Each is
   small, builds on what exists, and fixes a problem likely to show up in daily use.
2. Then who changed what (2) and instant board updates (4), which matter most once several
   teachers use the app at the same time.
