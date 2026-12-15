# Module code layout

> Partly superseded: the **Caching** bullet was never adopted. Reads stay dynamic and RLS-scoped
> through the request's cookie-bound Supabase client, and Server Actions use `revalidatePath` and
> `refresh()`; `"use cache"` would need the service-role client and bypass RLS. See
> `docs/module-conventions.md`, "Reads and invalidation".

Each Module (ADR 0003) keeps its code, routes, database objects and messages in a predictable place,
so a new Module copies Schedules' shape and the Core/Module rules are checked by tools, not memory.

- **Code.** A Module lives in `modules/<id>/` (server code, components, unit tests). `lib/` and
  `components/` hold only the Core and shared UI. `lib/database.types.ts` stays one generated
  Core file.
- **Published read interface.** `modules/<id>/index.ts` (`server-only`) is the Module's only
  importable entry; today's board-read module becomes part of Schedules' entry. ESLint
  (`no-restricted-imports` in `eslint.config.mjs`) forbids importing past another Module's entry,
  and forbids the Core, `lib/` and the shared `components/` alike, importing `modules/` at all.
  Core pages and the shells read Modules only through the registry, never a Module's entry. A
  Module's own code and pages (its route group, `app/**/(<id>)/**`) may use its internals. Lint
  finds the Modules from the `modules/*/` folders, so nothing else lists them.
- **Manifest.** `modules/<id>/manifest.ts` is client-safe: id, name key, icon, the URL prefixes the
  Module owns and its guide sections per shell. The guide finds the current Module by matching
  the pathname against those prefixes.
- **Registry.** `modules/registry.ts` is the one composition root allowed to import every Module,
  in display order. Core pages under `app/` (Home, the guide, History, Settings) read it; each
  entry contributes `hubSummary(supabase, t, viewer)` (a short translated line, an optional
  attention tone, optional links (label and href) that Home shows before the manifest's
  shortcuts, or `null` to hide the tile) and, optionally, History describers for its audit
  kinds, guide extras and a Settings section. Home renders each summary in its own `<Suspense>`;
  a failing one shows the tile without a summary. The shell layout loads every Module's guide
  extras and the client guide shows the current Module's.
- **Routes.** Staff pages sit under `app/[lang]/(staff)/` with one route group per Module, all
  under the one `[lang]` root layout. New Modules get a URL prefix (`/attendance`, `/laundry`,
  …); Schedules keeps `/board`, `/students`, `/groups`, `/clubs`, `/exceptions`. Staff Home is
  `/home`. The Student shell lives under `/me`: `/me` is Home, `/me/week` is My week,
  `/me/<module>` for others; `/my-week/*` redirects permanently. Signed-in users land on Home.
- **Database.** Everything stays in `public`. Migrations are flat (the Supabase CLI reads no
  subfolders) and named `<timestamp>_<id>_<what>.sql`; existing files keep their names. A
  Module's tables, RLS policies and functions live in its own migrations and use the Core's role
  helpers and audit triggers. A Module may write its own audit trigger when the Core's
  `write_audit_log` (one entry per row change) would log the wrong things; Attendance's Roll calls
  do (`docs/module-conventions.md`). SQL tests go in `supabase/tests/<id>/`.
- **Settings.** A Module with scalar settings has its own one-row settings table (`<id>_settings`)
  with typed columns, RLS and an audit trigger. Managed lists keep their own tables and are not
  part of it: Attendance's Roll call titles and marks have theirs, and its scalar settings (the
  Rate band levels) are in `attendance_settings`. `app_settings` keeps only the Core's columns; all three of
  Schedules' settings (`active_season_id`, `holiday_mode` and `uni_plans_expected_from`) move to
  `schedules_settings`.
- **Messages.** One `messages.json` per locale; each new Module gets one top-level namespace named
  after its id. Schedules' existing keys stay where they are.
- **Caching.** A Module tags its cached reads `<id>:<thing>` and invalidates only its own tags, in
  its own Server Actions.
- **Move first.** Schedules moves into `modules/schedules/` in one mechanical change, with no
  behaviour change, before any Attendance work, so the lint rule holds from the start.

## Considered options

- **Flat `lib/` with file-name prefixes, or Module code colocated in `app/…/_lib`.** Rejected: no
  single place per Module, and Home and other Modules must import Module code from outside its
  routes.
- **URL prefix for Schedules too** (`/schedules/board`). Rejected: breaks existing links and
  bookmarks for no gain.
- **One URL per Module for both roles, shell chosen by role in the layout.** Rejected: layouts
  aren't re-checked on navigation, and the two shells stay separate. (One exception since
  then: the Roll call pages a Roll call taker shares with staff, ADR 0008.)
- **A Postgres schema per Module.** Rejected: extra exposed schemas and grants for about 55 users;
  migration and test names carry the grouping instead.
- **Generic key-value Module settings.** Rejected: loses typed columns, foreign keys
  (`active_season_id`) and readable audit snapshots.
- **One message file per Module.** Rejected: the typed message keys, fallback merge and
  `i18n:check` work on one file today.
- **Move Schedules gradually.** Rejected: until it is done, Schedules code in `lib/` would count as
  Core and break the lint rule.
