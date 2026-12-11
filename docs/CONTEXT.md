# Domain context — unitakip

A boarding school app: a platform of **Modules** for running one facility, built on a shared
**Core**. Its first Module, **Schedules**, has a **live board** that shows teachers where each
student *should* be right now. Nobody checks students in or out: the board only shows the
schedules we have on file, and nothing a Module records changes it.

## Glossary

| Term | Meaning |
|---|---|
| **User** | Anyone who signed in with Google. Has a `role`: `pending` (new, awaiting approval), `student`, `staff` or `admin`. Staff and admins use the app; a student user with a linked Student sees only their own pages under `/me` (Home, My week, Duties and My attendance, in one flat list with no Modules shown); everyone else sees the waiting room. An admin can **delete** a `pending` User (one with access must lose it first): the account is erased entirely, and if that person signs in again they start over as a new `pending` User. "Delete" is not "reject": rejecting is only for Uni plan submissions. (`lib/users.ts`) |
| **Student account** | A User with the `student` role who is linked to exactly one Student (and a Student to at most one User). An admin sets the link when assigning the role. Without a link, or while the Student is inactive, the account sees the waiting room. Deleting the Student or changing the User's role clears the link; losing access withdraws any pending submission. (`lib/users.ts`) |
| **Onboarding** | The welcome dialog a User sees once, the first time they open the app after an admin approves them (as Staff or as a Student account). It greets them, offers the language, then points at the important parts of their shell one by one: for Staff the current Module's sections, the app switcher, search, the bell and the account menu; for a Student account their pages, the bell and the account menu. Finishing or skipping it marks the User onboarded for good, on every device; a later role change doesn't show it again. Users approved before it existed never see it. (`lib/onboarding.ts`, `lib/onboarding-tour.ts`) |
| **Landing page** | The public welcome a signed-out visitor sees first. It describes unitakip only in general terms, as a platform for managing the facility for students and staff, and offers sign-in. It never names the facility. Signed-in users never see it; staff open the app on the first Module's first section (the Live board), Student accounts on their **Home**; everyone else goes to the waiting room. |
| **Home** | The page first in the guide for a signed-in staff member or Student account. It owns no data of its own. For staff: one tile per Module they can use, each with a live summary from that Module and shortcuts to its sections, plus a tile for the **Roster**. For a Student account it is not organised by Module at all: one page of their own useful data, the student never needing to know which Module it comes from: open Roll calls (Roll call takers only, while any are open), pinned Announcements, now and next with the rest of today (under the same paused or Holiday mode note My week shows), a preview of tomorrow, their own Duties ("No duties" when none) and **My attendance** (ADR 0012). |
| **Staff** | A user with the `staff` or `admin` role. |
| **Student** | A boarder who studies at university. Has one uni plan, belongs to at most one Group and to any number of Clubs. (`lib/students.ts`) |
| **Location** | A managed place (e.g. "Sports hall", "Doctor", "Home"), with a name and a colour. The app doesn't record whether a place is inside or outside the facility; staff know. Two of them are **system locations** (see below). All others are custom locations, used by group plans and exceptions. |
| **System location** | A location with a fixed `role`. There are exactly two, and they can be renamed and recoloured but not deleted, and their role can't move. **Facility** (`role = facility`): where a student is when nothing else applies. **Uni** (`role = uni`): where a student is during their uni plan. |
| **Plan entry** | One weekly slot: weekday (1 Mon – 7 Sun), start and end time (`HH:mm`, start before end, same day) and an optional title. Uni plans, Group plans (which add a location) and Uni plan submissions are all made of plan entries. |
| **Uni plan** | A student's weekly university timetable: a set of plan entries (the optional title is e.g. a course name). Entries have **no location**: during an entry the student is at Uni. It has **no validity period**: editing it overwrites it. Staff see when it **last changed** ("never" if it was never entered): adding, editing or removing an entry, clearing the plan and confirming a Uni plan submission count, the last even when the entries stay the same; Travel time and pausing don't. That date is read from `audit_log` by `uni_plan_last_changed()`, not stored; staff may read anyone's, a Student account only its own. (Stored in `student_schedule_entries`, read and changed through `modules/schedules/uni-plan.ts`. Formerly "student plan".) |
| **Out of date** | Of a Uni plan: when a new semester starts, an admin sets **Uni plans expected from**, one date in Schedules' settings. A Uni plan is out of date when that date is set and the plan last changed before the start of that day in facility time, or never. With no date set, no plan is, and an inactive student's plan never is. Staff see an "Out of date" badge and a Needs attention filter; on My week the student is asked to send a new Uni plan, also while their plan is paused, until they have a pending submission or the plan changes. It is a flag only: the board, Coming up next and My week's calendar keep using the plan. A student whose plan really is unchanged resubmits it; confirming it counts as a change. (`uniPlan.withStatus` and `uniPlan.statusAll` in `modules/schedules/uni-plan.ts`) |
| **Needs attention** | What staff can filter and count active students by, in two places. The **Roster**'s Students list flags what is wrong with the roster itself: **No Group** (Clubs don't count) and **No Student account** (none linked). Schedules' Uni plans section flags what is wrong with a student's schedule: **No Uni plan** (the Uni plan is empty and the latest submission wasn't confirmed; a confirmed empty submission means "no uni classes"), **Out of date** (see above), **No Travel time** and **Paused** (*outside paused* is on). An inactive student has no flags in either place. Not the board's "no Uni plan" count, which leaves out paused plans and every plan during Holiday mode. (`students.list` in `lib/students.ts`; `uniPlan.statusAll` in `modules/schedules/uni-plan.ts`, which also holds what a missing or out-of-date Uni plan means) |
| **Uni day** | On one weekday, the stretch from the start of a student's first Uni plan entry to the end of their last. The whole stretch counts as Uni, including the gaps between entries, however long they are. If a student leaves Uni during a gap, staff record an Exception. |
| **Travel time** | How long a student takes to get between the Facility and Uni, as one duration per student that applies both ways. Before a Uni day, the student is on the way to Uni for that long; after it, they are on the way back. It is set in whole minutes, from 1 to 180, and it is optional: a student without one has no travel before or after their Uni day. Travel never crosses midnight; it is cut off at the start or end of the day. Only staff set it; it is not part of a Uni plan submission. Holiday mode and *outside paused* pause it along with the Uni plan. |
| **Uni plan submission** | A student's proposed replacement for their whole Uni plan. Its status is `pending`, `confirmed`, `rejected` (with an optional reason) or `withdrawn`. A student has at most one pending submission; submitting again replaces it. Any staff member can **confirm** it (overwrites the whole Uni plan with the submitted entries) or **reject** it, as submitted, without editing. Decided submissions are kept as a record of requests. Students can't submit Group plans, Club plans or Exceptions. "Confirm" is used only for submissions; "approve" is used only for granting a User access. (`modules/schedules/uni-plan-submission.ts`) |
| **Block** | A stretch of time in which the resolution rule gives a student one answer: a location, plus the source (Exception, Uni plan, group, default) and the entry's title. Every screen labels a block by its source: an Exception by its title, a Group or Club block by its name (a Club block is marked as a Club), a Uni plan block by "Uni" (a gap in the Uni day too, with no entry title), a Travel time block by "To Uni" or "From Uni", the default block by "Facility". The entry's title is shown next to the label when it differs, and the location when the label doesn't already name it. (`modules/schedules/block.ts`) |
| **My week** | What a Student account sees: the resolution rule applied to them alone for the current week or, on a switch, the next one, never a past week or one further ahead (Exceptions, Uni, Group and Club activities, Facility), each block labelled by its source, plus "now / coming up next", which always describe the present, and a note when their Uni plan is paused. No board, other students, member lists or staff notes. |
| **Exception** | A one-off, dated entry for one student at any location (doctor, exam, a trip home over the holidays). It overrides everything else for its time window. Staff can edit one in place (its start, end, location, title and note), also after it has ended while it is still listed; it can't be moved to another student (remove it and add it again). Every edit shows in History. Staff can add one for several students at once (up to 100, from the student list's selection): each active student gets their own, independent Exception, as if it were added on their page, and inactive students are skipped. It is added for all of them or for none; nothing links them afterwards, and History shows one entry per student. (`modules/schedules/exceptions.ts`) |
| **Group** | A stable grouping that defines a student, like a class at school (e.g. "Study hall B"). Membership rarely changes. A student belongs to at most one Group; putting them in another Group moves them, like changing class. Some features look only at Groups. (`lib/groups.ts`) |
| **Club** | A changeable activity students join (e.g. "Football", "Chess"). It works like a Group (members, a Club plan with Archived plans, Blocks labelled by its name), but it is a separate thing: Clubs never count as Groups, and features that look at Groups ignore Clubs. Membership changes more often, and a student can be in any number of Clubs. Whether something is a Group or a Club is fixed when it is created; switching means recreating it. (`lib/groups.ts`, ADR 0001) |
| **Membership** | A Student's place in a Group or a Club. Joining a Group moves the Student out of their old one, like changing class; joining a Club adds to their Clubs. Setting a Student's Group or Clubs, or moving a selection into a Group, is all or nothing. (`lib/groups.ts`) |
| **Group filter** | Narrows the board to the current members of one Group or one Club (one at a time), wherever they are at the shown time. The student list and the Upcoming Exceptions overview have the same filter, in their URL too. Every room stays on the board, and the other students are hidden. Not the same as the board's **search**, which narrows by name and hides rooms with no match. It filters by membership, not by the source of a student's Block. |
| **Group plan** | A Group's active weekly timetable: a set of plan entries (each with a Location). A Group has at most one active plan at a time, edited directly; it has no name of its own and may be empty (no active entries on the board). Staff can **archive** a non-empty active plan (creating an immutable **Archived plan** and clearing the active timetable) and **activate** any Archived plan later (ADR 0007). |
| **Club plan** | A Club's active weekly timetable, working identically to a Group plan, including **Archived plans** (ADR 0001, ADR 0007). |
| **Archived plan** | An immutable saved snapshot of a Group plan or Club plan, kept on that Group or Club with its archive timestamp and an optional, renameable name (trimmed, non-unique; falls back to the archive date when unnamed). Archived plans are read-only and never affect the board or My week. Staff can inspect them, rename them, permanently delete them (with confirmation), or **activate** one — copying its entries into the active plan (first auto-archiving the outgoing active plan, with an optional name prompt, if it has entries) while leaving the Archived plan intact. Archived plan entries still reference Locations with `ON DELETE RESTRICT`; deleting an unused Archived plan frees those references (ADR 0007). |
| **Holiday mode** | In effect at time T while the global manual switch is on, or when T falls inside a Holiday period. While it's in effect, all Uni plans (and Travel time) are paused; Exceptions still apply. It depends on T, so the board's time slider shows a future holiday as paused (ADR 0002). Screens that say Holiday mode is in effect name the Holiday period, the manual switch, or both when the switch is on during a period. The switch stays for unplanned closures. (`holiday_at(timestamptz)`, `modules/schedules/holiday.ts`) |
| **Holiday period** | A range of days, from a first to a last day (both included), with an optional name, during which Holiday mode is in effect by itself. It runs from facility midnight at the start of its first day to facility midnight after its last day, also across a daylight-saving change. A period that ends before it starts is rejected; periods may overlap. Admins add, edit and delete them on the Settings page, which lists the current and upcoming ones; staff and Student accounts read them. Every change shows in History under Settings. |
| **Outside paused** | A per-student manual switch. While it's on, that student's uni plan is paused. |
| **Module** | One self-contained area of unitakip with its own data, permissions and place in the navigation, built on the **Core**. It may read another Module only through that Module's published read interface, never write to it. The board, plans, Exceptions, Locations and Holiday mode together form the first Module, **Schedules** (its staff sections: Live board, Exceptions and Uni plans), followed by **Attendance** and **Duties**; planned next: Laundry booking. There are no Module roles, and a Module can't be switched off (ADR 0003, ADR 0006). |
| **Core** | What every Module shares: Users and roles, the **Roster** (Students, active or not, Groups, Clubs and their Memberships), **Cycles**, the audit log and History, localization, facility time, settings, Notifications and Announcements. It never depends on a Module. |
| **Cycle** | A manually scheduled internal period of the facility (typically roughly a month), owned by the **Core**: a range of facility-local days from a first day to a last day (both included, last day on or after first day), with no name (always shown as its formatted date range). Cycles may be created in advance for future dates and may have gaps between them, but may not overlap, so any day belongs to at most one Cycle. Admins add, edit and delete any Cycle (past, current or future, with delete confirmation) under Settings → General, which lists current and upcoming Cycles directly and past Cycles in a collapsible section; staff and Student accounts read them. Roll calls are never linked to a Cycle: Attendance simply uses the Cycle covering today as the default date range for its Report, Roster Student panel, staff student attendance page (with a quick Cycle selector listing all Cycles newest-first that fills `?from=&to=`) and a Student account's **My attendance** rate (staff views fall back to the current calendar month when no Cycle covers today; **My attendance** falls back to its Monday-aligned 4-week window). Every add, edit and delete shows in Core History under "Cycles". |
| **Roster** | The facility's Students and how they are grouped: Students, Groups and Clubs, in that order. A Core area of the staff app with its own place in the navigation and its own tile on Home, beside the Modules but not one of them, because every Module builds on it. Each Student, Group and Club has exactly one page, on which the Modules show what they know about it. Student accounts have no Roster. |
| **Panel** | What one Module shows about one Student, Group or Club on that one's page in the **Roster**: a Student panel, or a Group panel (also used for Clubs). A Module decides whether it has one and how much it holds, from a short summary that links into the Module to everything staff do there. Not a **section**, which is a Module's entry in the navigation. |
| **Student badge** | A short label next to a Student's name on the **Roster**'s Students list, saying that a Module has something waiting for or noteworthy about that Student. A Module offers its Student badges through the registry, like a **Panel**; Schedules offers "New plan" (a pending Uni plan submission) and "plan paused". Not a **Needs attention** flag: a badge is neither counted nor filtered by. (`modules/registry.ts`, ADR 0011) |
| **Settings** | The Staff page where admins configure the facility, and where anyone sets this device's Appearance. It has a **General** category, then one category per Module that has settings, in Module order. Other Staff read every category but change nothing. Per-User Notification preferences are not part of it; they live in the inbox. |
| **Notification** | A message from the Core or a Module to one User: it always lands in that User's inbox and may also be pushed to their devices. A sender addresses one User, all Staff, all active Student accounts, Everyone (all Staff and all active Student accounts), a Student's Student account, or the Student accounts of a Group's or Club's Members; Users without access are skipped. It can be scheduled for later and cancelled until then. When what it is about is handled, removed or expires, the sender **settles** it for everyone, and it stops counting as unread. A push never carries personal data. Notifications are kept for 90 days and are not part of History (ADR 0005). |
| **Notification kind** | A type of Notification that the Core or a Module declares, with a default for push. Each User turns push on or off per kind; the inbox always receives every kind. |
| **Announcement** | A plain-text notice staff post to one of four audiences (**Everyone**, **All Students**, **All Staff**, or **One Group or Club** — the Student accounts of its active Members) that stays readable until staff remove it or its optional facility-local **Show until** date passes (inclusive through the end of that day in `Europe/Berlin`). It is part of the Core, not a Module: it has no Home tile and is read in the inbox, pinned above the Notifications (Staff see all active Announcements badged by audience; Student accounts see theirs evaluated live against current memberships). A Student account also sees its pinned Announcements on its **Home**, and can **dismiss** one: that hides it for that account alone, on Home and in the inbox alike, for good; everyone else still sees it. Any Staff member can edit an active Announcement's title, message or **Show until** date in place (with its audience locked and without re-notifying) or remove it. Posting one sends a Core Notification (`announcement_posted`) excluding the author; removing it, deleting its Group or Club, or letting **Show until** pass settles any still-unread Notifications for it. The Announcement itself is not a Notification and does not expire after 90 days. Creating, editing and removing Announcements (including Group/Club cascade deletes, but not natural expiry) are audited in Core History under **Announcements** and under the target Group or Club (ADR 0006). |
| **Roll call** | (Turkish *Yoklama*.) An ad hoc check, in the Attendance Module, of whether a set of students is actually there: pressing **New roll call** immediately opens one for every active Student with no title selected yet. Staff pick a **Roll call title** from a dropdown inside the Roll call (leaving while untitled warns first; saving requires a title), can limit the students behind a filter button (every active Student, one Group, one Club, a selection, or those the board expects at one Location at that moment — keeping marks and notes for students who stay), go through the students giving each a **Roll call mark** (with an optional note), and save it; it can be edited afterwards. Marks are stored as they are given, so staff can leave and come back while it is open; saving only finishes it. Students can be added or removed while it is open, and corrected after it is saved; staff can also adjust a Roll call's date (keeping its time of day, never in the future) while open or after saving. Staff can also toggle an edit mode on the Attendance Report's matrix view to batch-edit marks on existing rows across saved Roll calls (never adding students who were not in a Roll call, preserving existing notes, and applying active marks or clearing to unmarked), reviewing a summary of all net changes and confirming before they are saved atomically and logged per row in History. A saved Roll call can be **copied**, for Roll calls taken back to back where little changes: the copy is a new open Roll call, untitled, for the same (still active) students chosen the same way, each with the mark they had (unless that mark has been retired); notes don't carry over, and the marks count as given by whoever copied it. Next to each student it shows the Block the board gave them when they were added (at the start or later), kept as it was then, as information only. A mark is the staff member's own judgement and never follows from the schedule, with one exception: a **Prefilled mark**. It is not tied to any Group or Club plan, there are no recurring Roll calls, and it never changes the board, which stays a projection of the schedules. Attendance is recorded only through Roll calls; there is no check-in. |
| **Roll call mark** | What staff record for one student in a Roll call. Marks are a managed list in the app, starting with **present**, **absent** and **excused**; more can be added later. Each mark has a required short **code** (1–2 lowercase letters or digits, e.g. `e`, `u`, `kr`; unique, retired marks included; suggested from the name on creation, changeable), shown wherever the mark appears; only present and absent show an icon (✓ and ✗) instead. In a Roll call each student's row has three mark buttons: present, absent, and the **other-marks button**, which shows the code of the mark it holds and steps through every active mark other than present and absent, in list order, then back to unmarked; it never gives present or absent. Present and absent always come first in the list; excused can't be deleted or retired, so the other-marks button always has at least one mark. A student not yet given one is **unmarked**, which is not a mark. |
| **Prefilled mark** | A Roll call mark the app gives a student itself, from their schedule: when a student is added to a Roll call (at the start, later, or again after being removed) and the Block the Roll call keeps for them is an **Exception** at a Location linked to an active mark (see **Mark link**), they get that mark straight away. Only that Block counts, so where Exceptions overlap the one the board shows decides. It is a real mark (the Report counts it like any other, without telling it apart, and it needs no confirmation), given by the schedule and not by a person: staff see "from Exception", a Roll call taker sees only "set automatically" and never learns of the Exception. History shows it like any other mark, with no person. It is set once and never follows later changes to the Exception or the link; when staff change it, it becomes their own mark. Group, Club and Uni plan Blocks never prefill (ADR 0009). |
| **Mark link** | An admin setting in Attendance that ties Locations to a Roll call mark (e.g. Home → Ev) so that Exceptions at those Locations give a **Prefilled mark**. One mark can have several Locations; a Location is linked to at most one mark. Any mark can be linked, present included. A retired mark keeps its links but gives no Prefilled marks until it is restored; deleting a Location removes its link. It belongs to Attendance; the Location itself doesn't change (ADR 0009). |
| **Cell** | A Student's mark on one saved Roll call: the mark they were given, or unmarked. A student who wasn't in the Roll call has no Cell there ("Not in Roll call"). It is the unit every **Attendance rate** is computed from, for staff and for a Student account alike: the rate of a student, of a Roll call, of a Group and overall are all counted from the same Cells. Staff edit Cells one by one on the Attendance Report's matrix. (`RateCell` in `modules/attendance/rate.ts`) |
| **Mark weight** | How much a Roll call mark counts as present in the **Attendance rate**, from 0% to 100% in steps of 5% (e.g. late counts as 75% present). Present is always 100% and absent always 0%; neither can be changed. Any other mark is either weighted or **Not counted**: left out of the rate entirely, neither good nor bad (e.g. home, at Uni). 0% is not the same as Not counted: 0% counts like absent. Excused and every newly added mark start as Not counted. Admins set weights. Changing a weight changes every rate, past periods included. |
| **Attendance rate** | One student's attendance over a period, shown as a percentage: the sum of the Mark weights of their counted marks, divided by the number of counted marks. The unit is a Roll call, not a day: filter by Roll call title to get "one per day". Not counted marks and unmarked students are left out on both sides of the fraction, so 28 Roll calls with one Not counted mark give a rate out of 27. With nothing counted, there is no rate ("—"). Staff see every student's; a Student account sees only its own, with its Rate band. |
| **My attendance** | What a Student account sees of its own attendance: only its own marks, and only from saved Roll calls in which it was given a mark (unmarked rows, open Roll calls, notes and who gave the mark are never shown). On Home it is a calendar of the last 4 weeks, each day showing that day's marks; opening it shows the Attendance rate with its Rate band over the current **Cycle** (falling back to the same 4 weeks when no Cycle covers today), then every marked Roll call (title, date and time, mark) back to the first, filterable to those not present. A student with no marks yet still sees it: an empty calendar saying "No roll calls yet" and a rate of "—". A mark corrected after saving simply shows the current mark, with no trace of the change and no Notification. A Roll call taker sees their own like anyone else and still never another student's. |
| **Rate band** | The colour an **Attendance rate** gets: green from the upper level, yellow from the lower level up to the upper one, red below the lower level. Both levels are admin settings in steps of 5%, by default 90% and 75%, the lower always below the upper; the unrounded rate decides the band. A Student account sees it on its own rate. Staff see it on a student's rate, on the average of each Group's rates and on the average of all shown students' rates (each student counts equally, students without a rate are skipped). |
| **Roll call taker** | A Student account an admin has allowed to take Roll calls. Only admins grant or withdraw it; it lapses when the account stops being an active, linked Student account. A taker starts Roll calls, gives marks and notes (their own row included), adds or removes students and saves; they may edit any Roll call while it is open, and none once it is saved. Their list shows every open Roll call except those scoped to a Location, which they never see, and, for an hour after saving, the Roll calls they took (started or saved), read-only, which they can copy into a new one. They never delete Roll calls, see the Report or a student's attendance history, or see Blocks or the "expected at a Location" filter. Withdrawing the grant keeps their marks and leaves any open Roll call for staff to finish. Staff see who took each Roll call. Attendance shows up in their drawer and Home inside the Student account's shell, Roll calls section only. They get no Notification about the grant. Not a role: they keep the `student` role (ADR 0008). |
| **Roll call title** | What a Roll call is called (e.g. "Evening roll call"). Chosen from a managed dropdown list inside the Roll call; an open Roll call may start untitled, and every saved Roll call has one. |
| **Duty** | A standing daily chore (such as kitchen cleanup or tea service) assigned to one or more active Students on the active **Duty plan** in the Duties Module, completely independent of Schedules. Staff manage Duties through the `draft` → `active` → `archived` lifecycle (`/duties`, `/duties/draft`, `/duties/archive`, `/duties/[id]`). Student accounts remain strictly read-only at `/me/duties` (keeping Laundry booking as the first Module where Student accounts write Module data per ADR 0006): the page is titled **Duties** and shows the whole active Duty plan under its title and publish time (no round number): every active Duty type by full name (no short code) under its Duty area heading, in canonical order, with its instructions and the plain-text full names of the active Students on it, or "Nobody assigned". The student's own entries are highlighted in place, with no separate card; a student with no Duty sees one line saying so. Their Home tile still summarises only their own Duties — never drafts, archived plans, inactive Students, or other Students' profiles or schedules. |
| **Duty area** | A visual section for organizing **Duty types** (e.g. "Kitchen", "Hallway") managed by admins in Settings (readable by all staff): a unique trimmed name (1–120 characters, case-insensitive trimmed uniqueness) and manual display order, with no colour swatch, short code, or retire state. Distinct from student **Groups** and Schedules **Locations**. One seeded **default Duty area** (initially named "General") always exists: admins can rename and reorder it, but never delete it or move its default role elsewhere. Deleting any other Duty area moves all of its Duty types (active and retired) to the end of the default Duty area in their existing relative order. Duty areas are strictly for visual grouping and sorting — on staff views and as headings on a Student account's Duties page — add no toolbar filter, and have no effect on Fairness tally calculations or fair-assign. |
| **Duty type** | One entry in the facility's ordered chore catalog managed by admins in Settings (`duty_types`, readable by all staff): a unique trimmed name (1–120 characters, case-insensitive trimmed uniqueness), a required unique short **code** (1–4 uppercase alphanumeric characters without spaces, case-insensitive uniqueness across active and retired Duty types, auto-suggested from the name on creation), optional plain-text instructions (up to 1,000 characters), a required **Duty area** (defaulting to the default Duty area on creation, changeable during creation and afterwards, evaluated live across active, draft, and archived views), manual display order within its Duty area (canonical display order is Duty area order, then Duty type order within that area, owned in code by `modules/duties/duty-order.ts`), and retire/restore state. Deleting a Duty type is blocked once referenced by any active, draft, or archived plan. Retiring one removes its assignments from the active plan (audited in Core History and notifying affected active Students) and from any open draft (unaudited), while leaving archived plans intact. |
| **Duty plan** | A standing daily rota (`duty_plans`) with status `draft`, `active`, or `archived` that applies every day without weekday variation or dates until a new plan is published. Published plans form a chronological sequence of numbered **rounds** (`#1, #2, …`). At most one shared `draft` and at most one `active` plan exist at a time. New rounds are planned in the shared draft; publishing atomically archives the previous active plan, promotes the draft to active, records the publish and per-Student changes in Core History, and notifies active Students whose Duties changed. Staff view and plan rounds through a **Round matrix** (Students × numbered rounds using Duty short codes, with the open draft as the editable rightmost column), a **Fairness tally** (per-Student assignment counts per active Duty type over a selectable round window, live-including the open draft), a **Coverage** summary (live assigned count per active Duty type), and a printable/copyable **Current round** readout. Archived plans remain reference records that staff can inspect and copy into a new draft (omitting inactive Students and retired Duty types). Staff can **record a past round**: an archived Duty plan created directly (outside the shared draft, optionally starting from a copy of an existing plan) with a chosen publish time earlier than the active plan's, holding at least one assignment and only active Students and active Duty types. A publish time is a facility-local date and time (ties ordered by creation). It slots into the round sequence by publish time (renumbering later rounds), counts toward the Fairness tally like any published round, and notifies nobody. Staff can **edit** the active plan in place (no new round, publish time locked; active Students whose Duties changed are notified) and any archived plan (title, assignments and publish time, which stays earlier than the active plan's; nobody is notified). Edits add only active Students and active Duty types, but keep (and can remove) inactive Students and retired Duty types already on an archived plan. An edit or delete is refused if the plan changed since it was opened (ADR 0014). Staff can **delete** an archived plan (renumbering later rounds) but never the active plan, which is replaced only by publishing. Every edit and delete is confirmed first: an edit confirmation lists the per-Student changes plus any title or publish-time change (and, for the active plan, who will be notified); a delete confirmation names the round and warns that later rounds will be renumbered. |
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
- Admins only: link a Student account to its Student; create or delete students, custom locations, Groups and Clubs; rename system locations; manage Cycles, Roll call titles/marks, Duty areas and Duty types in Settings; change app settings
  (holiday mode, Uni plans expected from) and Holiday periods; assign user roles, grant or withdraw Roll call taker and delete pending Users (admin console).
- Holiday periods and Cycles are readable by staff and Student accounts (My week depends on Holiday periods; My attendance depends on Cycles).

## UI conventions

- Detail pages (student, Group, Club) show plans **read-only**. Plans are edited on a dedicated page
  (`/students/[id]/plan`, `/groups/[id]/plan`, `/clubs/[id]/plan`), reached through an **Edit** button. Adding or
  removing entries, pausing/resuming, clearing a Uni plan, and archiving, activating, renaming or
  deleting Group/Club Archived plans happen only there. Group and Club detail pages show a read-only
  **Archived plans** section only when at least one Archived plan exists (single-plan Groups and
  Clubs stay uncluttered). Group and Club list cards show member count, active plan entry count
  (or "No active plan"), and the Archived plan count only when at least one exists.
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
- Exceptions are added through the one Exception dialog in three places: the student page (student
  fixed), the Upcoming Exceptions overview (`/exceptions`, a required dropdown of active students,
  narrowed by the overview's Group filter) and the board's answer for a single student. Listed Exceptions (student page, overview) are read-only rows with their
  own Edit and Remove buttons.
- **No Uni plan** on the board: a student in the Facility by default (nothing else applies) whose
  Uni plan is empty and not paused is listed apart from every room, as the board can't tell whether
  they are at Uni. An Exception, Group or Club block still places them in that room; while holiday
  mode or their outside-paused switch pauses the plan, they stay in the Facility.
  (`uniPlan.missing`, `arrangeRooms`)
- Icons: `lucide-react` is the app's icon library. Don't add a second one.
- Languages: every UI string comes from `locales/<code>/messages.json` and every date/time format
  from `locales/<code>/locale.json` (see the README). User data (student, Group, Club, location and Archived plan
  names) is not translated. A person's name always reads "Firstname Lastname" (`common.fullName`),
  in every language, and lists of Students sort by it (`lib/i18n/names.test.ts` guards the order).
- IDs: every app table uses a `bigint generated always as identity` primary key for internal foreign
  keys, joins, Server Actions, RPCs, `audit_log` and cache tags; only `profiles` keeps a uuid,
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
  before/after snapshots. Triggers fill both from `auth.uid()`, so server actions don't (and
  can't) set them. `audit_log` is read-only for staff and has no foreign keys, so entries outlive
  the deleted row or user. Archiving, activating, renaming and deleting a Group or Club **Archived
  plan** each write a single clean `audit_log` entry under that Group's or Club's History rather
  than logging per-entry deletes/inserts, while direct active-plan entry edits keep logging per
  entry. Deleting a Group or Club is logged too (its last row, kind included),
  so History still shows a deleted Club's plan entries as Club changes. Changes to a Student's
  Travel time are logged in `audit_log` the same way (under `student_travel_time`), so History
  shows them. Settings are audited too: turning Holiday mode on or off and setting or clearing
  **Uni plans expected from** are logged under `schedules_settings`
  (Schedules' own settings row, before and after); an update that changes none of them writes no
  entry. Entries from before those settings moved out of `app_settings` stay logged under
  `app_settings` (and historical entries mentioning the removed `season_id` / `active_season_id`
  degrade gracefully). Adding, editing and deleting a Holiday period is logged
  under `holiday_periods` (with authorship on the row, like plan entries). History lists all of these under Schedules' "Settings" kind, never under
  a student, Group or Club. Adding, editing and deleting a Cycle is logged under `cycles` (also with authorship on the row, like plan entries) and listed under Core's "Cycles" kind, never under a student, Group or Club. A Student's own record is audited under `students`: creating,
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
  target Group's or Club's History. Duties' catalog (`duty_areas` and `duty_types`) uses `write_audit_log` so every
  area creation, rename, reorder, and deletion, and every Duty type addition, edit (including area changes), reorder, retirement, restoration, and deletion appears under Duties' "Duty types"
  kind. Duty plans and assignments (`duty_plans`, `duty_assignments`) follow Attendance's custom
  auditing convention so creating, editing, or discarding an unpublished draft writes zero entries
  to `audit_log`: publishing writes one `duty_plans` entry (title, publish time, covered/unassigned
  active Duty type counts, and assigned Student count) and one `duty_assignments` entry per changed
  Student (carrying numeric `student_id` and preserved Duty type names and IDs; unchanged Students
  write none), and retiring a Duty type writes one `duty_assignments` removal entry per Student
  removed from the active plan (preserving the retired Duty type's name snapshot; draft-only
  removals write none). Recording a past round, editing the active or an archived plan, and deleting
  an archived plan are audited the same way (one `duty_plans` entry plus one `duty_assignments` entry
  per changed Student); a deletion keeps a snapshot of the plan's title, publish time and assignments
  so History still reads correctly once the plan is gone. History lists both under Duties' "Duty plans" kind and in each affected
  Student's History.

## Out of scope

### Platform

- More than one facility per installation.
- Check-in, or any automatic presence detection. Nothing a Module records changes the board.
- Email, from any Module (ADR 0005).
- Turning Modules on or off per installation (ADR 0003).
- Native mobile apps. The web app, installed to the Home Screen, is the phone client.

### Schedules

- Automatic plan versioning, dated plan validity periods, editable inactive/draft Group or Club plans, or Uni plan archives.
- Entries that run past midnight.
- Importing from external calendars.
- Per-group exceptions, such as cancelling one football session.
- Staff editing a submission before confirming it.

### Attendance

- Roll calls that start automatically or on a schedule.
- Student accounts seeing Roll calls, unless they are a Roll call taker (a Student account sees only its own marks from saved Roll calls).
- Roll call Notifications.
- A "mark the rest" bulk action.

### Duties

- Unreviewed or scheduled automatic rota generation (staff edit manually and may trigger a fair-fill for unassigned draft Students using the Fairness tally, always reviewing before publishing).
- Target headcounts per Duty type.
- Yearly Duty cycles or separate cycle tabs (fairness uses a selectable round window instead).
- Separate excused / on-leave duty status (unassigned Students appear as `-`).
- Completion tracking (marking Duties done or missed).
- Duty swaps or student-initiated swap requests.
- Dated or weekday-specific Duties, or scheduled daily reminders.
- Assigning Duties directly to Groups or Clubs (Groups and Clubs serve as filters only).
- Filtering by Duty area or weighting Fairness / fair-assign by Duty area (Duty areas are strictly visual grouping and sorting).
- Student-side writes to Duties (Student accounts stay read-only per ADR 0006), or Print / Copy as text for Student accounts.
- Notifying Students whose own Duties did not change when a plan is published, even though every Student account sees the whole plan.
- Deleting the active Duty plan (it is only ever replaced by publishing a new one).
- Backdating a round later than the active plan, or recording past rounds with inactive Students or retired Duty types.
- Interaction with Schedules (Holiday mode, Outside paused, Exceptions, and the Live board).
