# Domain context — unitakip

A boarding school app: a platform of **Modules** for running one facility, built on a shared
**Core**. Its first Module, **Schedules**, has a **live board** that shows teachers where each
student *should* be right now. Nobody checks students in or out: the board only shows the
schedules we have on file, and nothing a Module records changes it.

## Glossary

| Term | Meaning |
|---|---|
| **User** | Anyone who signed in with Google. Has a `role`: `pending` (new, awaiting approval), `student`, `staff` or `admin`. Staff and admins use the app; a student user with a linked Student sees only their own week; everyone else sees the waiting room. An admin can **delete** a `pending` User (one with access must lose it first): the account is erased entirely, and if that person signs in again they start over as a new `pending` User. "Delete" is not "reject": rejecting is only for Uni plan submissions. |
| **Student account** | A User with the `student` role who is linked to exactly one Student (and a Student to at most one User). An admin sets the link when assigning the role. Without a link, or while the Student is inactive, the account sees the waiting room. Deleting the Student or changing the User's role clears the link; losing access withdraws any pending submission. |
| **Landing page** | The public welcome a signed-out visitor sees first. It describes unitakip only in general terms, as a platform for managing the facility for students and staff, and offers sign-in. It never names the facility. Signed-in users never see it; they open the app on the first Module's first section (staff: the Live board, Student accounts: My week), or go to the waiting room. |
| **Home** | The page first in the guide for a signed-in staff member or Student account: one tile per Module they can use, each with a live summary from that Module and shortcuts to its sections. It owns no data of its own. |
| **Staff** | A user with the `staff` or `admin` role. |
| **Student** | A boarder who studies at university. Has one uni plan, belongs to at most one Group and to any number of Clubs. |
| **Location** | A managed place (e.g. "Sports hall", "Doctor", "Home"), with a name and a colour. The app doesn't record whether a place is inside or outside the facility; staff know. Two of them are **system locations** (see below). All others are custom locations, used by group plans and exceptions. |
| **System location** | A location with a fixed `role`. There are exactly two, and they can be renamed and recoloured but not deleted, and their role can't move. **Facility** (`role = facility`): where a student is when nothing else applies. **Uni** (`role = uni`): where a student is during their uni plan. |
| **Plan entry** | One weekly slot: weekday (1 Mon – 7 Sun), start and end time (`HH:mm`, start before end, same day) and an optional title. Uni plans, Group plans (which add a location) and Uni plan submissions are all made of plan entries. |
| **Uni plan** | A student's weekly university timetable: a set of plan entries (the optional title is e.g. a course name). Entries have **no location**: during an entry the student is at Uni. It has **no validity period**: editing it overwrites it. Staff see when it **last changed** ("never" if it was never entered): adding, editing or removing an entry, clearing the plan and confirming a Uni plan submission count, the last even when the entries stay the same; Travel time and pausing don't. That date is read from `audit_log` by `uni_plan_last_changed()`, not stored; staff may read anyone's, a Student account only its own. (Stored in `student_schedule_entries`, read and changed through `modules/schedules/uni-plan.ts`. Formerly "student plan".) |
| **Out of date** | Of a Uni plan: when a new semester starts, an admin sets **Uni plans expected from**, one date in Schedules' settings. A Uni plan is out of date when that date is set and the plan last changed before the start of that day in facility time, or never. With no date set, no plan is, and an inactive student's plan never is. Staff see an "Out of date" badge and a Needs attention filter; on My week the student is asked to send a new Uni plan, also while their plan is paused, until they have a pending submission or the plan changes. It is a flag only: the board, Coming up next and My week's calendar keep using the plan. A student whose plan really is unchanged resubmits it; confirming it counts as a change. (`isOutOfDate` in `modules/schedules/needs-attention.ts`, read through `uniPlan.outOfDate`) |
| **Needs attention** | What the student list flags about an active student so staff can filter and count them: **No Uni plan** (the Uni plan is empty and the latest submission wasn't confirmed; a confirmed empty submission means "no uni classes"), **Out of date** (see above), **No Travel time**, **No Group** (Clubs don't count), **No Student account** (none linked) and **Paused** (*outside paused* is on). An inactive student has no flags. Not the board's "no Uni plan" count, which leaves out paused plans and every plan during Holiday mode. (`modules/schedules/needs-attention.ts`) |
| **Uni day** | On one weekday, the stretch from the start of a student's first Uni plan entry to the end of their last. The whole stretch counts as Uni, including the gaps between entries, however long they are. If a student leaves Uni during a gap, staff record an Exception. |
| **Travel time** | How long a student takes to get between the Facility and Uni, as one duration per student that applies both ways. Before a Uni day, the student is on the way to Uni for that long; after it, they are on the way back. It is set in whole minutes, from 1 to 180, and it is optional: a student without one has no travel before or after their Uni day. Travel never crosses midnight; it is cut off at the start or end of the day. Only staff set it; it is not part of a Uni plan submission. Holiday mode and *outside paused* pause it along with the Uni plan. |
| **Uni plan submission** | A student's proposed replacement for their whole Uni plan. Its status is `pending`, `confirmed`, `rejected` (with an optional reason) or `withdrawn`. A student has at most one pending submission; submitting again replaces it. Any staff member can **confirm** it (overwrites the whole Uni plan with the submitted entries) or **reject** it, as submitted, without editing. Decided submissions are kept as a record of requests. Students can't submit Group plans, Club plans or Exceptions. "Confirm" is used only for submissions; "approve" is used only for granting a User access. (`modules/schedules/uni-plan-submission.ts`) |
| **Block** | A stretch of time in which the resolution rule gives a student one answer: a location, plus the source (Exception, Uni plan, group, default) and the entry's title. Every screen labels a block by its source: an Exception by its title, a Group or Club block by its name (a Club block is marked as a Club), a Uni plan block by "Uni" (a gap in the Uni day too, with no entry title), a Travel time block by "To Uni" or "From Uni", the default block by "Facility". The entry's title is shown next to the label when it differs, and the location when the label doesn't already name it. (`modules/schedules/block.ts`) |
| **My week** | What a Student account sees: the resolution rule applied to them alone for the current week or, on a switch, the next one, never a past week or one further ahead (Exceptions, Uni, Group and Club activities, Facility), each block labelled by its source, plus "now / coming up next", which always describe the present, and a note when their Uni plan is paused. No board, other students, member lists or staff notes. |
| **Exception** | A one-off, dated entry for one student at any location (doctor, exam, a trip home over the holidays). It overrides everything else for its time window. Staff can edit one in place (its start, end, location, title and note), also after it has ended while it is still listed; it can't be moved to another student (remove it and add it again). Every edit shows in History. Staff can add one for several students at once (up to 100, from the student list's selection): each active student gets their own, independent Exception, as if it were added on their page, and inactive students are skipped. It is added for all of them or for none; nothing links them afterwards, and History shows one entry per student. (`modules/schedules/exceptions.ts`) |
| **Group** | A stable grouping that defines a student, like a class at school (e.g. "Study hall B"). Membership rarely changes. A student belongs to at most one Group; putting them in another Group moves them, like changing class. Some features look only at Groups. |
| **Club** | A changeable activity students join (e.g. "Football", "Chess"). It works like a Group (members, a Club plan per Season, Blocks labelled by its name), but it is a separate thing: Clubs never count as Groups, and features that look at Groups ignore Clubs. Membership changes more often, and a student can be in any number of Clubs. Whether something is a Group or a Club is fixed when it is created; switching means recreating it. |
| **Membership** | A Student's place in a Group or a Club. Joining a Group moves the Student out of their old one, like changing class; joining a Club adds to their Clubs. Setting a Student's Group or Clubs, or moving a selection into a Group, is all or nothing. (`lib/membership.ts`) |
| **Group filter** | Narrows the board to the current members of one Group or one Club (one at a time), wherever they are at the shown time. The student list and the Upcoming Exceptions overview have the same filter, in their URL too. Every room stays on the board, and the other students are hidden. Not the same as the board's **search**, which narrows by name and hides rooms with no match. It filters by membership, not by the source of a student's Block. |
| **Season** | A named period such as "Winter" or "Summer". Seasons are reused every year. Admins can rename a Season (its plans and its place as Active season stay) and change the order of Seasons; Season tabs and selects everywhere follow that order. |
| **Group plan** | A group's weekly timetable *for one season*. A group can have one plan per season, and these plans are kept. Staff can start an empty plan as a copy of the group's plan in another season; the copies are normal entries by whoever copied them. A plan that has entries is never copied into or merged. |
| **Club plan** | A Club's weekly timetable *for one season*, exactly like a Group plan. |
| **Active season** | The single season currently in effect for the whole facility. An admin switches it by hand. |
| **Holiday mode** | In effect at time T while the global manual switch is on, or when T falls inside a Holiday period. While it's in effect, all Uni plans (and Travel time) are paused; Exceptions still apply. It depends on T, so the board's time slider shows a future holiday as paused (ADR 0002). Screens that say Holiday mode is in effect name the Holiday period, the manual switch, or both when the switch is on during a period. The switch stays for unplanned closures. (`holiday_at(timestamptz)`, `modules/schedules/holiday.ts`) |
| **Holiday period** | A range of days, from a first to a last day (both included), with an optional name, during which Holiday mode is in effect by itself. It runs from facility midnight at the start of its first day to facility midnight after its last day, also across a daylight-saving change. A period that ends before it starts is rejected; periods may overlap. Admins add, edit and delete them on the Settings page, which lists the current and upcoming ones; staff and Student accounts read them. Every change shows in History under Settings. |
| **Outside paused** | A per-student manual switch. While it's on, that student's uni plan is paused. |
| **Module** | One self-contained area of unitakip with its own data, permissions and place in the navigation, built on the **Core**. It may read another Module only through that Module's published read interface, never write to it. The board, plans, Exceptions, Locations, Seasons and Holiday mode together form the first Module, **Schedules**. Planned, in this order: Attendance, Duties, Laundry booking. There are no Module roles, and a Module can't be switched off (ADR 0003, ADR 0006). |
| **Core** | What every Module shares: Users and roles, Students (active or not), Groups, Clubs and their Memberships, the audit log and History, localization, facility time, settings, Notifications and Announcements. It never depends on a Module. |
| **Notification** | A message from the Core or a Module to one User: it always lands in that User's inbox and may also be pushed to their devices. A sender addresses one User, all Staff, all active Student accounts, Everyone (all Staff and all active Student accounts), a Student's Student account, or the Student accounts of a Group's or Club's Members; Users without access are skipped. It can be scheduled for later and cancelled until then. When what it is about is handled, removed or expires, the sender **settles** it for everyone, and it stops counting as unread. A push never carries personal data. Notifications are kept for 90 days and are not part of History (ADR 0005). |
| **Notification kind** | A type of Notification that the Core or a Module declares, with a default for push. Each User turns push on or off per kind; the inbox always receives every kind. |
| **Announcement** | A plain-text notice staff post to one of four audiences (**Everyone**, **All Students**, **All Staff**, or **One Group or Club** — the Student accounts of its active Members) that stays readable until staff remove it or its optional facility-local **Show until** date passes (inclusive through the end of that day in `Europe/Berlin`). It is part of the Core, not a Module: it has no Home tile and is read in the inbox, pinned above the Notifications (Staff see all active Announcements badged by audience; Student accounts see theirs evaluated live against current memberships). Any Staff member can edit an active Announcement's title, message or **Show until** date in place (with its audience locked and without re-notifying) or remove it. Posting one sends a Core Notification (`announcement_posted`) excluding the author; removing it, deleting its Group or Club, or letting **Show until** pass settles any still-unread Notifications for it. The Announcement itself is not a Notification and does not expire after 90 days. Creating, editing and removing Announcements (including Group/Club cascade deletes, but not natural expiry) are audited in Core History under **Announcements** and under the target Group or Club (ADR 0006). |
| **Roll call** | (Turkish *Yoklama*.) An ad hoc check, in the Attendance Module, of whether a set of students is actually there: a Staff member starts a new one by hand under a **Roll call title**, goes through the students, gives each a **Roll call mark** (with an optional note) and saves it; it can be edited afterwards. Marks are stored as they are given, so staff can leave and come back while it is open; saving only finishes it. It starts with a set of students: every active Student, one Group, one Club, a selection, or those the board expects at one Location at that moment. Students can be added or removed while it is open, and corrected after it is saved. Next to each student it shows the Block the board gave them when they were added (at the start or later), kept as it was then, as information only: the mark is the staff member's own judgement and never follows from the schedule. It is not tied to any Group or Club plan, there are no recurring Roll calls, and it never changes the board, which stays a projection of the schedules. Attendance is recorded only through Roll calls; there is no check-in. |
| **Roll call mark** | What staff record for one student in a Roll call. Marks are a managed list in the app, starting with **present**, **absent** and **excused**; more can be added later. A student not yet given one is **unmarked**, which is not a mark. |
| **Roll call title** | What a Roll call is called (e.g. "Evening roll call"). Every Roll call has one, chosen from a managed list in the app. |
| **Duty** | A chore (e.g. cleaning) that staff assign to a student. Staff maintain Duties; students only look up their own. |

## Resolution rule: where should student S be at time T?

Times are read in Berlin time (`Europe/Berlin`): the facility is in Germany, so the time zone is
fixed, not a setting. The rules are checked in order, and the first match wins:

1. **Exception** of S covering T. Applies even in holiday mode or when S is paused.
2. **Uni day** of S for T's weekday: S is at **Uni**, during an entry or in a gap between entries.
   Within S's Travel time before the Uni day, S is on the way to Uni; within it after the Uni day,
   S is on the way back. Both travel blocks are at the Uni location. Skipped when Holiday mode is
   in effect at T (the manual switch is on, or T falls inside a Holiday period, in facility time)
   or S is *outside paused*.
3. **Group plan** or **Club plan** entry (active season) of any Group or Club S belongs to. In
   practice these don't overlap; if they do, the entry that started earliest wins (ties are
   broken by name).
4. **Facility**.

The uni plan always beats the group schedule, and so do its gaps and travel. An Exception covers only its own window: there's no travel around it, and S is back at Uni before and after it. The database function
`board_at(timestamptz)` implements this rule, so every client gets the same answer. Screens read
it through the board-read module (`modules/schedules/board.ts`), which returns described Blocks with their
times in one shape, for one Student or (keyed by Student id) for everyone.

**Coming up next** is the first moment after T where this rule gives S a different block (other
location, title, source or group), and that block. `board_next(timestamptz)` finds it by
evaluating `board_at()` at every plan-entry, travel, exception and Holiday period boundary up to
the end of the next facility-local day; a student with no change in that window has no next block. The board shows it
in a popup on hover/focus of a student's name, the student page permanently at the top.

**My week**'s calendar comes from `board_week(timestamptz)`: the facility-local week (Monday to
Sunday) containing T, as blocks per student. It evaluates `board_at()` at every plan-entry and
exception boundary in the week and at every local midnight (where every Holiday period starts and
ends), and merges samples that give the same block, so a block never spans midnight and always agrees with the board. The board's card previews
show one facility-local day of it (the board-read module's day narrowing).

## Permissions (v1)

- All staff can **read** everything.
- Staff and admins can edit **schedule data**: uni plans, travel times, exceptions, the per-student
  pause switch, Group and Club memberships, and Group and Club plans.
- Student accounts read only their own My week, their own submissions and their own travel time. They create, replace
  and withdraw their own pending Uni plan submission; submitted entries follow the same rules as
  the staff plan editor. They can't edit any schedule data directly.
- Staff and admins confirm or reject Uni plan submissions.
- Admins only: link a Student account to its Student; create or delete students, custom locations, Groups, Clubs and seasons; rename and reorder seasons; rename system locations; change app settings
  (active season, holiday mode, Uni plans expected from) and Holiday periods; assign user roles and delete pending Users (admin console).
- Holiday periods are readable by staff and Student accounts (My week depends on them).

## UI conventions

- Detail pages (student, Group, Club) show plans **read-only**. Plans are edited on a dedicated page
  (`/students/[id]/plan`, `/groups/[id]/plan`, `/clubs/[id]/plan`), reached through an **Edit** button. Adding or
  removing entries, pausing/resuming and clearing a plan happen only there.
- Groups and Clubs have separate pages and nav entries. Group and Club memberships stay editable inline on the student page (Groups and Clubs in separate sections), since staff add
  them ad hoc.
- Exceptions are added and changed in four places, all with the one exception form: inline on the
  student page (add, edit, remove), from the student list's selection (one for each selected
  student; the list's Group filter narrows it to one Group or Club first), on the Upcoming
  Exceptions overview (`/exceptions`: edit, remove) and from the board's answer for a single
  student (add, in a dialog).
- **No Uni plan** on the board: a student in the Facility by default (nothing else applies) whose
  Uni plan is empty and not paused is listed apart from every room, as the board can't tell whether
  they are at Uni. An Exception, Group or Club block still places them in that room; while holiday
  mode or their outside-paused switch pauses the plan, they stay in the Facility.
  (`uniPlan.missing`, `arrangeRooms`)
- Icons: `lucide-react` is the app's icon library. Don't add a second one.
- Languages: every UI string comes from `locales/<code>/messages.json` and every date/time format
  from `locales/<code>/locale.json` (see the README). User data (student, Group, Club, location and season
  names) is not translated. Names are shown through the `common.fullName` / `common.sortName`
  messages, so each language controls the name order.
- IDs: every app table uses a `bigint generated always as identity` primary key, so URLs stay
  short (`/students/42`, `/groups/7/plan?season=2`). Only `profiles` keeps a uuid, because it
  mirrors `auth.users`. Parse route params and form fields with `parseId` / `idField` from
  `lib/action.ts`. A malformed route ID gives a 404.
- Authorship: exceptions and plan entries (uni, Group and Club) carry `created_by` / `updated_by` /
  `updated_at`, and every insert, update and delete on them is appended to `audit_log` with
  before/after snapshots. Triggers fill both from `auth.uid()`, so server actions don't (and
  can't) set them. `audit_log` is read-only for staff and has no foreign keys, so entries outlive
  the deleted row or user. Deleting a Group or Club is logged too (its last row, kind included),
  so History still shows a deleted Club's plan entries as Club changes. Changes to a Student's
  Travel time are logged in `audit_log` the same way (under `student_travel_time`), so History
  shows them. Settings are audited too: turning Holiday mode on or off, switching the Active
  season and setting or clearing **Uni plans expected from** are logged under `schedules_settings`
  (Schedules' own settings row, before and after); an update that changes none of them writes no
  entry. Entries from before those settings moved out of `app_settings` stay logged under
  `app_settings` (just those three settings). Adding, editing and deleting a Holiday period is logged
  under `holiday_periods` (with authorship on the row, like plan entries). History lists both under its "Settings" kind, never under
  a student, Group or Club. A Student's own record is audited under `students`: creating,
  renaming, deactivating or reactivating, turning *outside paused* on or off (History reads it as
  paused / resumed), changing the notes and deleting each write one entry (a bulk paste one per
  Student). Its snapshots leave out Travel time, which keeps its own entry, so an update that only
  changed Travel time or bookkeeping columns writes nothing here. History lists these under its
  "Students" kind and with the student's other entries on their filter; a deleted Student's
  entries keep the name from the snapshot. Memberships are audited as well: each time a student
  joins or leaves a Group or Club, one entry is logged under `group_members`, with the student's id as its row id
  (a Membership has no id) and the student, the Group or Club and its kind as the snapshot, so a
  deleted Club's Memberships still read as Club changes. Moving to another Group is a leave and a
  join, also when a Membership's Group is changed in place; a bulk change is one entry per student; deleting a Student or a Group logs each Membership
  ending, attributed to whoever deleted it. History lists them under its "Memberships" kind, and
  in both the student's and the Group's or Club's History. Announcements are audited under
  `announcements`: creating, editing (title, message or **Show until**; skipping bookkeeping-only
  updates) and removing (including when deleting a Group or Club cascades to its Announcements,
  keeping the Group's or Club's name and kind in the snapshot) each write one entry, while expiring
  past **Show until** writes none. History lists them under Core's "Announcements" kind and in the
  target Group's or Club's History.

## Out of scope

### Platform

- More than one facility per installation.
- Check-in, or any automatic presence detection. Nothing a Module records changes the board.
- Email, from any Module (ADR 0005).
- Turning Modules on or off per installation (ADR 0003).
- Native mobile apps. The web app, installed to the Home Screen, is the phone client.

### Schedules

- Plan history and versioning.
- Entries that run past midnight.
- Importing from external calendars.
- Per-group exceptions, such as cancelling one football session.
- Staff editing a submission before confirming it.

### Attendance

- Roll calls that start automatically or on a schedule.
- Student accounts seeing Roll calls or their own marks.
- Roll call Notifications.
- A "mark the rest" bulk action.
