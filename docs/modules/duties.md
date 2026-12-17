# Duties: domain details

The rules behind the Duties Module's terms. Each term's definition is in `docs/CONTEXT.md`;
this page holds what the definition leaves out. Keep a new rule here, under its term.

## Terms

### Duty

Staff manage Duties through the `draft` → `active` → `archived` lifecycle (`/duties`,
`/duties/draft`, `/duties/archive`, `/duties/[id]`). Student accounts remain strictly read-only at
`/me/duties` (keeping Laundry booking as the first Module where Student accounts write Module data
per ADR 0006): the page is titled **Duties** and shows the whole active Duty plan under its title
and publish time (no round number): every active Duty type by full name (no short code) under its
Duty area heading, in canonical order, with its instructions and the plain-text full names of the
active Students on it, or "Nobody assigned". The student's own entries are highlighted in place,
with no separate card; a student with no Duty sees one line saying so. Their Home part still
shows only their own Duties — never drafts, archived plans, inactive Students, or other
Students' profiles or schedules.

### Duty area

A visual section for organizing **Duty types** (e.g. "Kitchen", "Hallway") managed by Facility admins in
Administration → Duties (readable by all staff): a unique trimmed name (1–120 characters, case-insensitive trimmed
uniqueness) and manual display order, with no colour swatch, short code, or retire state. Distinct
from student **Groups** and Schedules **Locations**. One seeded **default Duty area** (initially
named "General") always exists: Facility admins can rename and reorder it, but never delete it or move its
default role elsewhere. Deleting any other Duty area moves all of its Duty types (active and
retired) to the end of the default Duty area in their existing relative order. Duty areas are
strictly for visual grouping and sorting — on staff views and as headings on a Student account's
Duties page — add no toolbar filter, and have no effect on Fairness tally calculations or
fair-assign.

### Duty type

One entry in the Facility's ordered chore catalog managed by Facility admins in Administration → Duties (`duty_types`,
readable by all staff): a unique trimmed name (1–120 characters, case-insensitive trimmed
uniqueness), a required unique short **code** (1–4 uppercase alphanumeric characters without spaces,
case-insensitive uniqueness across active and retired Duty types, auto-suggested from the name on
creation), optional plain-text instructions (up to 1,000 characters), a required **Duty area**
(defaulting to the default Duty area on creation, changeable during creation and afterwards,
evaluated live across active, draft, and archived views), manual display order within its Duty area
(canonical display order is Duty area order, then Duty type order within that area, owned in code by
`modules/duties/duty-order.ts`), and retire/restore state. Deleting a Duty type is blocked once
referenced by any active, draft, or archived plan. Retiring one removes its assignments from the
active plan (notifying affected active Students) and from any open draft, while leaving archived plans intact.

### Duty plan

At most one shared `draft` and at most one `active` plan exist at a time. New rounds are planned in
the shared draft; publishing atomically archives the previous active plan, promotes the draft to
active, and notifies active Students whose Duties changed. Staff view and plan rounds through a **Round matrix** (Students × numbered
rounds using Duty short codes, with the open draft as the editable rightmost column), a **Fairness
tally** (per-Student assignment counts per active Duty type over a selectable round window,
live-including the open draft), a **Coverage** summary (live assigned count per active Duty type),
and a printable **Current round** readout. The Duties page opens on the Current round (By duty
first, filters and Print behind icon buttons); the Round matrix of every round is on the Archive
page, and the Fairness tally and Coverage are part of drafting. Archived plans remain reference records that
staff can inspect and copy into a new draft (omitting inactive Students and retired Duty types).
Staff can **record a past round**: an archived Duty plan created directly (outside the shared draft,
optionally starting from a copy of an existing plan) with a chosen publish time earlier than the
active plan's, holding at least one assignment and only active Students and active Duty types. A
publish time is a facility-local date and time (ties ordered by creation). It slots into the round
sequence by publish time (renumbering later rounds), counts toward the Fairness tally like any
published round, and notifies nobody. Staff can **edit** the active plan in place (no new round,
publish time locked; active Students whose Duties changed are notified) and any archived plan
(title, assignments and publish time, which stays earlier than the active plan's; nobody is
notified). Edits add only active Students and active Duty types, but keep (and can remove) inactive
Students and retired Duty types already on an archived plan. An edit or delete is refused if the
plan changed since it was opened (ADR 0014). Staff can **delete** an archived plan (renumbering
later rounds) but never the active plan, which is replaced only by publishing. Every edit and delete
is confirmed first: an edit confirmation lists the per-Student changes plus any title or
publish-time change (and, for the active plan, who will be notified); a delete confirmation names
the round and warns that later rounds will be renumbered.

### Planned round

Staff turn the shared draft into a Planned round with **Schedule publish…**, choosing a publish time
(a Cycle can fill in its first day); this frees the draft slot for the next round. Any number of
Planned rounds may exist, each with its own publish time. Planned rounds are edited in place, like
archived plans, and can be unscheduled back into the shared draft when no draft is open. When its
publish time arrives, the round is published automatically, exactly as a manual publish: the plan
active at that moment is archived, the Planned round becomes active, and active Students whose
Duties changed compared with that plan are notified. Retiring a Duty type removes it from Planned rounds
straight away (as from the open draft and the active plan). A Student deactivated while on a Planned
round stays on it, flagged for staff, and is published as is, then stays flagged on the active plan
like any Student deactivated after publish. The Planned round shows these gaps. Planned rounds appear in the Round matrix between the active plan and the draft,
marked as planned, and count toward the Fairness tally. Student accounts see only the active plan.

Staff and Facility admins schedule, edit, unschedule, delete and **Publish now** Planned rounds. A
publish time must be in the future; picking a Cycle fills in 00:00 on its first day once, with no
lasting link, so later Cycle edits never move it. Planned rounds carry no round number until they
publish (shown as "Planned · <publish time>"). Scheduling runs the same checks as publishing; gaps
that appear afterwards are warnings only and never stop the publish. **Publish now** is a manual
publish at the current time. Publishing the shared draft manually leaves Planned rounds scheduled,
and each still replaces the active plan at its own time. If publish times are missed (the scheduler
was down), overdue Planned rounds publish in order with their scheduled publish times, and Students
get one notification comparing the plan active before the catch-up with the final one. Edits and
deletes are confirmed, use the same optimistic concurrency as other plan edits (ADR 0014) and notify
nobody. An automatic publish notifies no staff, and only the active plan's gaps count toward Home's
needs-attention chip and the Duties badge; a Planned round's gaps show on the Duties pages (ADR 0018).
An automatically published plan keeps whoever scheduled it as its publisher (there is no History
for Duty plans since the audit log was removed).

## Out of scope

- Unreviewed or scheduled automatic rota generation (a Planned round publishes itself, but staff wrote and reviewed it) (staff edit manually and may trigger a fair-fill for unassigned draft Students using the Fairness tally, always reviewing before publishing).
- Target headcounts per Duty type.
- Yearly Duty cycles or separate cycle tabs (fairness uses a selectable round window instead).
- Separate excused / on-leave duty status (unassigned Students appear as `-`).
- Completion tracking (marking Duties done or missed).
- Duty swaps or student-initiated swap requests.
- Dated or weekday-specific Duties, or scheduled daily reminders (a Planned round has a publish time, but its Duties still apply every day once active).
- Showing Student accounts their upcoming Duties from a Planned round.
- Assigning Duties directly to Groups or Clubs (Groups and Clubs serve as filters only).
- Filtering by Duty area or weighting Fairness / fair-assign by Duty area (Duty areas are strictly visual grouping and sorting).
- Student-side writes to Duties (Student accounts stay read-only per ADR 0006), or Print for Student accounts.
- Copying a round as plain text (removed: unused; Print covers sharing a round).
- Notifying Students whose own Duties did not change when a plan is published, even though every Student account sees the whole plan.
- Deleting the active Duty plan (it is only ever replaced by publishing a new one).
- Backdating a round later than the active plan, or recording past rounds with inactive Students or retired Duty types.
- Interaction with Schedules (Holiday mode, Outside paused, Exceptions, and the Live board).

## Navigation

In the fixed sidebar (ADR 0016) Duties is the **Duties** area heading, with Active plan, Draft,
Planned and Archive listed under it (`/duties`, `/duties/draft`, `/duties/planned`, `/duties/archive`;
Planned lists Planned rounds by publish time, each opening at `/duties/[id]`). A Student account sees My duties.
The Duties page shows the next Planned round ("Next: Planned · <publish time>") and the last archived rounds as summary cards below the plan (the Draft is reached
through the draft banner), and on a phone its floating button continues the open draft, or starts a
new round when none is open (also once the draft has been scheduled), and opens the Archive.

Staff Home has no Duties tile any more (ADR 0016); the Duty plan in brief is added there as a
staff Home part in a later change. The active plan's gaps (unassigned Duty types and inactive
Students) show as a chip in Home's needs-attention row, linking to Duties (the entry's `attention`,
the same count as the Duties badge).

## Staff Home part

Staff Home (`/home`, order 50) shows **Duty plan**: the active Duty plan grouped by Duty area (canonical
order), each active Duty type with its name and Students sorted by name; inactive Students carry the
Inactive badge, an unstaffed Duty type reads "Nobody assigned". Every area is always shown as a heading over
its list, on every screen size (nothing collapses). With no active plan it shows "No active
plan" linking to `/duties/draft`; an open draft changes nothing. The card links to `/duties`. Model in
`staff-home-model.ts`, read in `staff-home.tsx`.

## Settings

Duties' settings (Areas, Types) are its category of Administration (`/administration/duties`);
`/settings/duties` redirects there.
