# Domain context — unitakip

A boarding school app: a platform of **Modules** for running one facility, built on a shared
**Core**. Its first Module, **Schedules**, has a **live board** that shows teachers where each
student *should* be right now. Nobody checks students in or out: the board only shows the
schedules we have on file, and nothing a Module records changes it.

## Glossary

Each row defines a term in one or two sentences. How a Module's term behaves (its rules, limits,
screens and History) goes in that Module's `docs/modules/<id>.md`, not here.

### Core

| Term | Meaning |
|---|---|
| **User** | Anyone who signed in with Google. Has a `role`: `pending` (new, awaiting approval), `student`, `staff` or `admin`. Staff and admins use the app; a student user with a linked Student sees only their own pages under `/me` (Home, My week, Duties and My attendance, in one flat list with no Modules shown); everyone else sees the waiting room. An admin can **delete** a `pending` User (one with access must lose it first): the account is erased entirely, and if that person signs in again they start over as a new `pending` User. "Delete" is not "reject": rejecting is only for Uni plan submissions. (`lib/users.ts`) |
| **Student account** | A User with the `student` role who is linked to exactly one Student (and a Student to at most one User). An admin sets the link when assigning the role. Without a link, or while the Student is inactive, the account sees the waiting room. Deleting the Student or changing the User's role clears the link; losing access withdraws any pending submission. (`lib/users.ts`) |
| **Onboarding** | The welcome dialog a User sees once, the first time they open the app after an admin approves them (as Staff or as a Student account). It greets them, offers the language, then points at the important parts of the **Navigation** one by one: for Staff the sidebar's areas, search, the bell and the account menu (on a phone, the tab bar's icons); for a Student account their pages, the bell and the account menu. Finishing or skipping it marks the User onboarded for good, on every device; a later role change doesn't show it again. Users approved before it existed never see it. (`lib/onboarding.ts`, `lib/onboarding-tour.ts`) |
| **Landing page** | The public welcome a signed-out visitor sees first. It describes unitakip only in general terms, as a platform for managing the facility for students and staff, and offers sign-in. It never names the facility. Signed-in users never see it; staff and Student accounts open the app on their **Home**; everyone else goes to the waiting room. |
| **Home** | Where a signed-in staff member or Student account opens the app, first in their **Navigation**. It owns no data of its own and is not organised by Module: one overview page of what matters now, the User never needing to know which Module something comes from, each part linking to its full page (ADR 0012, ADR 0016). For staff: what needs attention (waiting Uni plan submissions, open Roll calls, gaps in the active Duty plan, and pending Users for admins; the same counts badge the Modules' pages in the **Navigation**), pinned Announcements, the board as it is now, the Attendance rate today and this week with its trend, and the active Duty plan in brief. For a Student account: open Roll calls (Roll call takers only, while any are open), pinned Announcements, now and next with the rest of today (under the same paused or Holiday mode note My week shows), a preview of tomorrow, their own Duties ("No duties" when none) and **My attendance** (ADR 0012). |
| **Staff** | A user with the `staff` or `admin` role. |
| **Student** | A boarder who studies at university. Has one uni plan, belongs to at most one Group and to any number of Clubs. (`lib/students.ts`) |
| **Group** | A stable grouping that defines a student, like a class at school (e.g. "Study hall B"). Membership rarely changes. A student belongs to at most one Group; putting them in another Group moves them, like changing class. Some features look only at Groups. (`lib/groups.ts`) |
| **Club** | A changeable activity students join (e.g. "Football", "Chess"). It works like a Group (members, a Club plan with Archived plans, Blocks labelled by its name), but it is a separate thing: Clubs never count as Groups, and features that look at Groups ignore Clubs. Membership changes more often, and a student can be in any number of Clubs. Whether something is a Group or a Club is fixed when it is created; switching means recreating it. (`lib/groups.ts`, ADR 0001) |
| **Membership** | A Student's place in a Group or a Club. Joining a Group moves the Student out of their old one, like changing class; joining a Club adds to their Clubs. Setting a Student's Group or Clubs, or moving a selection into a Group, is all or nothing. (`lib/groups.ts`) |
| **Roster** | The facility's Students and how they are grouped: Students, Groups and Clubs, in that order. A Core area of the staff app with its own area in the **Navigation**, beside the Modules but not one of them, because every Module builds on it. Each Student, Group and Club has exactly one page, on which the Modules show what they know about it. Student accounts have no Roster. |
| **Panel** | What one Module shows about one Student, Group or Club on that one's page in the **Roster**: a Student panel, or a Group panel (also used for Clubs). A Module decides whether it has one and how much it holds, from a short summary that links into the Module to everything staff do there. Not a **section**, which is a Module's entry in the navigation. |
| **Student badge** | A short label next to a Student's name on the **Roster**'s Students list, saying that a Module has something waiting for or noteworthy about that Student. A Module offers its Student badges through the registry, like a **Panel**; Schedules offers "New plan" (a pending Uni plan submission) and "plan paused". Not a **Needs attention** flag: a badge is neither counted nor filtered by. (`modules/registry.ts`, ADR 0011) |
| **Module** | One self-contained area of unitakip with its own data and permissions, built on the **Core**. Modules are how the app is built, not something a User needs to know: the **Navigation** shows areas and pages by plain names, never "Modules". It may read another Module only through that Module's published read interface, never write to it. The board, plans, Exceptions, Locations and Holiday mode together form the first Module, **Schedules** (its staff sections: Live board, Exceptions and Uni plans), followed by **Attendance** and **Duties**; planned next: Laundry booking. There are no Module roles, and a Module can't be switched off (ADR 0003, ADR 0006). |
| **Core** | What every Module shares: Users and roles, the **Roster** (Students, active or not, Groups, Clubs and their Memberships), **Cycles**, the audit log and History, localization, facility time, settings, Notifications and Announcements. It never depends on a Module. |
| **Cycle** | A manually scheduled internal period of the facility (typically roughly a month), owned by the **Core**: a range of facility-local days from a first day to a last day (both included, last day on or after first day), with no name (always shown as its formatted date range). Cycles may be created in advance for future dates and may have gaps between them, but may not overlap, so any day belongs to at most one Cycle. Admins add, edit and delete any Cycle (past, current or future, with delete confirmation) under Administration → General, which lists current and upcoming Cycles directly and past Cycles in a collapsible section; staff and Student accounts read them. Every add, edit and delete shows in Core History under "Cycles". |
| **Settings** | Every User's own page for themselves and their device: account, language, Appearance and Notification preferences. Nothing in it is facility-wide; configuring the facility is **Administration**. |
| **Administration** | The Staff area for running the facility: its configuration (a **General** category, then one per Module that has settings, in Module order), the Users console (approving, roles, Roll call taker grants, deleting pending Users) and History; its row of categories ends with links to the Roster's Students, Groups and Clubs, which the phone's tab bar has no tab for. Admins change everything in it; other Staff read the configuration and History but change nothing, and the Users console is admins only. Student accounts have none. |
| **Navigation** | How a User moves around the app, the same on every page. On a computer: one sidebar listing every area they can use as a heading with all its pages under it (nothing to expand or collapse), with search at the top and Administration, the bell and the account menu at the bottom. On a phone: a floating **tab bar** of five fixed icons, the last one the account menu; Staff and Student accounts have different icons but each has the same five everywhere (Staff: Home, Live board, Roll calls, Duties, account). Staff have no tab row at the top of a page: pages without an icon are reached from other pages, through the **summary cards** an area's pages show of their area's other pages (Students: Groups and Clubs; Live board: Exceptions and Uni plans; Roll calls: the Report; Duties: the Archive), from Home, links on a Student, Group or Club page, Administration's row (which also links Students, Groups and Clubs) and search. A Student account's My week has a tab row holding the Uni plan. |
| **Summary card** | A card on a page that shows a small live preview of another page of the same area (its heading, a few rows, an arrow link to that page), in the style of Home's parts (`components/summary-card.tsx`). It is how staff reach pages without a tab on a phone, and is shown at every width; the Module that owns the page owns the card. (ADR 0016) |
| **Page actions** | What a page offers on a phone through the floating action button (FAB) at the bottom right, just above the tab bar: a page registers its actions (a name, an icon, an order, and a link or a function), the lowest order being the main one. No actions: no button. One action: the button is that action, named after it. More: the + opens a speed dial fanning the actions out upward, the main one nearest the +, over a light scrim. The page's own buttons for the same things hide below `md` and stay from `md` up, where there is no floating button. A page's filters sit behind a "Filter" action there, in a dialog. (`components/page-actions.tsx`, ADR 0016) |
| **Notification** | A message from the Core or a Module to one User: it always lands in that User's inbox and may also be pushed to their devices. A sender addresses one User, all Staff, all active Student accounts, Everyone (all Staff and all active Student accounts), a Student's Student account, or the Student accounts of a Group's or Club's Members; Users without access are skipped. It can be scheduled for later and cancelled until then. When what it is about is handled, removed or expires, the sender **settles** it for everyone, and it stops counting as unread. A push never carries personal data. Notifications are kept for 90 days and are not part of History (ADR 0005). |
| **Notification kind** | A type of Notification that the Core or a Module declares, with a default for push. Each User turns push on or off per kind; the inbox always receives every kind. |
| **Announcement** | A plain-text notice staff post to one of four audiences (**Everyone**, **All Students**, **All Staff**, or **One Group or Club** — the Student accounts of its active Members) that stays readable until staff remove it or its optional facility-local **Show until** date passes (inclusive through the end of that day in `Europe/Berlin`). It is part of the Core, not a Module: it has no Home tile and is read in the inbox, pinned above the Notifications (Staff see all active Announcements badged by audience; Student accounts see theirs evaluated live against current memberships). A Student account also sees its pinned Announcements on its **Home**, and can **dismiss** one: that hides it for that account alone, on Home and in the inbox alike, for good; everyone else still sees it. Any Staff member can edit an active Announcement's title, message or **Show until** date in place (with its audience locked and without re-notifying) or remove it. Posting one sends a Core Notification (`announcement_posted`) excluding the author; removing it, deleting its Group or Club, or letting **Show until** pass settles any still-unread Notifications for it. The Announcement itself is not a Notification and does not expire after 90 days. Creating, editing and removing Announcements (including Group/Club cascade deletes, but not natural expiry) are audited in Core History under **Announcements** and under the target Group or Club (ADR 0006). |

### Schedules

Rules and details for these terms, Schedules' UI conventions, History entries and out of scope: `docs/modules/schedules.md`. Read it before changing Schedules.

| Term | Meaning |
|---|---|
| **Location** | A managed place (e.g. "Sports hall", "Doctor", "Home"), with a name and a colour. The app doesn't record whether a place is inside or outside the facility; staff know. Two of them are **system locations** (see below). All others are custom locations, used by group plans and exceptions. |
| **System location** | A location with a fixed `role`. There are exactly two, and they can be renamed and recoloured but not deleted, and their role can't move. **Facility** (`role = facility`): where a student is when nothing else applies. **Uni** (`role = uni`): where a student is during their uni plan. |
| **Plan entry** | One weekly slot: weekday (1 Mon – 7 Sun), start and end time (`HH:mm`, start before end, same day) and an optional title. Uni plans, Group plans (which add a location) and Uni plan submissions are all made of plan entries. |
| **Uni plan** | A student's weekly university timetable: a set of plan entries (the optional title is e.g. a course name). Entries have **no location**: during an entry the student is at Uni. (Formerly "student plan".) |
| **Out of date** | Of a Uni plan: when a new semester starts, an admin sets **Uni plans expected from**, one date in Schedules' settings. A Uni plan is out of date when that date is set and the plan last changed before the start of that day in facility time, or never. |
| **Needs attention** | What staff can filter and count active students by, in two places. Not the board's "no Uni plan" count, which leaves out paused plans and every plan during Holiday mode. |
| **Uni day** | On one weekday, the stretch from the start of a student's first Uni plan entry to the end of their last. The whole stretch counts as Uni, including the gaps between entries, however long they are. If a student leaves Uni during a gap, staff record an Exception. |
| **Travel time** | How long a student takes to get between the Facility and Uni, as one duration per student that applies both ways. |
| **Uni plan submission** | A student's proposed replacement for their whole Uni plan. "Confirm" is used only for submissions; "approve" is used only for granting a User access. |
| **Block** | A stretch of time in which the resolution rule gives a student one answer: a location, plus the source (Exception, Uni plan, group, default) and the entry's title. |
| **My week** | What a Student account sees: the resolution rule applied to them alone for the current week or, on a switch, the next one, never a past week or one further ahead (Exceptions, Uni, Group and Club activities, Facility), each block labelled by its source, plus "now / coming up next", which always describe the present, and a note when their Uni plan is paused. No board, other students, member lists or staff notes. |
| **Exception** | A one-off, dated entry for one student at any location (doctor, exam, a trip home over the holidays). It overrides everything else for its time window. |
| **Group filter** | Narrows the board to the current members of one Group or one Club (one at a time), wherever they are at the shown time. The student list and the Upcoming Exceptions overview have the same filter, in their URL too. Every room stays on the board, and the other students are hidden. Not the same as the board's **search**, which narrows by name and hides rooms with no match. It filters by membership, not by the source of a student's Block. |
| **Group plan** | A Group's active weekly timetable: a set of plan entries (each with a Location). A Group has at most one active plan at a time, edited directly; it has no name of its own and may be empty (no active entries on the board). Staff can **archive** a non-empty active plan (creating an immutable **Archived plan** and clearing the active timetable) and **activate** any Archived plan later (ADR 0007). |
| **Club plan** | A Club's active weekly timetable, working identically to a Group plan, including **Archived plans** (ADR 0001, ADR 0007). |
| **Archived plan** | An immutable saved snapshot of a Group plan or Club plan, kept on that Group or Club with its archive timestamp and an optional, renameable name (trimmed, non-unique; falls back to the archive date when unnamed). Archived plans are read-only and never affect the board or My week. |
| **Holiday mode** | In effect at time T while the global manual switch is on, or when T falls inside a Holiday period. While it's in effect, all Uni plans (and Travel time) are paused; Exceptions still apply. |
| **Holiday period** | A range of days, from a first to a last day (both included), with an optional name, during which Holiday mode is in effect by itself. |
| **Outside paused** | A per-student manual switch. While it's on, that student's uni plan is paused. |

### Attendance

Rules and details for these terms, and how Attendance uses Cycles: `docs/modules/attendance.md`. Read it before changing Attendance.

| Term | Meaning |
|---|---|
| **Roll call** | (Turkish *Yoklama*.) An ad hoc check, in the Attendance Module, of whether a set of students is actually there. Attendance is recorded only through Roll calls; there is no check-in. |
| **Roll call title** | What a Roll call is called (e.g. "Evening roll call"). Chosen from a managed dropdown list inside the Roll call; an open Roll call may start untitled, and every saved Roll call has one. |
| **Roll call mark** | What staff record for one student in a Roll call. Marks are a managed list in the app, starting with **present**, **absent** and **excused**; more can be added later. A student not yet given one is **unmarked**, which is not a mark. |
| **Prefilled mark** | A Roll call mark the app gives a student itself, from their schedule: when a student is added to a Roll call (at the start, later, or again after being removed) and the Block the Roll call keeps for them is an **Exception** at a Location linked to an active mark (see **Mark link**), they get that mark straight away. |
| **Mark link** | An admin setting in Attendance that ties Locations to a Roll call mark (e.g. Home → Ev) so that Exceptions at those Locations give a **Prefilled mark**. |
| **Cell** | A Student's mark on one saved Roll call: the mark they were given, or unmarked. A student who wasn't in the Roll call has no Cell there ("Not in Roll call"). It is the unit every **Attendance rate** is computed from, for staff and for a Student account alike: the rate of a student, of a Roll call, of a Group and overall are all counted from the same Cells. Staff edit Cells one by one on the Attendance Report's matrix. Every staff rate loads its Cells, with the current Mark weights and Rate band levels, through `rateCells` (`modules/attendance/rate-cells.ts`), the one place that decides which Cells count and that only staff get them; staff Home, which needs only whole days, loads them there counted per Roll call and mark (`rateMarkCounts`), and the rate module counts those exactly like single Cells. (`RateCell` in `modules/attendance/rate.ts`) |
| **Mark weight** | How much a Roll call mark counts as present in the **Attendance rate**, from 0% to 100% in steps of 5% (e.g. late counts as 75% present). Any other mark is either weighted or **Not counted**: left out of the rate entirely, neither good nor bad (e.g. home, at Uni). |
| **Attendance rate** | One student's attendance over a period, shown as a percentage: the sum of the Mark weights of their counted marks, divided by the number of counted marks. |
| **My attendance** | What a Student account sees of its own attendance: only its own marks, and only from saved Roll calls in which it was given a mark (unmarked rows, open Roll calls, notes and who gave the mark are never shown). |
| **Rate band** | The colour an **Attendance rate** gets: green from the upper level, yellow from the lower level up to the upper one, red below the lower level. |
| **Roll call taker** | A Student account an admin has allowed to take Roll calls. Not a role: they keep the `student` role (ADR 0008). |

### Duties

Rules and details for these terms, Duties' History entries and out of scope: `docs/modules/duties.md`. Read it before changing Duties.

| Term | Meaning |
|---|---|
| **Duty** | A standing daily chore (such as kitchen cleanup or tea service) assigned to one or more active Students on the active **Duty plan** in the Duties Module, completely independent of Schedules. |
| **Duty area** | A visual section for organizing **Duty types** (e.g. "Kitchen", "Hallway"), managed by admins in Administration. Distinct from student **Groups** and Schedules **Locations**. |
| **Duty type** | One entry in the facility's ordered chore catalog, managed by admins in Administration: a name, a short **code** and a **Duty area**. |
| **Duty plan** | A standing daily rota (`duty_plans`) with status `draft`, `active`, or `archived` that applies every day without weekday variation or dates until a new plan is published. Published plans form a chronological sequence of numbered **rounds** (`#1, #2, …`). |
| **Duty assignment** | One link (`duty_assignments`) placing an active Student on an active Duty type inside a Duty plan. Multiple Students may share a Duty type and a Student may hold multiple Duty types, with no duplicate `(plan, duty_type, student)` rows. Inactive Students cannot be added to a draft or published; a Student deactivated after publish stays flagged on the active plan for staff until replaced in a new draft, while hidden from Student accounts on `/me/duties`. |

## Resolution rule: where should student S be at time T?

Times are read in Berlin time (`Europe/Berlin`): the facility is in Germany, so the time zone is
fixed, not a setting. The rules are checked in order, and the first match wins:

1. **Exception** of S covering T. Applies even in holiday mode or when S is paused.
2. **Uni day** of S for T's weekday: S is at **Uni**, during an entry or in a gap between entries.
   Within S's Travel time before the Uni day, S is on the way to Uni; within it after the Uni day,
   S is on the way back. Both travel blocks are at the Uni location. Skipped when Holiday mode is
   in effect at T (the manual switch is on, or T falls inside a Holiday period, in facility time)
   or S is *outside paused*.
3. **Group plan** or **Club plan** entry (the active plan) of any Group or Club S belongs to. In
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
- Staff and admins can edit **schedule data** (uni plans, travel times, exceptions, the per-student
  pause switch, Group and Club memberships, and Group and Club plans — including archiving,
  activating, renaming and deleting Archived plans), take, edit and delete Roll
  calls, and create, edit, discard and publish the shared draft **Duty plan**.
- Student accounts read only their own My week, their own submissions, their own travel time, and
  the active Duty plan on `/me/duties` (strictly read-only, without widening `students` RLS: Duty
  names, areas and instructions and the plain-text full names of the active Students on them only — never drafts, archived
  plans, inactive Students, or other students' schedules, Roll calls, or profiles). They create, replace and withdraw their own pending Uni plan submission; submitted
  entries follow the same rules as the staff plan editor. They can't edit any schedule data or
  Duties data directly.
- A Roll call taker (a Student account with that grant) works with Roll calls as described under
  **Roll call taker**, and nothing else beyond a Student account's own rights (ADR 0008).
- Staff and admins confirm or reject Uni plan submissions.
- Admins only: link a Student account to its Student; create or delete students, custom locations, Groups and Clubs; rename system locations; manage Cycles, Roll call titles/marks, Duty areas and Duty types in Administration; change facility settings
  (holiday mode, Uni plans expected from) and Holiday periods; assign user roles, grant or withdraw Roll call taker and delete pending Users (Administration's Users console).
- Holiday periods and Cycles are readable by staff and Student accounts (My week depends on Holiday periods; My attendance depends on Cycles).

## UI conventions

- No form is open by default. Every page shows its data read-only; creating something
  (a Student, Group or Club) opens a dialog from a button, and changing something (details,
  memberships, an Exception) starts from an **Edit** button. Bulk-adding students has its own button
  and dialog next to the single **New student** one. **Edit** turns a card or row into its form in
  place (Save, Cancel); a dialog is only for creating. Deleting a Student, Group or Club is offered
  only while its details are being edited. Cancel, Escape or closing a dialog discards unsaved input
  without asking. After saving, you stay where you were (also after creating a Student, Group or Club
  from its list). Group and Club members are added from an **Add member** dialog on the Group's or
  Club's page; each member keeps its own remove button.
- Groups and Clubs have separate pages and nav entries. Group and Club memberships are shown on the
  student page (Groups and Clubs in separate sections) and changed there behind **Edit**.
- Icons: `lucide-react` is the app's icon library. Don't add a second one.
- Languages: every UI string comes from `locales/<code>/messages.json` and every date/time format
  from `locales/<code>/locale.json` (see the README). User data (student, Group, Club, location and Archived plan
  names) is not translated. A person's name always reads "Firstname Lastname" (`common.fullName`),
  in every language, and lists of Students sort by it (`lib/i18n/names.test.ts` guards the order).
- IDs: every app table uses a `bigint generated always as identity` primary key for internal foreign
  keys, joins, Server Actions, RPCs and `audit_log`; only `profiles` keeps a uuid,
  because it mirrors `auth.users`. URL-addressable entities (`students`, `groups`, `roll_calls`,
  `uni_plan_submissions`, `duty_plans`, and any future URL-addressable entity) also carry an
  immutable 6-character lowercase Crockford Base32 `public_id` generated by Postgres (ADR 0015),
  used exclusively at the URL layer (route segments like `/students/k9x2m8`, entity filter query
  params `?group=` / `?student=`, and stored notification links) and never shown as a code in the
  UI. Parse URL `public_id` params strictly with `parsePublicId` and internal form/action IDs with
  `parseId` / `idField` from `lib/action.ts`. A malformed route `public_id` (including uppercase or
  numeric IDs) gives a 404.
- Authorship: exceptions and plan entries (uni, Group and Club) carry `created_by` / `updated_by` /
  `updated_at`, and every insert, update and delete on them is appended to `audit_log` with
  before/after snapshots. Triggers fill both from `auth.uid()`, so server actions don't (and can't)
  set them. `audit_log` is read-only for staff and has no foreign keys, so entries outlive the
  deleted row or user. Deleting a Group or Club is logged too (its last row, kind included), so
  History still shows a deleted Club's plan entries as Club changes. Adding, editing and deleting a
  Cycle is logged under `cycles` (also with authorship on the row, like plan entries) and listed
  under Core's "Cycles" kind, never under a student, Group or Club. A Student's own record is
  audited under `students`: creating, renaming, deactivating or reactivating, turning *outside
  paused* on or off (History reads it as paused / resumed), changing the notes and deleting each
  write one entry (a bulk paste one per Student). Its snapshots leave out Travel time, which keeps
  its own entry, so an update that only changed Travel time or bookkeeping columns writes nothing
  here. History lists these under its "Students" kind and with the student's other entries on their
  filter; a deleted Student's entries keep the name from the snapshot. Memberships are audited as
  well: each time a student joins or leaves a Group or Club, one entry is logged under
  `group_members`, with the student's id as its row id (a Membership has no id) and the student, the
  Group or Club and its kind as the snapshot, so a deleted Club's Memberships still read as Club
  changes. Moving to another Group is a leave and a join, also when a Membership's Group is changed
  in place; a bulk change is one entry per student; deleting a Student or a Group logs each
  Membership ending, attributed to whoever deleted it. History lists them under its "Memberships"
  kind, and in both the student's and the Group's or Club's History. Announcements are audited under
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

Each Module's own out-of-scope list is in its `docs/modules/<id>.md`.
