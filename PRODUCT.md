# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Staff at a boarding school for university students: teachers on duty and admins. Usage is split about evenly between two situations:

- **On duty, on the move.** A teacher on shift pulls out a phone in a corridor and needs to know "where should this student be right now?" within seconds.
- **At a desk.** On a laptop or desktop in the office or staff room, staff keep the data current: uni plans, exceptions, group memberships, group plans for each season, and the admin tasks (roles, locations, seasons, settings).

One facility has fewer than about 50 students, so the whole board can fit in one view.

Students use the app only through **My week**: a Student account linked by an admin sees its own week and can submit a replacement uni plan. It never sees the board or other students. New Google sign-ins wait as `pending` until an admin approves them.

## Product Purpose

unitakip shows, live, where every student *should* be right now. It works out the answer from the schedules on file: each student's weekly uni plan, one-off dated exceptions, and the activity groups' plans for the active season. When nothing applies, the student is at the Facility. Success means staff trust the board without having to call around, and keeping the schedules current takes little effort.

## Positioning

unitakip is not an attendance tracker. Nobody checks in or out. The board is a deterministic projection of the schedules, built on one shared resolution rule: exception > uni plan > group plan > Facility. The database function `board_at()` applies it, so every client gives the same answer for any moment, the future included (time slider, "Coming up next" via `board_next()`). The board can only be as accurate as the schedules behind it, so making schedule upkeep fast is part of the product.

## Operating Context

- The live board is grouped by location. It has a time slider and refreshes itself on a timer.
- Student and group detail pages are read-only. Plans are edited on dedicated `/plan` pages reached through **Edit**. Exceptions and group memberships stay editable inline because staff add them ad hoc.
- Global manual switches: **Holiday mode** (pauses all uni plans) and the **active season**. Per student: **Outside paused**.
- Every change to exceptions and plan entries is recorded with an author and before/after snapshots in an audit log, which has its own History page.
- Tasks also include bulk student creation by paste and bulk actions on selected students.
- Domain glossary and rules: `docs/CONTEXT.md`. Open feature ideas and links to the specs already written: `docs/feature-ideas.md` (for example scheduled season switching, notifications, kiosk mode, attendance).

## Capabilities and Constraints

- Stack: Next.js 16 (App Router, Cache Components), Supabase (Postgres, Auth with Google only, RLS), Tailwind 4, pnpm.
- Permissions: all staff can read everything. Staff and admins edit schedule data. Only admins create or delete students, locations, groups and seasons, change settings, and assign roles.
- Two system locations, **Facility** and **Uni**, can be renamed and recoloured but not deleted. Locations have user-chosen colours.
- Fully localized. Every UI string lives in `locales/<code>/messages.json` and every date/time format in `locale.json`. **Turkish is the primary working language and the default locale**, with English (the source locale for message keys) and German also shipped. Layouts must handle Turkish string lengths and casing (dotted/dotless i). Name order comes from messages (`common.fullName` / `common.sortName`). User data is never translated.
- Icons: `lucide-react` only.
- Out of scope for v1: check-in/attendance, plan versioning, entries that run past midnight, calendar import, per-group exceptions.

## Brand Commitments

The product name is **unitakip** (lowercase). No logo, brand assets or voice guide exist yet. `public/` holds only the Next.js scaffold SVGs.

## Evidence on Hand

- Dev sample data: `supabase/seed.sql`.
- No testimonials, usage metrics or school identity assets. Do not invent any.

## Product Principles

1. **Answer "where is X now?" at a glance.** On a phone, mid-corridor, the board answers before anything else on the screen gets attention.
2. **Show why, not just where.** Staff should be able to see which source put a student somewhere (exception, uni plan, group, or default), because they trust the board only when the reasoning is visible.
3. **Make keeping data current cheap.** The board is only as true as the schedules. Entry and editing should be fast and forgiving, and changes should be attributed.
4. **One rule, everywhere.** Every view shows the same resolution the database gives. No client-side reinterpretation.
5. **Turkish-first, fully localized.** No hard-coded strings or formats. Design for Turkish text first.
