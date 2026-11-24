# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Staff at a boarding school for university students: teachers on duty and admins. Usage is split about evenly between two situations:

- **On duty, on the move.** A teacher on shift pulls out a phone in a corridor and needs an answer within seconds: "where should this student be right now?", or the next name on a Roll call.
- **At a desk.** On a laptop or desktop in the office or staff room, staff keep the data current: uni plans, exceptions, group memberships, group plans for each season, and the admin tasks (roles, locations, seasons, settings).

Staff open the app on the Live board; **Home**, one tile per Module, is a tap away in the guide. One facility has fewer than about 50 students, so a whole list fits in one view.

Student accounts use only their own pages under `/me`. That means **My week** today (where a student can also submit a replacement uni plan), and later the parts of Duties and Laundry booking that concern them. They never see the board, Roll calls or other students. An admin links a Student account to its Student. New Google sign-ins wait as `pending` until an admin approves them.

## Product Purpose

unitakip is the staff's working tool for one boarding facility. It is a platform of **Modules**, each covering one job, built on a shared **Core** that holds the people, Groups and Clubs, roles, History and Notifications every Module uses (ADR 0003). Success means staff run the facility's routine from one place, trust what it shows them, and spend little effort keeping it current.

- **Schedules** (the first Module) shows, live, where every student *should* be right now. It works this out from the schedules on file: each student's weekly uni plan, one-off dated exceptions, and the activity groups' plans for the active season. When nothing applies, the student is at the Facility.
- **Attendance** comes next: staff take a **Roll call** (*Yoklama*) and give each student a mark.
- Planned after that, in order: **Duties**, then **Laundry booking** (ADR 0006).

## Positioning

unitakip records what staff observe, and never detects or infers where anyone is. Nobody checks in or out. A Roll call is a record taken by staff, and it never changes the board.

The Schedules board is a deterministic projection of the schedules, built on one shared resolution rule: exception > uni plan > group plan > Facility. The database function `board_at()` applies it, so every client gives the same answer for any moment, the future included (time slider, "Coming up next" via `board_next()`). The board can only be as accurate as the schedules behind it, so making schedule upkeep fast is part of the product.

## Operating Context

**Core**

- Signed-in users open the app on their first Module's first section (staff on the Live board, Student accounts on My week). **Home** (staff at `/home`, Student accounts at `/me`), first in the guide, has one tile per Module they can use, each with a live summary and shortcuts to its sections. Schedules' tile tells staff how many students are at the Facility now and stands out with the count when Uni plan submissions wait; a Student account sees its current Block. Inside a Module the guide shows Home plus that Module's sections; on a Core page, Home plus one link per Module. Phones use a drawer, with no bottom tabs.
- **Notifications** arrive in an in-app inbox, with Web Push as optional delivery and no email (ADR 0005). Announcements are a Core record and are pinned in that inbox (ADR 0006).
- Every change is recorded with an author and before/after snapshots in an audit log, which has its own History page.
- Users and roles, Students, Groups, Clubs and Memberships, localization, facility time and settings are Core. Each Module has its own code under `modules/<id>/` (ADR 0004).

**Schedules**

- The live board is grouped by location. It has a time slider and refreshes itself on a timer.
- Student and group detail pages are read-only. Plans are edited on dedicated `/plan` pages reached through **Edit**. Exceptions and group memberships stay editable inline because staff add them ad hoc.
- Global manual switches: **Holiday mode** (pauses all uni plans) and the **active season**. Per student: **Outside paused**. Locations and Seasons belong to Schedules.
- Tasks also include bulk student creation by paste and bulk actions on selected students.

**Attendance**

- Staff start a Roll call by hand on a phone, work down an A–Z list, and tap a mark for each student. Its spec is still to be written.

Domain glossary and rules: `docs/CONTEXT.md`. Open feature ideas and links to the specs already written: `docs/feature-ideas.md`.

## Capabilities and Constraints

- Stack: Next.js 16 (App Router, Cache Components), Supabase (Postgres, Auth with Google only, RLS), Tailwind 4, pnpm.
- Permissions: all staff can read everything. Staff and admins edit schedule data. Any staff member can take, edit and delete Roll calls. Only admins create or delete students, locations, groups and seasons, change settings, and assign roles. Modules add no roles of their own.
- Two system locations, **Facility** and **Uni**, can be renamed and recoloured but not deleted. Locations have user-chosen colours.
- Fully localized. Every UI string lives in `locales/<code>/messages.json` and every date/time format in `locale.json`. **Turkish is the primary working language and the default locale**, with English (the source locale for message keys) and German also shipped. Layouts must handle Turkish string lengths and casing (dotted/dotless i). Name order comes from messages (`common.fullName` / `common.sortName`). User data is never translated.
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

## Brand Commitments

The product name is **unitakip** (lowercase). No logo, brand assets or voice guide exist yet. `public/` holds only the Next.js scaffold SVGs.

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
