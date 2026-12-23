# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Staff at a boarding school for university students: teachers on duty and admins. Usage is split about evenly between two situations:

- **On duty, on the move.** A teacher on shift pulls out a phone in a corridor and needs an answer within seconds: "where should this student be right now?", or the next name on a Roll call.
- **At a desk.** On a laptop or desktop in the office or staff room, staff keep the data current: uni plans, exceptions, group memberships, group and club plans (archiving and reactivating them as timetables change), and the admin tasks (roles, locations, settings).

Staff open the app on the Live board; **Home**, one tile per Module, is a tap away in the guide. One facility has fewer than about 50 students, so a whole list fits in one view.

Student accounts use only their own pages under `/me`: **My week** (where a student can also submit a replacement uni plan), **My duties** (strictly read-only lookup of their own active Duties, instructions, and the plain-text full names of active co-assigned partners on those same Duties), and later Laundry booking. They never see the board, Roll calls, unpublished Duty drafts, archived Duty plans, other students' Duties or profiles, or staff notes. An admin links a Student account to its Student.

**Guests** are third parties with a lasting connection to the facility who are neither staff nor students (ADR 0021). An admin approves each one and ticks the Modules they may use. A Guest opens the app on their first Module and sees only their Modules, their inbox and their settings, never another person's name or other personal data. No Module supports Guests until Laundry booking ships, so until then the role isn't offered.

New Google sign-ins wait as `pending` until an admin approves them.

## Product Purpose

uniyurt is the staff's working tool for one boarding facility. It is a platform of **Modules**, each covering one job, built on a shared **Core** that holds the people, Groups and Clubs, roles and Notifications every Module uses (ADR 0003). Success means staff run the facility's routine from one place, trust what it shows them, and spend little effort keeping it current.

- **Schedules** (the first Module) shows, live, where every student *should* be right now. It works this out from the schedules on file: each student's weekly uni plan, one-off dated exceptions, and the active weekly plans of the Groups and Clubs they belong to. When nothing applies, the student is at the Facility.
- **Attendance** comes next: staff take a **Roll call** (*Yoklama*) and give each student a mark.
- **Duties** follows: staff assign standing daily chores through a `draft` → `active` → `archived` **Duty plan** lifecycle built on a managed catalog of **Duty types**, and Student accounts look up their own active Duties and active co-assigned partners read-only on `/me/duties`.
- Planned next: **Laundry booking** (ADR 0006).

## Positioning

uniyurt records what staff observe, and never detects or infers where anyone is. Nobody checks in or out. A Roll call is a record taken by staff, and it never changes the board.

The Schedules board is a deterministic projection of the schedules, built on one shared resolution rule: exception > uni plan > group plan > Facility. The database function `board_at()` applies it, so every client gives the same answer for any moment, the future included (time slider, "Coming up next" via `board_next()`). The board can only be as accurate as the schedules behind it, so making schedule upkeep fast is part of the product.

## Operating Context

**Core**

- Signed-in users open the app on their **Home** (staff at `/home`, Student accounts at `/me`). Staff Home is one overview page, not tiles per Module: a needs-attention row (open Roll calls, waiting Uni plan submissions, pending Users for admins), then pinned Announcements and the parts the Modules contribute through the registry (ADR 0016). Navigation itself is being rebuilt as one fixed sidebar and tab bar (ADR 0016).
- **Notifications** arrive in an in-app inbox, with Web Push as optional delivery and no email (ADR 0005). Announcements are a Core record and are pinned in that inbox (ADR 0006).
- Users and roles, Students, Groups, Clubs and Memberships, localization, facility time and settings are Core. Each Module has its own code under `modules/<id>/` (ADR 0004).

**Schedules**

- The live board is grouped by location. It has a time slider and refreshes itself on a timer.
- Student and group detail pages are read-only. Plans are edited on dedicated `/plan` pages reached through **Edit**. Exceptions and group memberships stay editable inline because staff add them ad hoc.
- Global manual switch: **Holiday mode** (pauses all uni plans). Per student: **Outside paused**. Per Group or Club: which plan is active, with older ones kept as **Archived plans**. Locations belong to Schedules.
- Tasks also include bulk student creation by paste and bulk actions on selected students.

**Attendance**

- Staff start a Roll call by hand on a phone, work down an A–Z list, and tap a mark for each student.

**Duties**

- Admins maintain the ordered catalog of **Duty types** (unique name, optional instructions, retire/restore, delete when unused) in Settings; all staff read it.
- Standing daily **Duty plans** follow a `draft` → `active` → `archived` lifecycle (at most one shared draft and one active plan at a time) across `/duties`, `/duties/draft`, `/duties/archive`, `/duties/archive/[id]` (an archived plan) and `/duties/draft/[id]` (a Scheduled plan). Publishing atomically archives the prior active plan and sends immediate Core Notifications (`duties_updated` / `duties_cleared`) strictly to active Student accounts whose Duties changed.
- Student accounts see only their own active Duties and the plain-text full names of active co-assigned partners at `/me/duties` via a narrow `my_duties()` RPC without widening `students` RLS — strictly read-only, keeping Laundry booking as the first Module where Student accounts write Module data (ADR 0006).

Domain glossary and rules: `docs/CONTEXT.md`. Open feature ideas and links to the specs already written: `docs/feature-ideas.md`.

## Capabilities and Constraints

- Stack: Next.js 16 (App Router, Cache Components), Supabase (Postgres, Auth with Google only, RLS), Tailwind 4, pnpm.
- Permissions: all staff can read everything. Staff and admins edit schedule data, take/edit/delete Roll calls, and draft/publish Duty plans. Only admins create or delete students, locations and groups, manage Roll call lists and Duty types in Settings, change settings, and assign roles. Student accounts remain strictly read-only on `/me/duties` (seeing only their own active Duties and active co-assigned partner names). Guests use only the Modules an admin gives them. Modules add no roles of their own.
- Two system locations, **Facility** and **Uni**, can be renamed and recoloured but not deleted. Locations have user-chosen colours.
- Fully localized. Every UI string lives in `locales/<code>/messages.json` and every date/time format in `locale.json`. **Turkish is the primary working language and the default locale**, with English (the source locale for message keys) and German also shipped. Layouts must handle Turkish string lengths and casing (dotted/dotless i). Names always read "Firstname Lastname" (`common.fullName`), and lists sort by it. User data is never translated.
- Icons: `lucide-react` only.

## Out of Scope

**Platform**

- More than one facility per installation.
- Check-in, or any automatic presence detection. Nothing a Module records changes the board.
- Email, from any Module.
- Turning Modules on or off per installation.
- Native mobile apps. The web app, installed to the Home Screen, is the phone client.

**Schedules**

- Plan history and versioning.
- Entries that run past midnight.
- Importing from external calendars.
- Per-group exceptions.
- Staff editing a submission before confirming it.

**Attendance**

- Roll calls that start automatically or on a schedule.
- Student accounts seeing Roll calls or their own marks.
- Roll call Notifications.
- A "mark the rest" bulk action.

**Duties**

- Rotation helper or automatic rota generation.
- Completion tracking (marking Duties done or missed).
- Duty swaps or student-initiated swap requests.
- Dated or weekday-specific Duties, or scheduled daily reminders.
- Assigning Duties directly to Groups or Clubs (Groups and Clubs are filters only).
- Student-side writes to Duties (Student accounts remain strictly read-only per ADR 0006).
- Editing or deleting archived Duty plans, or live-editing the active plan outside the draft → publish flow.
- Interaction with Schedules (Holiday mode, Outside paused, Exceptions, and the Live board).

## Brand Commitments

The product name is **uniyurt** (lowercase); the repository and package keep the old working name, unitakip. In code the name lives only in `APP_NAME` (`lib/app-name.ts`): the wordmark, page titles, the installed app's manifest and the PDF creator use it, and messages write it as `{app}`. No logo, brand assets or voice guide exist yet.

## Evidence on Hand

- Dev sample data: `supabase/seed.sql`.
- No testimonials, usage metrics or school identity assets. Do not invent any.

## Product Principles

**Platform**

1. **Phone first on the move, desk for upkeep.** Every Module serves the corridor on a phone and the office on a laptop, and must work well in both.
2. **One Core, no duplicated people data.** Students, Groups, Clubs and Users live once, in the Core. Modules point at them and never keep their own copies.
3. **Make keeping data current cheap.** What staff see is only as true as what was entered. Entry and editing should be fast and forgiving, and changes should be attributed.
4. **Turkish-first, fully localized.** No hard-coded strings or formats. Design for Turkish text first.

**Schedules**

1. **Answer "where is X now?" at a glance.** On a phone, mid-corridor, the board answers before anything else on the screen gets attention.
2. **Show why, not just where.** Staff should be able to see which source put a student somewhere (exception, uni plan, group, or default), because they trust the board only when the reasoning is visible.
3. **One rule, everywhere.** Every view shows the same resolution the database gives. No client-side reinterpretation.
