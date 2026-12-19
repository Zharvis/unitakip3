# Attendance: domain details

The rules behind the Attendance Module's terms. Each term's definition is in `docs/CONTEXT.md`;
this page holds what the definition leaves out. Keep a new rule here, under its term.

## Terms

### Roll call

Pressing **New roll call** immediately opens one for every active Student, under a suggested
title or none. Staff pick or change the **Roll call title** from a dropdown inside the Roll call
(leaving while untitled warns first; saving requires a title), can limit the students behind a filter button (every active
Student, one Group, one Club, a selection, or those the board expects at one Location at that moment
— keeping marks and notes for students who stay), go through the students giving each a **Roll call
mark** (with an optional note), and save it. Saving with unmarked students asks first ("3
students unmarked. Save anyway?"); with none unmarked it saves straight away, and a saved message
links back to the Roll calls list. A saved Roll call opens read-only; staff turn on **Edit** to
correct it: mark and note changes then stay on the page until staff press **Save changes**, review
every changed student (mark and note, from what they were to what they will be) and confirm, and
are saved in one step, as on the Report matrix; a student someone else changed meanwhile stops the
save, is named, and Reload shows the latest. Cancel with unsaved changes asks first. The title, the
date and the student list still change at once there, as while open. Marks are stored as they
are given, so staff can leave and come back while it is open; saving only finishes it. Starting a
Roll call deletes the starter's own **untouched** ones first: open, untitled (or titled only by
suggestion), and with no note and no mark anyone gave (a Prefilled mark doesn't count), so abandoned presses of New roll call don't pile
up; nobody else's are touched. Students can
be added or removed while it is open, and corrected after it is saved (removing one asks nothing:
Undo in the message that follows puts them back with the mark and note they had, except that a
Prefilled mark is not restored as it was: it is worked out again from their Block as on any adding,
so it may differ or be gone if the Exception or the link changed meanwhile); staff can also adjust a Roll
call's date (keeping its time of day, never in the future) while open or after saving. Staff can
also toggle an edit mode on the Attendance Report's matrix view to batch-edit marks on existing rows
across saved Roll calls (never adding students who were not in a Roll call, preserving existing
notes, and applying active marks or clearing to unmarked), reviewing a summary of all net changes
and confirming before they are saved atomically. A saved Roll call can
be **copied**, for Roll calls taken back to back where little changes: the copy is a new open Roll
call, untitled, for the same (still active) students chosen the same way, each with the mark they
had (unless that mark has been retired); notes don't carry over, and the marks count as given by
whoever copied it. Next to each student it shows the Block the board gave them when they were added
(at the start or later), kept as it was then, as information only. A mark is the staff member's own
judgement and never follows from the schedule, with one exception: a **Prefilled mark**. It is not
tied to any Group or Club plan, there are no recurring Roll calls, and it never changes the board,
which stays a projection of the schedules.

### Roll call title

Admins may give each title an optional **usual time** (facility-local, e.g. 07:30 for the morning
roll call) in Settings. New roll call preselects the active title whose usual time is nearest to
now, within 90 minutes either way (across midnight; a tie goes to the title first in the list);
with none that near it starts untitled. A suggested title is not a person's choice: until someone
marks, notes or picks a title, the Roll call still counts as untouched. Staff can always change it.
In the dropdown, a title another Roll call started today is under is marked **Used today** (still
selectable); untouched Roll calls under a suggestion don't count. A copy is never given a suggestion.

### Roll call mark

Every Facility starts with the three seeded marks present, absent and excused, named **Var**,
**Yok** and **İzinli** (codes `p`, `a`, `e`); admins can rename them like any other mark.
Facilities created before #345 had them as Present, Absent and Excused; a migration renamed the
ones still carrying those names and skipped any whose new name was already taken in the Facility.

Each mark has a required short **code** (1–2 lowercase letters or digits, e.g. `e`, `u`, `kr`;
unique, retired marks included; suggested from the name on creation, changeable), shown wherever the
mark appears; only present and absent show an icon (✓ and ✗) instead. In a Roll call each student's
row is one line: the name, then three mark buttons (present, absent and the **other-marks button**)
and the note button. Under the name is at most one short line, the note or else the Block; the
note button's sheet shows both and who marked the row when. Tapping the name cycles present → absent → unmarked → present and never gives
any other mark; a name holding another mark goes to present. The other-marks button shows the code
of the other mark the row holds (a retired one included) and opens a **picker**: every active mark
other than present and absent as large tiles, in list order, and Clear mark; one tap sets the mark
(or clears it) and closes the picker. Present and absent always come first in the list; excused
can't be deleted or retired, so the picker always has at least one mark.
While a row's mark or note is on its way to the server the row shows a small saving indicator. The
header's progress line counts the marked students and turns to a done state (Ok tone with a check,
"All 12 marked") once every student is marked; while any are unmarked, **Next unmarked** beside it
scrolls to and focuses the next unmarked student after the row last in focus (wrapping around).

### Prefilled mark

Only that Block counts, so where Exceptions overlap the one the board shows decides. It is a real
mark (the Report counts it like any other, without telling it apart, and it needs no confirmation),
given by the schedule and not by a person: staff see "from Exception", a Roll call taker sees only
"set automatically" and never learns of the Exception. It is set once and never follows later changes to the Exception or the link; when staff
change it, it becomes their own mark. Group, Club and Uni plan Blocks never prefill (ADR 0009).

### Mark link

One mark can have several Locations; a Location is linked to at most one mark. Any mark can be
linked, present included. A retired mark keeps its links but gives no Prefilled marks until it is
restored; deleting a Location removes its link. It belongs to Attendance; the Location itself
doesn't change (ADR 0009).

### Mark weight

Present is always 100% and absent always 0%; neither can be changed. 0% is not the same as Not
counted: 0% counts like absent. Excused and every newly added mark start as Not counted. Facility admins set
weights (Administration → Attendance → Marks). Changing a weight changes every rate, past periods included.

### Attendance rate

The unit is a Roll call, not a day: filter by Roll call title to get "one per day". Not counted
marks and unmarked students are left out on both sides of the fraction, so 28 Roll calls with one
Not counted mark give a rate out of 27. With nothing counted, there is no rate ("—"). Staff see
every student's; a Student account sees only its own, with its Rate band.

### My attendance

On Home it is a calendar of the last 4 weeks, each day showing that day's marks; opening it shows
the Attendance rate with its Rate band over the current **Cycle** (falling back to the same 4 weeks
when no Cycle covers today), then every marked Roll call (title, time, mark) back to the
first, filterable to those not present, 30 at a time with "Older roll calls" for the next 30. A student with no marks yet still sees it: an empty calendar
saying "No roll calls yet" and a rate of "—". A mark corrected after saving simply shows the current
mark, with no trace of the change and no Notification. A Roll call taker sees their own like anyone
else and still never another student's.

### Student attendance page

Staff's page of one student's Roll calls in a period (and title): their Attendance rate, a row of
totals per mark in list order (e.g. "Absent 3 · Late 5", unmarked counted apart; like the rate, from
the saved Roll calls only), then every Roll call they were
in, open ones tagged, filterable to those not present like **My attendance**. Both lists group by
Monday-to-Sunday week ("This week", "Last week", else the week's dates) and then by day ("Today",
"Yesterday", else the weekday), in sentence case like every heading.

### Rate band

Both levels are Facility admin settings (Administration → Attendance → Rate bands) in steps of 5%, by default 90% and 75%, the lower always below the
upper; the unrounded rate decides the band. A Student account sees it on its own rate. Staff see it
on a student's rate, on the average of each Group's rates and on the average of all shown students'
rates (each student counts equally, students without a rate are skipped).

### Roll call taker

Only Facility admins grant or withdraw it; it lapses when the account stops being an active, linked Student
account. A taker starts Roll calls, gives marks and notes (their own row included), adds or removes
students and saves; they may edit any Roll call while it is open, and none once it is saved. Their
list shows every open Roll call except those scoped to a Location, which they never see, and, for an
hour after saving, the Roll calls they took (started or saved), read-only, which they can copy into
a new one. They never delete Roll calls, see the Report or a student's attendance history, or see
Blocks or the "expected at a Location" filter. Withdrawing the grant keeps their marks and leaves
any open Roll call for staff to finish. Staff see who took each Roll call; every row of the Roll
calls list says who started it, for staff and takers alike. Attendance shows up in
their drawer and Home inside the Student account's shell, Roll calls section only. They get no
Notification about the grant.

### Home on staff

Staff Home has no Attendance tile any more (ADR 0016); Attendance contributes an **attendance** part
(order 40, `staff-home.tsx`, data in `home-rates.ts`) instead. It shows the Attendance rate today
and this facility-local week (Monday to Sunday), each coloured by its Rate band (current Mark
weights, ADR 0010) or "No Roll calls yet" when nothing counted, and a 14-day trend ending today
as an area chart (`components/week-chart.tsx`): the last 7 days in bold, each day over the same
weekday of the 7 days before (light, dashed), on a fixed 0-100% scale; hovering a day shows both
days' rates in a card. All of it comes from the cells of saved Roll calls (open ones are
ignored) through `rate.ts` (`dailyRates`, `periodRate`, `lastDays`): a day's rate pools all its counted
marks, and a day with none is a gap, never 0%. Home doesn't read the cells one by one: the
staff-only `saved_mark_counts(p_from, p_until)` (`security invoker`, so RLS applies too) counts
them per Roll call and mark, with the Roll call's start, and `rate.ts` counts those exactly as it
counts single cells (`rateMarkCounts` in `rate-cells.ts`). Which marks count, their weights and the
facility-local day stay in the app. The part links to the Report for the 14 days, and
each rate to the Report for its own range. Open Roll calls show as a chip in its
needs-attention row, linking to Roll calls (the entry's `attention`, the same count as the Roll
calls badge). A Roll call taker's open Roll calls stay a part of their Student Home.

### Cycle

Roll calls are never linked to a Cycle: Attendance simply uses the Cycle covering today as the
default date range for its Report, Roster Student panel, staff student attendance page (with a quick
Cycle selector listing all Cycles newest-first that fills `?from=&to=`) and a Student account's **My
attendance** rate (staff views fall back to the current calendar month when no Cycle covers today;
**My attendance** falls back to its Monday-aligned 4-week window).

The Report's quick ranges set the period in one tap: today, yesterday, this week, last week, this
month and, while a Cycle covers today, this Cycle.

### Report export

Staff export the Report's Table as PDF, JPEG (ADR 0013) or CSV, all built in the browser. The CSV
starts with a UTF-8 byte order mark so Excel shows Turkish characters, uses `;` where the locale
writes decimals with a comma (`,` otherwise), and has one row per student (number, name, Group when
the Report is split into Group sections, each Roll call's mark name, unmarked, or empty when the
student wasn't in it, and the rate), then the average row. Every file is named after the localized
Report title, the period and the Group and title filters (e.g. `yoklama-raporu-2026-12-01_2026-12-31.csv`).

## Out of scope

- Roll calls that start automatically or on a schedule.
- Student accounts seeing Roll calls, unless they are a Roll call taker (a Student account sees only its own marks from saved Roll calls).
- Roll call Notifications.
- A "mark the rest" bulk action.

## Navigation

In the fixed sidebar (ADR 0016) Attendance is the **Roll calls** area (the manifest's `areaLabel`),
a heading with Roll calls and the Report listed under it; the open Roll calls count shows on Roll calls. A Student account sees My attendance, and Roll calls only with
the Roll call taker grant. Staff reach the Report from the Roll calls page through the rates card
above the list (the staff Home card); a Roll call taker sees no card. On a phone (below `md`) the
open Roll calls come first, then the card, then the saved ones; from `md` up the card sits above the
one list. On a phone the Roll calls
page's floating button continues the newest open Roll call (when one exists), starts a new one and
opens the filters (also for a Roll call taker); the Report's offers Edit (while editing isn't on and
is allowed), Export (PDF, JPEG or CSV) and its filters. On a phone, a Roll call taker's **My attendance**
page also offers a floating button whose main action starts a new Roll call and whose second action
opens the Roll calls list (`/attendance`).

## Settings

Attendance's settings (Titles, Marks, Rate bands) are its category of Administration
(`/administration/attendance`); `/settings/attendance` redirects there.
