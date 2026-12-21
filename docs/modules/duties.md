# Duties: domain details

The rules behind the Duties Module's terms. Each term's definition is in `docs/CONTEXT.md`;
this page holds what the definition leaves out. Keep a new rule here, under its term.

## Terms

### Duty

Staff manage Duties through the `draft` → `active` → `archived` lifecycle (`/duties`,
`/duties/draft`, `/duties/archive`, `/duties/archive/[id]`, `/duties/draft/[id]`). Student accounts remain strictly read-only at
`/me/duties` (keeping Laundry booking as the first Module where Student accounts write Module data
per ADR 0006): the page is titled **Duties** and shows the whole active Duty plan under its title
and publish time (no plan number): every active Duty type by full name (no short code) under its
Duty area heading, in canonical order, with its instructions and the plain-text full names of the
active Students on it, or "Nobody assigned". The student's own entries are highlighted in place, and
one line at the top of the page (not a separate card) names them: "Your duty: <Duty> (with
<partners>)" ("Temizliğiniz: …"), each Duty a link that scrolls to its highlighted card; a
student with no Duty sees that line say so instead. The line is built from the same read as the
plan (`duty_plan_overview()`) and adds no new data access. Their Home part still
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
creation), optional plain-text instructions (up to 1,000 characters), a required **Duty area** (a Rep has none)
(defaulting to the default Duty area on creation, changeable during creation and afterwards,
evaluated live across active, draft, and archived views), manual display order within its Duty area
(canonical display order is Duty area order, then Duty type order within that area, owned in code by
`modules/duties/duty-order.ts`), and retire/restore state. Deleting a Duty type is blocked once
referenced by any active, draft, or archived plan. Retiring one removes its assignments from the
active plan (notifying affected active Students) and from any open draft, while leaving archived plans intact.
Retiring is also how a Duty type needed only at some times of the year is switched off and on:
besides Administration, Facility admins can retire one from its Coverage row in the draft, and
Coverage ends with a collapsed **Retired** list offering **Restore** (other staff see the list
without the actions). A retired Duty type drops out of the Fairness tally; restoring it brings its
history back.

### Rep

A Duty type created as a Rep ("Başkan"), for a Student's standing responsibility (such as floor
rep, "Kat başkanı"), which frees them from ordinary Duties. Facility admins choose Duty or Rep when
creating a Duty type, and it can't be switched afterwards. A Rep has a name, code, instructions,
retire state and its own manual order among Reps, but no Duty area. Staff assign it by hand like
any Duty, and a Student may also hold ordinary Duties by hand. A Student holding a Rep counts as
having a Duty, so fairness (per Duty or Fair-assign) skips them, and never hands a Rep out. A Rep
has no **+** in Coverage, no column in the Fairness tally, and is never a gap: nobody holding it
shows no Warn chip and adds nothing to the needs-attention count or the Duties badge. An inactive
Student still holding a Rep is a gap like any inactive Student on the plan, and blocks publishing.

Reps are recognisable on every published plan: every view by Duty (the Duties page, a Student
account's Duties page, Print, staff Home) lists them under a **Reps** heading ("Başkanlar") after
the last Duty area, and views by Student (By student, the Plan matrix, the draft) show the Rep's
code like any Duty code. A Student account's top line names its Rep on a line of its own ("Your
rep role: <Rep>", "Vazifeniz: <Rep>"), apart from "Your duty". Reps are copied with **From the
last plan** and notify Students on publish like any Duty.

### Duty plan

At most one shared `draft` and at most one `active` plan exist at a time. New plans are prepared in
the shared draft; publishing atomically archives the previous active plan, promotes the draft to
active, and notifies active Students whose Duties changed. Published plans are numbered in publish
order, and the interface shows that number only as **#N** (`#7`, or `<title> (#7)` when titled):
it says "plan" everywhere and never "round". Staff view and prepare plans through a **Plan matrix**
(Students × numbered plans using Duty short codes, with the open draft as the editable rightmost
column), a **Fairness tally** (per-Student assignment counts per active Duty type over a selectable
plan window, live-including the open draft), a **Coverage** summary (live assigned count per active
Duty type), and a printable readout of the active plan. The Duties page opens on the active plan
(By duty first, filters and Print behind icon buttons); the Plan matrix of every plan is on the
Archive page, and the Fairness tally and Coverage are part of drafting. Archived plans remain
reference records that staff can inspect and copy into a new draft (omitting inactive Students and
retired Duty types). Staff can **record a past plan**: an archived Duty plan created directly
(outside the shared draft, optionally starting from a copy of an existing plan) with a chosen
publish time earlier than the active plan's, holding at least one assignment and only active
Students and active Duty types. A publish time is a facility-local date and time (ties ordered by
creation). It slots into the sequence by publish time (renumbering later plans), counts toward the
Fairness tally like any published plan, and notifies nobody. Staff can **edit** the active plan in
place (no new number, publish time locked; active Students whose Duties changed are notified) and
any archived plan (title, assignments and publish time, which stays earlier than the active plan's;
nobody is notified). Edits add only active Students and active Duty types, but keep (and can
remove) inactive Students and retired Duty types already on an archived plan. An edit or delete is
refused if the plan changed since it was opened (ADR 0014). Staff can **delete** an archived plan
(renumbering later plans) but never the active plan, which is replaced only by publishing. Every
edit and delete is confirmed first: an edit confirmation lists the per-Student changes plus any
title or publish-time change (and, for the active plan, who will be notified); a delete
confirmation names the plan (`#N`) and warns that later plans will be renumbered.

Publishing (the draft, or a Scheduled plan's **Publish now**) lands on the Duties page with a
toast: "Plan published · N students notified" (`?published=N`, dropped from the address at once).
**Fairness** decides who is next for a Duty type, in this order: the fewest times on that Duty
type in the Fairness window (per Duty type, never the total); then the longest since they last
held it, over all plans ("never" first, a Scheduled plan the most recent); then at random among
Students still tied. It counts exactly what the Fairness tally shows: published plans in the
window plus Scheduled plans. Only active Students with no Duty in the draft are ever picked, and
retired Duty types and Reps are never handed out. Drafting offers two ways to use it:

- **Per Duty**: each active Duty type's row in Coverage has a **+** that adds one Student to it,
  the fairest by the order above; pressing again adds the next. It is disabled, with a hint, once
  every active Student has a Duty and while cell edits are still saving.
- **Fair-assign**: gives every active Student still without a Duty exactly one, filling the Duty
  types with the fewest Students in the draft first (counting those already placed, by hand or per
  Duty), then choosing who goes where by the order above, weighting repeats on the same Duty type
  more than proportionally so nobody gets one three times while others never have.

A fair-fill (either way) says whom or how many Students it assigned, with an **Undo** that removes
exactly the assignments it added (a Duty given to one of them since stays). The draft cell picker heads its
two numbers per Duty type: **This period** (the Student's count in the Fairness window) and **In
draft** (how many Students hold it in the draft). On a phone the picker is a sheet that moves on: a tap assigns the Duty and the sheet goes to the next Student, saying which one of how many it is on (with steps back and ahead), until **Done**, its close button or a swipe closes it. The active plan's title and publish line show
once, in the Duties page's header. Print gives one A4 sheet to hang on the wall, in the view on
screen (By duty or By student): the Facility's name, "Duty plan" (with the plan's title when it
has one) and the date it is valid from (its publish date; no number, no publisher), the plan
packed into columns (By duty grouped by Duty area, By student with the codes), and a key of the
Duty codes and names. Names and codes are joined "A, B" everywhere, on paper and in the matrices.

A Duty type's short code always shows as the same chip (`DutyCode`,
`modules/duties/duty-code.tsx`): a Sunken pill at 700, Warn while nobody holds it, struck through
once retired, solid Pine while picked or highlighted. The Plan matrix and the Fairness tally's
column headers show codes as plain cell text.

### Scheduled plan

Formerly "Planned round" (ADR 0018); the interface badges it **Scheduled** ("Planlandı") and lists
these plans in the **Scheduled publishing** section ("Planlanmış yayım") of the Draft page. Staff
turn the shared draft into a Scheduled plan with **Schedule publish…**, choosing a publish time (a
Cycle can fill in its first day); this frees the draft slot for the next plan. Any number of
Scheduled plans may exist, each with its own publish time. Scheduled plans are edited in place, like
archived plans, and can be unscheduled back into the shared draft when no draft is open. When its
publish time arrives, the plan is published automatically, exactly as a manual publish: the plan
active at that moment is archived, the Scheduled plan becomes active, and active Students whose
Duties changed compared with that plan are notified. Retiring a Duty type removes it from Scheduled
plans straight away (as from the open draft and the active plan). A Student deactivated while on a
Scheduled plan stays on it, flagged for staff, and is published as is, then stays flagged on the
active plan like any Student deactivated after publish. The Scheduled plan shows these gaps.
Scheduled plans appear in the Plan matrix between the active plan and the draft, marked as
planned, and count toward the Fairness tally. Student accounts see only the active plan.

Staff and Facility admins schedule, edit, unschedule, delete and **Publish now** Scheduled plans. A
publish time must be in the future; picking a Cycle fills in 00:00 on its first day once, with no
lasting link, so later Cycle edits never move it. Scheduled plans carry no number until they
publish (shown as "Scheduled · <publish time>"). Scheduling runs the same checks as publishing; gaps
that appear afterwards are warnings only and never stop the publish. **Publish now** is a manual
publish at the current time. Publishing the shared draft manually leaves Scheduled plans scheduled,
and each still replaces the active plan at its own time. If publish times are missed (the scheduler
was down), overdue Scheduled plans publish in order with their scheduled publish times, and Students
get one notification comparing the plan active before the catch-up with the final one. Edits and
deletes are confirmed, use the same optimistic concurrency as other plan edits (ADR 0014) and notify
nobody. An automatic publish notifies no staff, and only the active plan's gaps count toward Home's
needs-attention chip and the Duties badge; a Scheduled plan's gaps show on the Duties pages (ADR 0018).
An automatically published plan keeps whoever scheduled it as its publisher (there is no History
for Duty plans since the audit log was removed).

## Out of scope

- Unreviewed or scheduled automatic rota generation (a Scheduled plan publishes itself, but staff wrote and reviewed it) (staff edit manually and may trigger a fair-fill for unassigned draft Students using the Fairness tally, always reviewing before publishing).
- Target headcounts per Duty type.
- Yearly Duty cycles or separate cycle tabs (fairness uses a selectable plan window instead).
- Separate excused / on-leave duty status (unassigned Students appear as `-`).
- Completion tracking (marking Duties done or missed).
- Duty swaps or student-initiated swap requests.
- Dated or weekday-specific Duties, or scheduled daily reminders (a Scheduled plan has a publish time, but its Duties still apply every day once active).
- Showing Student accounts their upcoming Duties from a Scheduled plan.
- Assigning Duties directly to Groups or Clubs (Groups and Clubs serve as filters only).
- Filtering by Duty area or weighting Fairness / fair-assign by Duty area (Duty areas are strictly visual grouping and sorting).
- Student-side writes to Duties (Student accounts stay read-only per ADR 0006), or Print for Student accounts.
- Copying a plan as plain text (removed: unused; Print covers sharing a plan).
- Notifying Students whose own Duties did not change when a plan is published, even though every Student account sees the whole plan.
- Deleting the active Duty plan (it is only ever replaced by publishing a new one).
- Backdating a plan later than the active plan, or recording past plans with inactive Students or retired Duty types.
- Interaction with Schedules (Holiday mode, Outside paused, Exceptions, and the Live board).

## Navigation

In the fixed sidebar (ADR 0016) Duties is the **Duties** area heading, with three pages under it:
**Active plan** (`/duties`), **Draft** (`/duties/draft`) and **Archive** (`/duties/archive`); in
Turkish Aktif plan, Taslak and Arşiv. The Draft page holds the shared draft and, below it, the
**Scheduled publishing** section (`/duties/draft#planned`) listing Scheduled plans by publish time,
each opening at `/duties/draft/[id]`, so Draft stays highlighted there; the old `/duties/planned`
redirects to the section. An archived plan opens at `/duties/archive/[id]`, so Archive stays
highlighted there. Older `/duties/[id]` links (and their `/edit`) redirect to wherever the plan now
opens. A Student account sees My duties. The Duties page shows the next Scheduled plan ("Next: Scheduled · <publish time>", linking to
the Scheduled publishing section) and the last archived plans as summary cards below the plan (the
Draft is reached through the draft banner), and on a phone its floating button continues the open
draft, or starts a new plan when none is open (also once the draft has been scheduled), and opens
the Archive.

**Start new plan** (on the Duties page, and on the Draft page while no draft is open) offers an
**Empty plan** or one **From the last plan**: a copy of the most recent published plan, the active
one or, with none active, the newest archived one (omitting inactive Students and retired Duty
types, like any copy). On a computer it is a menu; on a phone the floating button asks in a dialog.
Before any plan is published it starts an empty plan at once.

On a phone the Draft page puts its matrix first: only the plan's title and **Publish** stay above
it, and the rest (Fair-assign, Coverage, Fairness, Preview, Filters, Edit title, Schedule
publish… and Discard draft) are page actions of the floating button.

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
