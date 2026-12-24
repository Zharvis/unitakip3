# Domain context — unitakip

A boarding school app: a multi-tenant platform of **Modules** for running boarding-school
**Facilities**, built on a shared **Core**. Its first Module, **Schedules**, has a **live board**
that shows teachers where each student *should* be right now. Nobody checks students in or out: the
board only shows the schedules we have on file, and nothing a Module records changes it.

## Glossary

Each row defines a term in one or two sentences. How a Module's term behaves (its rules, limits
and screens) goes in that Module's `docs/modules/<id>.md`, not here.

### Core

| Term | Meaning |
|---|---|
| **Facility** | One isolated boarding-school tenant on the shared installation, with an immutable `public_id` (for `/system` URLs), a `name` managed by a **System admin**, an active flag, and a rotatable **Facility code**. Every Core and Module record (except Users and personal preferences/subscriptions) belongs to exactly one Facility; deactivating one sends all its Users to the waiting room and skips its scheduled Notifications while keeping its data intact. (ADR 0017) |
| **Facility code** | An 8-character uppercase Crockford Base32 join code (`XXXX-XXXX`, accepted case-insensitively without spaces or hyphens) that `pending` Users enter in the waiting room to join a Facility's pending queue. Viewable and regenerable by System admins and that Facility's **Facility admins**; regenerating immediately invalidates the old code without affecting already-joined Users. (ADR 0017) |
| **Facility admin** | A User with the `facility_admin` role (formerly `admin`), belonging to one **Facility**. Holds full **Staff** access plus that Facility's **Administration** (Students, Groups, Clubs, Locations, Cycles, settings, Users console, and viewing/regenerating the Facility code). (ADR 0017) |
| **System admin** | A platform-only operator with the `system_admin` role and no **Facility**. Uses `/system` to create, rename, and activate/deactivate Facilities (optionally copying Administration catalogs and settings from an existing Facility at creation), manage Facility codes, promote/demote Facility admins from a Facility's name/email/role-only Users list (or remove `pending` Users from a Facility), manage other System admins, and permanently delete unassigned `pending` Users — never accessing any Facility's Students or operational data. (ADR 0017) |
| **User** | Anyone who signed in with Google. Has a `role`: `pending` (new, awaiting approval), `student`, `guest`, `staff`, `facility_admin` or `system_admin`, and (except for `system_admin`) belongs to at most one **Facility**. Facility Staff, linked active Student accounts and **Guests** with **Module access** open the app, System admins open `/system`, and everyone else (including Users of an inactive Facility) sees the waiting room — where `pending` Users enter a **Facility code** (seeing the Facility's name and a **Change facility** action once attached). Joining a Facility sends its **Facility admins** a "User waiting for approval" Notification (inbox and push, no email), settled once the User is approved, leaves or is removed; the waiting room checks every 30 seconds and lets the User in, saying their access was approved, once they have access. A **Facility admin** can **remove** a `pending` User from their Facility (clearing the Facility link back to the waiting room without erasing the auth account); only a **System admin** can permanently **delete** an unassigned `pending` User. (`lib/users.ts`, ADR 0017) |
| **Student account** | A User with the `student` role who is linked to exactly one Student in their **Facility** (and a Student to at most one User). A **Facility admin** sets the link when assigning the role. Without a link, while the Student is inactive, or while the Facility is inactive, the account sees the waiting room. Deleting the Student or changing the User's role clears the link; losing access withdraws any pending submission. (`lib/users.ts`) |
| **Guest** | A User with the `guest` role: an individual third party who is neither **Staff** nor a **Student**, belonging to one **Facility** and using only the Modules they have **Module access** to. A Guest exists only as an account and is never part of the **Roster**; without any Module access they see the waiting room. A Facility admin approves them with at least one Module and can correct their name. No Module supports Guests until Laundry booking ships, so until then the Users console doesn't offer the role. A Guest never sees a Student's or staff member's name or other personal data. (ADR 0021) _Avoid_: visitor, external, guest student. |
| **Module access** | A **Facility admin**'s permission for one **Guest** to use one Module, either given or not, without levels. Only a Module that supports Guests can be given (none until Laundry booking ships), and that Module defines what a Guest can do in it. Changing the Guest's role or taking them out of the Facility deletes it. Undo brings back the exact Modules, but not push: like anyone who loses access, a Guest left without a Module has to turn it on again on each device. Staff and Student accounts don't have it: their role decides what they can use. (ADR 0021) |
| **Onboarding** | The welcome dialog a User sees once, the first time they open the app after a **Facility admin** approves them (as Staff or as a Student account). It greets them, offers the language, then points at the important parts of the **Navigation** one by one: for Staff the sidebar's areas, search, the bell and the account menu (on a phone, the tab bar's icons); for a Student account their pages, the bell and the account menu. Finishing or skipping it marks the User onboarded for good, on every device and across Facility transfers; a later role change doesn't show it again. Users approved before it existed never see it, and Guests have none. (`lib/onboarding.ts`, `lib/onboarding-tour.ts`) |
| **Landing page** | The public welcome a signed-out visitor sees first. It describes unitakip only in general terms, as a platform for managing boarding-school facilities for students and staff, and offers sign-in. It never names any **Facility**. Signed-in users never see it; Staff and Student accounts open the app on their **Home**, a Guest with Module access on the first page of their first Module, System admins open `/system`, and everyone else goes to the waiting room. |
| **Home** | Where a signed-in staff member or Student account opens the app, first in their **Navigation**. It owns no data of its own and is not organised by Module: one overview page of what matters now, the User never needing to know which Module something comes from, each part linking to its full page (ADR 0012, ADR 0016). For staff: what needs attention (waiting Uni plan submissions, open Roll calls, gaps in the active Duty plan, and pending Users for Facility admins; the same counts badge the Modules' pages in the **Navigation**), pinned Announcements, the board as it is now, the Attendance rate today and this week with its trend, and the active Duty plan in brief. For a Student account: open Roll calls (Roll call takers only, while any are open), pinned Announcements, now and next with the rest of today (under the same paused or Holiday mode note My week shows), a preview of tomorrow, their own Duties ("No duties" when none) and **My attendance** (ADR 0012). |
| **Staff** | A user with the `staff` or `facility_admin` role, scoped to one **Facility** (excludes `system_admin`). |
| **Student** | A boarder who studies at university. Has one uni plan, belongs to at most one Group and to any number of Clubs. (`lib/students.ts`) |
| **Group** | A stable grouping that defines a student, like a class at school (e.g. "Study hall B"). Membership rarely changes. A student belongs to at most one Group; putting them in another Group moves them, like changing class. Some features look only at Groups. (`lib/groups.ts`) |
| **Club** | A changeable activity students join (e.g. "Football", "Chess"). It works like a Group (members, a Club plan with Archived plans, Blocks labelled by its name), but it is a separate thing: Clubs never count as Groups, and features that look at Groups ignore Clubs. Membership changes more often, and a student can be in any number of Clubs. Whether something is a Group or a Club is fixed when it is created; switching means recreating it. (`lib/groups.ts`, ADR 0001) |
| **Membership** | A Student's place in a Group or a Club. Joining a Group moves the Student out of their old one, like changing class; joining a Club adds to their Clubs. Setting a Student's Group or Clubs, or moving a selection into a Group, is all or nothing. (`lib/groups.ts`) |
| **Roster** | The facility's Students and how they are grouped: Students, Groups and Clubs, in that order. A Core area of the staff app with its own area in the **Navigation**, beside the Modules but not one of them, because every Module builds on it. Each Student, Group and Club has exactly one page, on which the Modules show what they know about it. Student accounts have no Roster. |
| **Panel** | What one Module shows about one Student, Group or Club on that one's page in the **Roster**: a Student panel, or a Group panel (also used for Clubs). A Module decides whether it has one and how much it holds, from a short summary that links into the Module to everything staff do there. Not a **section**, which is a Module's entry in the navigation. |
| **Student badge** | A short label next to a Student's name on the **Roster**'s Students list, saying that a Module has something waiting for or noteworthy about that Student. A Module offers its Student badges through the registry, like a **Panel**; Schedules offers "New plan" (a pending Uni plan submission) and "plan paused". Not a **Needs attention** flag: a badge is neither counted nor filtered by. (`modules/registry.ts`, ADR 0011) |
| **Module** | One self-contained area of unitakip with its own data and permissions, built on the **Core**. Modules are how the app is built, not something a User needs to know: the **Navigation** shows areas and pages by plain names, never "Modules". It may read another Module only through that Module's published read interface, never write to it. The board, plans, Exceptions, Locations and Holiday mode together form the first Module, **Schedules** (its staff sections: Live board, Exceptions and Uni plans), followed by **Attendance** and **Duties**; planned next: Laundry booking. There are no Module roles, and a Module can't be switched off (ADR 0003, ADR 0006). A Module can support **Guests**, who use it only with **Module access** (ADR 0021); no Module does until Laundry booking ships. |
| **Core** | What every Module shares: Users and roles, the **Roster** (Students, active or not, Groups, Clubs and their Memberships), **Cycles**, localization, facility time, settings, Notifications and Announcements. It never depends on a Module. |
| **Cycle** | A manually scheduled internal period of a **Facility** (typically roughly a month), owned by the **Core**: a range of facility-local days from a first day to a last day (both included, last day on or after first day), with no name (always shown as its formatted date range). Cycles may be created in advance for future dates and may have gaps between them, but may not overlap within a Facility, so any day belongs to at most one Cycle. Facility admins add, edit and delete any Cycle (past, current or future, with delete confirmation) under Administration → General, which lists current and upcoming Cycles directly and past Cycles in a collapsible section; staff and Student accounts read them. |
| **Settings** | Every User's own page for themselves and their device: account, language, Appearance and (for Facility Users) Notification preferences. Nothing in it is facility-wide; configuring a Facility is **Administration**. |
| **Administration** | The Staff area for running a **Facility**: its configuration (a **General** category — including the **Facility code** and Cycles — then one per Module that has settings, in Module order) and the Users console (approving, roles, Roll call taker grants, Guests' Module access and names, removing `pending` Users from the Facility); its row of categories ends with links to the Roster's Students, Groups and Clubs (on a phone, Groups and Clubs have no tab). Facility admins change everything in it (except renaming the Facility, which is System admin only); other Staff read the configuration but change nothing, and the Users console is Facility admins only. Student accounts and Guests have none. |
| **Navigation** | How a User moves around the app, the same on every page. On a computer: one sidebar listing the **Facility** name and every area they can use as a heading with all its pages under it (nothing to expand or collapse), with search at the top and Administration, the bell and the account menu at the bottom. On a phone: a floating **tab bar** of five fixed icons, the last one the account menu (which also shows the Facility name); Staff and Student accounts have different icons but each has the same five everywhere (Staff: Home, Live board, Roll calls, Students, account; ADR 0019). Staff have no tab row at the top of a page: pages without an icon are reached from other pages, through the **summary cards** an area's pages show of their area's other pages (Live board: Exceptions and Uni plans; Roll calls: the Report; Duties: Scheduled publishing and the Archive), from Home, links on a Student, Group or Club page, Administration's row (which also links Students, Groups and Clubs) and search. A Student account's My week has a tab row holding the Uni plan. A **Guest** has only the Modules they have access to, the bell and the account menu; on a phone, a tab for each of those Modules, the inbox and the account menu. They have no Home, search or Administration (ADR 0021). **System admins** use a minimal `/system` shell (Facilities, System admins, and personal Settings) with no Modules, Roster, or Notifications inbox. |
| **Summary card** | A card on a page that shows a small live preview of another page of the same area (its heading, a few rows, an arrow link to that page), in the style of Home's parts (`components/summary-card.tsx`). It is how staff reach pages without a tab on a phone, and is shown at every width; the Module that owns the page owns the card. (ADR 0016) |
| **Page actions** | What a page offers on a phone through the floating action button (FAB) at the bottom right, just above the tab bar: a page registers its actions (a name, an icon, an order, and a link or a function), the lowest order being the main one. No actions: no button. One action: the button is that action, named after it. More: the + opens a speed dial fanning the actions out upward, the main one nearest the +, over a light scrim. The page's own buttons for the same things hide below `md` and stay from `md` up, where there is no floating button. A page's filters sit behind a "Filter" action there, in a dialog (except the Live board's Group filter, an inline chip at every width). While the button shows, the page leaves room below its content so the button never covers it. (`components/page-actions.tsx`, ADR 0016) |
| **Notification** | A message from the Core or a Module to one User within one **Facility**: it always lands in that User's inbox (scoped to their current Facility so transferring Users never see another Facility's inbox) and may also be pushed to their devices. A sender addresses one User, all Staff, all active Student accounts, Everyone (all Staff and all active Student accounts, never Guests), a Student's Student account, or the Student accounts of a Group's or Club's Members inside that Facility; Users without access or in an inactive Facility are skipped. A **Guest** gets only Notifications addressed to them alone, from a Module they have access to and linking to a Guest page; when that access ends, its Notifications leave their inbox and unread count (ADR 0021). It can be scheduled for later and cancelled until then. When what it is about is handled, removed or expires, the sender **settles** it for everyone, and it stops counting as unread. A push never carries personal data. Notifications are kept for 90 days (ADR 0005, ADR 0017). |
| **Notification kind** | A type of Notification that the Core or a Module declares, with a default for push. Each User turns push on or off per kind; the inbox always receives every kind for their current Facility. A Guest is offered, and receives, only kinds of the Modules they have access to. |
| **Announcement** | A plain-text notice staff post inside their **Facility** to one of four audiences (**Everyone**, **All Students**, **All Staff**, or **One Group or Club** — the Student accounts of its active Members) that stays readable until staff remove it or its optional facility-local **Show until** date passes (inclusive through the end of that day in `Europe/Berlin`). It is part of the Core, not a Module: it has no Home tile and is read in the inbox, pinned above the Notifications (Staff see all active Announcements in their Facility badged by audience; Student accounts see theirs evaluated live against current memberships; **Guests** see none, as Everyone means Staff and Student accounts, and the form says so). A Student account also sees its pinned Announcements on its **Home**, and can **dismiss** one (scoped to that Facility): that hides it for that account alone, on Home and in the inbox alike, for good; everyone else still sees it. Any Staff member in the Facility can edit an active Announcement's title, message or **Show until** date in place (with its audience locked and without re-notifying) or remove it. Posting one sends a Core Notification (`announcement_posted`) excluding the author; removing it, deleting its Group or Club, or letting **Show until** pass settles any still-unread Notifications for it. The inbox lists each Announcement once: while it is pinned there, its Notification is left out of the list below and counts as read once the inbox has shown it, and a settled one carries no "Handled" badge, as nobody handled it. The Announcement itself is not a Notification and does not expire after 90 days (ADR 0006, ADR 0017). |

### Schedules

Rules and details for these terms, Schedules' UI conventions and out of scope: `docs/modules/schedules.md`. Read it before changing Schedules.

| Term | Meaning |
|---|---|
| **Location** | A managed place (e.g. "Sports hall", "Doctor", "Home"), with a name and a colour. The app doesn't record whether a place is inside or outside the facility; staff know. Two of them are **system locations** (see below). All others are custom locations, used by group plans and exceptions. |
| **System location** | A location with a fixed `role`. There are exactly two, and they can be renamed and recoloured but not deleted, and their role can't move. **Facility** (`role = facility`): where a student is when nothing else applies. **Uni** (`role = uni`): where a student is during their uni plan. |
| **Plan entry** | One weekly slot: weekday (1 Mon – 7 Sun), start and end time (`HH:mm`, start before end, same day) and an optional title. Uni plans, Group plans (which add a location) and Uni plan submissions are all made of plan entries. |
| **Uni plan** | A student's weekly university timetable: a set of plan entries (the optional title is e.g. a course name). Entries have **no location**: during an entry the student is at Uni. (Formerly "student plan".) |
| **Out of date** | Of a Uni plan: when a new semester starts, a **Facility admin** sets **Uni plans expected from**, one date in Schedules' settings. A Uni plan is out of date when that date is set and the plan last changed before the start of that day in facility time, or never. |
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
| **Roll call title** | What a Roll call is called (e.g. "Evening roll call"). Chosen from a managed list before a Roll call starts (New roll call and copying both ask for it first) and changeable inside it; a title may have a **usual time** of day, from which the title is suggested. A title another Roll call started today is under is **Used today**, and choosing it warns first. Every Roll call has a title, except open ones started untitled before this rule. |
| **Roll call mark** | What staff record for one student in a Roll call. Marks are a managed list in the app, starting with **present**, **absent** and **excused**; more can be added later. A student not yet given one is **unmarked**, which is not a mark. |
| **Tap order** | The Roll call marks tapping a student's name in a Roll call goes through, in list order, before unmarked: always **present** and **absent**, plus any other mark a **Facility admin** puts on it. Not a **Cycle**, which is a period of dates. |
| **Prefilled mark** | A Roll call mark the app gives a student itself, from their schedule: when a student is added to a Roll call (at the start, later, or again after being removed) and the Block the Roll call keeps for them is an **Exception** at a Location linked to an active mark (see **Mark link**), they get that mark straight away. |
| **Mark link** | A **Facility admin** setting in Attendance that ties Locations to a Roll call mark (e.g. Home → Ev) so that Exceptions at those Locations give a **Prefilled mark**. |
| **Cell** | A Student's mark on one saved Roll call: the mark they were given, or unmarked. A student who wasn't in the Roll call has no Cell there ("Not in Roll call"). It is the unit every **Attendance rate** is computed from, for staff and for a Student account alike: the rate of a student, of a Roll call, of a Group and overall are all counted from the same Cells. Staff edit Cells one by one on the Attendance Report's matrix. Every staff rate loads its Cells, with the current Mark weights and Rate band levels, through `rateCells` (`modules/attendance/rate-cells.ts`), the one place that decides which Cells count and that only staff get them; staff Home, which needs only whole days, loads them there counted per Roll call and mark (`rateMarkCounts`), and the rate module counts those exactly like single Cells. (`RateCell` in `modules/attendance/rate.ts`) |
| **Mark weight** | How much a Roll call mark counts as present in the **Attendance rate**, from 0% to 100% in steps of 5% (e.g. late counts as 75% present). Any other mark is either weighted or **Not counted**: left out of the rate entirely, neither good nor bad (e.g. home, at Uni). |
| **Attendance rate** | One student's attendance over a period, shown as a percentage: the sum of the Mark weights of their counted marks, divided by the number of counted marks. |
| **My attendance** | What a Student account sees of its own attendance: only its own marks, and only from saved Roll calls in which it was given a mark (unmarked rows, open Roll calls, notes and who gave the mark are never shown). |
| **Rate band** | The colour an **Attendance rate** gets: green from the upper level, yellow from the lower level up to the upper one, red below the lower level. |
| **Roll call taker** | A Student account a **Facility admin** has allowed to take Roll calls. Not a role: they keep the `student` role (ADR 0008). |
| **Working on** | Who has a Roll call open on screen right now (the page in view, not a hidden tab): shown on the Roll call and its row in the list, so nobody starts a second one unaware. Not a mark and not the **Roll call taker** grant. |

### Duties

Rules and details for these terms and out of scope: `docs/modules/duties.md`. Read it before changing Duties.

| Term | Meaning |
|---|---|
| **Duty** | A standing daily chore (such as kitchen cleanup or tea service) assigned to one or more active Students on the active **Duty plan** in the Duties Module, completely independent of Schedules. |
| **Duty area** | A visual section for organizing **Duty types** (e.g. "Kitchen", "Hallway"), managed by **Facility admins** in Administration. Distinct from student **Groups** and Schedules **Locations**. |
| **Duty type** | One entry in the Facility's ordered chore catalog, managed by **Facility admins** in Administration: a name, a short **code** and a **Duty area** (a **Rep** has none). |
| **Rep** | A Duty type that names a standing responsibility rather than a chore (such as floor rep), "Başkan" in Turkish. A Student holding one counts as having a Duty but it never rotates: staff assign it by hand, fairness never hands it out, it has no Duty area, and every plan view by Duty lists Reps under their own **Reps** heading after the last Duty area. Whether a Duty type is a Rep is fixed when it is created. _Avoid_: special role, exemption. |
| **Duty plan** | A standing daily rota (`duty_plans`) with status `draft`, `planned`, `active`, or `archived` that applies every day without weekday variation or dates until a new plan is published. Published plans are numbered in publish order, shown only as `#N` (`#1, #2, …`); the interface says "plan", never "round". |
| **Scheduled plan** | A Duty plan with status `planned`: a finished draft scheduled to publish itself at a chosen facility-local date and time (often the first day of an upcoming **Cycle**, which is only a shortcut for picking it), listed in the Draft page's **Scheduled publishing** section ("Planlanmış yayım"). Any number may be lined up, never two at the same publish time. At its publish time it is published exactly like a manual publish and stays active until the next plan replaces it. _Avoid_: Planned round, "planned duties" (a **Duty** is one chore, a Scheduled plan is a whole plan). |
| **Duty assignment** | One link (`duty_assignments`) placing an active Student on an active Duty type inside a Duty plan. Multiple Students may share a Duty type and a Student may hold multiple Duty types, with no duplicate `(plan, duty_type, student)` rows. Inactive Students cannot be added to a draft or published; a Student deactivated after publish stays flagged on the active plan for staff until replaced in a new draft, while hidden from Student accounts on `/me/duties`. |

## Resolution rule: where should student S be at time T?

Times are read in Berlin time (`Europe/Berlin`): all Facilities are in Germany, so the time zone is
fixed, not a setting (ADR 0017). The rules are checked in order, and the first match wins:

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

All Staff, Student account and Guest permissions below are strictly scoped to the caller's active **Facility** (ADR 0017).

- All staff can **read** everything in their Facility.
- Staff and Facility admins can edit **schedule data** (uni plans, travel times, exceptions, the per-student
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
- A Guest reads only their own account, their Facility's name, their own Module access and their own
  Notifications, and changes only their own settings. Anything more comes from a Module they have
  **Module access** to, whose policies check it with `has_module_access()`; no Module supports Guests
  until Laundry booking ships. They never read another person's name or other personal data (ADR 0021).
- Staff and Facility admins confirm or reject Uni plan submissions.
- Facility admins only: link a Student account to its Student; create or delete students, custom locations, Groups and Clubs; rename system locations; manage Cycles, Roll call titles/marks, Duty areas and Duty types in Administration; change facility settings
  (holiday mode, Uni plans expected from) and Holiday periods; view and regenerate their Facility's **Facility code**; assign Facility user roles (`pending`, `student`, `guest`, `staff`, `facility_admin`, keeping at least one `facility_admin` and never self-demoting), grant or withdraw Roll call taker, give or take away a Guest's Module access, correct a Guest's name and remove `pending` Users from their Facility (Administration's Users console).
- System admins only (`/system`): create, rename, and activate/deactivate Facilities (optionally copying Administration catalogs and settings from an existing Facility at creation); view and regenerate Facility codes; view a Facility's Users list (name, email, and role only) to promote/demote `facility_admin`s or remove `pending` Users; manage other `system_admin`s (never self-demoting or demoting the last one); and permanently delete unassigned `pending` Users. Never access any Facility's Students, schedules, Roll calls, Duties, or Announcements (ADR 0017).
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
  Club's page; each member keeps its own remove button, which acts at once and offers Undo in a toast
  (the student joins again; for a Group that moves them out of any Group they joined meanwhile).
  Removing the selected students from a Group or Club on the student list offers the same Undo,
  for exactly the students it removed.
- Groups and Clubs have separate pages and nav entries. Group and Club memberships are shown on the
  student page (Groups and Clubs in separate sections) and changed there behind **Edit**.
- Icons: `lucide-react` is the app's icon library. Don't add a second one.
- Languages: every UI string comes from `locales/<code>/messages.json` and every date/time format
  from `locales/<code>/locale.json` (see the README). User data (student, Group, Club, location and Archived plan
  names) is not translated. A person's name always reads "Firstname Lastname" (`common.fullName`),
  in every language, and lists of Students sort by it (`lib/i18n/names.test.ts` guards the order).
- IDs: every app table uses a `bigint generated always as identity` primary key for internal foreign
  keys, joins and Server Actions; only `profiles` keeps a uuid,
  because it mirrors `auth.users`. URL-addressable entities (`facilities`, `students`, `groups`,
  `roll_calls`, `uni_plan_submissions`, `duty_plans`, and any future URL-addressable entity) also carry an
  immutable 6-character lowercase Crockford Base32 `public_id` generated by Postgres (ADR 0015),
  used exclusively at the URL layer (route segments like `/students/k9x2m8`, entity filter query
  params `?group=` / `?student=`, and stored notification links) and never shown as a code in the
  UI (distinct from a Facility's rotatable **Facility code**). Parse URL `public_id` params strictly with `parsePublicId` and internal form/action IDs with
  `parseId` / `idField` from `lib/action.ts`. A malformed route `public_id` (including uppercase or
  numeric IDs) gives a 404.
- Authorship: exceptions, plan entries (uni, Group and Club), cycles, announcements and catalog
  rows carry `created_by` / `updated_by` / `updated_at` filled from `auth.uid()` by `set_authorship`
  triggers, so server actions don't (and can't) set them.

## Out of scope

### Platform

- Regular Users belonging to more than one Facility at the same time (ADR 0017).
- Per-Facility time zones, subdomains/URL prefixes, or turning Modules on or off per Facility (ADR 0003, ADR 0017).
- System admin access to any Facility's Students or operational data, or cross-Facility Announcements (ADR 0017).
- Check-in, or any automatic presence detection. Nothing a Module records changes the board.
- Email, from any Module (ADR 0005).
- Native mobile apps. The web app, installed to the Home Screen, is the phone client.

Each Module's own out-of-scope list is in its `docs/modules/<id>.md`.
