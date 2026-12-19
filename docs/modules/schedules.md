# Schedules: domain details

The rules behind the Schedules Module's terms. Each term's definition is in `docs/CONTEXT.md`;
this page holds what the definition leaves out. Keep a new rule here, under its term.

## Terms

### Uni plan

It has **no validity period**: editing it overwrites it. Staff see when it **last changed** ("never"
if it was never entered): adding, editing or removing an entry, clearing the plan and confirming a
Uni plan submission count, the last even when the entries stay the same; Travel time and pausing
don't. That date is tracked in `student_uni_plan_changes` and read by `uni_plan_last_changed()`;
staff may read anyone's, a Student account only its own. (Entries stored in `student_schedule_entries`,
read and changed through `modules/schedules/uni-plan.ts`.)

### Out of date

With no date set, no plan is, and an inactive student's plan never is. Staff see an "Out of date"
badge and a Needs attention filter; on My week the student is asked to send a new Uni plan, also
while their plan is paused, until they have a pending submission or the plan changes. It is a flag
only: the board, Coming up next and My week's calendar keep using the plan. A student whose plan
really is unchanged resubmits it; confirming it counts as a change. (`uniPlan.withStatus` and
`uniPlan.statusAll` in `modules/schedules/uni-plan.ts`)

### Needs attention

The **Roster**'s Students list flags what is wrong with the roster itself: **No Group** (Clubs don't
count) and **No Student account** (none linked). Schedules' Uni plans section flags what is wrong
with a student's schedule: **No Uni plan** (the Uni plan is empty and the latest submission wasn't
confirmed; a confirmed empty submission means "no uni classes"), **Out of date** (see above), **No
Travel time** and **Paused** (*outside paused* is on). An inactive student has no flags in either
place. (`students.list` in `lib/students.ts`; `uniPlan.statusAll` in
`modules/schedules/uni-plan.ts`, which also holds what a missing or out-of-date Uni plan means)

### Travel time

Before a Uni day, the student is on the way to Uni for that long; after it, they are on the way
back. It is set in whole minutes, from 1 to 180, and it is optional: a student without one has no
travel before or after their Uni day. Travel never crosses midnight; it is cut off at the start or
end of the day. Only staff set it; it is not part of a Uni plan submission. Holiday mode and
*outside paused* pause it along with the Uni plan.

### Uni plan submission

Its status is `pending`, `confirmed`, `rejected` (with an optional reason) or `withdrawn`. A student
has at most one pending submission; submitting again replaces it. Any staff member can **confirm**
it (overwrites the whole Uni plan with the submitted entries) or **reject** it, as submitted,
without editing. Decided submissions are kept as a record of requests. Students can't submit Group
plans, Club plans or Exceptions. (`modules/schedules/uni-plan-submission.ts`)

Staff Home has no Schedules tile any more (ADR 0016). Waiting Uni plan submissions show as a chip
in its needs-attention row, linking to Uni plans (the entry's `attention`, same count as the Uni
plans badge).

Staff Home's **board now** part (order 30, `modules/schedules/staff-home.tsx`) shows the Live
board's rooms at the request's moment, laid out and carded as the board lays them out (the shared
`modules/schedules/components/board-rooms.tsx`, day previews included): every room with the
students who should be there, read-only. It has no time picker, Group filter, search or Exceptions
overview; it links to the Live board. While Holiday mode is in effect it shows
the board's Holiday mode text with a link to Holidays (`HOLIDAYS_HREF`, in Settings → Schedules
until the Administration area takes over and redirects).

### Block

Every screen labels a block by its source: an Exception by its title, a Group or Club block by its
name (a Club block is marked as a Club), a Uni plan block by "Uni" (a gap in the Uni day too, with
no entry title), a Travel time block by "To Uni" or "From Uni", the default block by "Facility". The
entry's title is shown next to the label when it differs, and the location when the label doesn't
already name it. (`modules/schedules/block.ts`)

### Exception

Staff can edit one (its start, end, location, title and note), also after it has ended
while it is still listed; it can't be moved to another student (remove it and add it again).
Staff can add one for several students at once (up to 100, from the student
list's selection): each active student gets their own, independent Exception, as if it were added on
their page, and inactive students are skipped. It is added for all of them or for none; nothing
links them afterwards. (`modules/schedules/exceptions.ts`)

### Archived plan

Staff can inspect them, rename them, permanently delete them (with confirmation), or **activate**
one — copying its entries into the active plan (first auto-archiving the outgoing active plan, with
an optional name prompt, if it has entries) while leaving the Archived plan intact. Archived plan
entries still reference Locations with `ON DELETE RESTRICT`; deleting an unused Archived plan frees
those references (ADR 0007).

### Holiday mode

It depends on T, so the board's time slider shows a future holiday as paused (ADR 0002). Screens
that say Holiday mode is in effect name the Holiday period, the manual switch, or both when the
switch is on during a period. The switch stays for unplanned closures. Facility admins flip it
directly in Administration (Schedules → Holidays), with no Edit and Save: a question first says what
turning it on (or off) does, and only confirming saves it. While Holiday mode is in effect at the
shown time, the Live board shows a notice saying so, with a link to Holidays.
(`holiday_at(timestamptz)`, `modules/schedules/holiday.ts`, `settings/holiday-mode-switch.tsx`)

### Holiday period

It runs from facility midnight at the start of its first day to facility midnight after its last
day, also across a daylight-saving change. A period that ends before it starts is rejected; periods
may overlap. Facility admins add, edit and delete them in Administration (Schedules → Holidays), which lists the current and
upcoming ones; staff and Student accounts read them.

## UI conventions

- Detail pages (student, Group, Club) show plans **read-only**. Plans are edited on a dedicated page
  (`/students/[id]/plan`, `/groups/[id]/plan`, `/clubs/[id]/plan`), reached through an **Edit** button. Adding or
  removing entries, pausing/resuming, clearing a Uni plan, and archiving, activating, renaming or
  deleting Group/Club Archived plans happen only there. Group and Club detail pages show a read-only
  **Archived plans** section only when at least one Archived plan exists (single-plan Groups and
  Clubs stay uncluttered). Group and Club list cards show member count, active plan entry count
  (or "No active plan"), and the Archived plan count only when at least one exists, and, on a line
  of its own, the next session: the soonest start of the active plan's entries from now on, with its
  Location ("Today 18:00 · Music room", "Tomorrow 10:00 · Hall", "Wed 18:00 · Hall"; an entry
  starting right now counts). A Group or Club without entries shows none. (`next-session.ts`)
- Below `md` a read-only week (detail pages, the student's Uni plan tab, submissions, Archived
  plans) shows one day under the same week strip as the plan editor, starting with today
  (`WeekView`). From `md` it shows the whole week's grid instead. Both are in the DOM and CSS
  shows one, so the server needs no width to render the page.
- A day list of a student's Blocks (My week, a Student account's Home) reads a Block spanning the
  whole day as "All day" and ends one running to midnight at "24:00" (a 12-hour clock keeps
  "12:00 AM"); so does the now card's "until". My week opens scrolled to today. Home's rest of
  today is empty when only the current Block is left, and its tomorrow says "Nothing planned
  tomorrow" when only the Facility is, so a free day names the Facility once.
  (`modules/schedules/block-times.ts`)
- On those plan pages every change saves the same way, as soon as it is made: an entry added,
  edited, resized or removed, the Travel time (once typed or stepped; there is no save button),
  pausing and clearing. The header shows "Saving…", then "Saved" (or "Not saved", with the error
  where the change was made) next to a secondary **Done** link (`save-status.tsx`). Editing an entry
  that has the same entry (same times, title and location) on other weekdays offers to apply the
  change, or the removal, to those too; the entry's day then stays fixed (`sameEntryOtherDays` in
  `plan-entry.ts`). "Add entry" is the one primary button, except while the week view's entry bar is
  open (its save button is) and on the student's Change my Uni plan page ("Send to staff" is).
- Exceptions are added through the one Exception dialog in three places: the student page (student
  fixed), the Upcoming Exceptions overview (`/exceptions`, a required dropdown of active students,
  narrowed by the overview's Group filter) and the board's answer for a single student. Listed Exceptions (student page, overview) are read-only rows with their
  own Edit and Remove buttons; Edit opens the same dialog, prefilled. Remove acts at once, with no
  question, and the toast that follows offers Undo, which puts the Exception back with the same
  student, times, location, title and note (as a new row, authored by whoever undoes it). In the dialog the location
  starts empty and must be picked (editing keeps the Exception's own), and preset chips fill both
  times in one tap: the rest of the day (to midnight), until 22:00 (offered before 22:00) and the
  weekend (Friday 17:00 to Sunday 18:00, the one under way or else the coming one). Adding counts
  them from the dialog's start, editing from now. (`exceptionPresetTimes`)
- The Upcoming Exceptions overview lists running and upcoming Exceptions for today and the next 14,
  30, 60 or 90 days (`?days=`). Its period filter also looks back: last week (the calendar week
  before this one, Monday to Sunday) or the last 30 days (`?past=week`, `?past=30`), every
  Exception in that range under the day it starts, newest day first. Ended ones are read-only
  there, with no Edit or Remove; one that started in the range and is still running keeps them, so
  a past view can still correct an İzin under way. An Exception ending this very moment has ended
  (its end is not part of it), on the overview and on the student page alike. (`overviewPeriod`,
  `periodWindow`, `pastByDay`, `isEnded`)
- **No Uni plan** on the board: a student in the Facility by default (nothing else applies) whose
  Uni plan is empty and not paused is listed apart from every room, as the board can't tell whether
  they are at Uni. An Exception, Group or Club block still places them in that room; while holiday
  mode or their outside-paused switch pauses the plan, they stay in the Facility.
  (`uniPlan.missing`, `arrangeRooms`)

## Out of scope

- Automatic plan versioning, dated plan validity periods, editable inactive/draft Group or Club plans, or Uni plan archives.
- Entries that run past midnight.
- Importing from external calendars.
- Per-group exceptions, such as cancelling one football session.
- Staff editing a submission before confirming it.

## Navigation

In the fixed sidebar (ADR 0016) Schedules is the **Live board** area (the manifest's `areaLabel`, its
main page) heading, with Live board, Exceptions and Uni plans listed under it; the waiting Uni plan
submissions count is on Uni plans. For a Student account the Uni
plan is `nested` inside My week, not an entry of the sidebar. Staff reach Exceptions and Uni plans
from the Live board too, through two summary cards below the board (Exceptions in the next 24
hours, and the waiting Uni plans; their times read "Today 17:00" / "Tomorrow 10:00", as on the
board), and on a phone the page's floating button only adds an Exception (`/exceptions?add=1`, which
opens the add dialog): the Group filter stays the inline chip it is on a computer, not a "Filter"
page action, as it is one tap and the board's most used control; the Exceptions page's
button adds one directly, and staff Home's Schedules part offers adding an Exception too.

## Settings

Schedules' settings (Holidays, Uni plans expected from, Locations) are its category of
Administration (`/administration/schedules`); `/settings/schedules` and `/locations` redirect there.
