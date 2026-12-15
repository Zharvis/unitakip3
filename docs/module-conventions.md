# Module conventions

Where a Module (see `docs/CONTEXT.md`, "Module" and "Core") puts its routes, database objects,
tests and messages, and how it reads and invalidates data, so the next Module copies Schedules' shape. The decisions behind
these rules are in ADR 0003 and ADR 0004; this page is the checklist. `<id>` is the Module's id,
lower case (`schedules`, `attendance`, …).

## Routes

- Staff pages sit under `app/[lang]/(staff)/`, which holds the staff shell's `layout.tsx`. Inside
  it, one route group per area: `(core)` for the Core's pages (home, Administration, and the Roster: students, groups,
  clubs) and `(<id>)` for each Module (`(schedules)`: board, exceptions, locations, submissions;
  `(attendance)`: attendance; `(duties)`: duties).
- Settings (`/settings`, every User's own page) is the one page shared by both shells: it lives in
  `app/[lang]/(settings)/`, whose layout picks the viewer's shell like `(roll-calls)`. Its sections
  (Account, Language, Appearance, Notifications, About) are Core and nothing in them is facility-wide.
  The inbox's settings link is `/settings#notifications`; `/inbox/settings` and `/me/inbox/settings`
  redirect there (`lib/access.ts`). That table holds only Core URLs: a Module's own legacy URL redirects
  from a page in its route group (`/locations` -> Administration -> Schedules).
- The Roster (ADR 0011, `lib/roster.ts`) owns `/students`, `/groups` and `/clubs`. The plan editors
  under those URLs (`/students/[id]/plan`, `/groups/[id]/plan`, `/clubs/[id]/plan`) are Schedules'
  pages and stay in `(schedules)`, next to their Server Actions; the guide shows them as part of
  the Roster. A folder such as `students/[id]/` may exist in both groups as long as no two pages
  resolve to the same URL.
- Student account pages sit under `app/[lang]/(student)/`, the student shell, all under `/me`:
  `(core)/me` is their Home and each Module's pages are at `/me/<module>` in its own group
  (Schedules: `(schedules)/me/week`, My week; Duties: `(duties)/me/duties`, Duties).
- Not found and failed pages stay in the viewer's shell: each shell's group ((staff), (student),
  (roll-calls), (settings)) has a `not-found.tsx` and an `error.tsx` (`components/not-found-page.tsx`,
  `components/page-error.tsx`), so a Module page just calls `notFound()` or lets an error throw. A URL
  no page matches lands in `(unmatched)/[...path]`, not found in the viewer's shell (none when signed
  out). `app/[lang]/error.tsx` catches a public page or a failing shell; `app/global-error.tsx` the root
  layout.
- Every shell stays under the one `app/[lang]/layout.tsx` root layout. Never add a second root
  layout: moving between root layouts is a full page reload.
- Route groups don't change URLs. Two groups must not resolve to the same path. Schedules keeps
  its unprefixed URLs (`/board`, `/exceptions`, …); a new Module gets its own prefix
  (`/attendance`, …).
- Access is checked in the server-only data layer on every page and Server Action
  (`requireStaff()`, …), never in a layout or the proxy. A Core page that renders Module parts
  (Home, Administration) checks it in its own body first, not only inside each Module's part.
- A Module's pages are its route group: lint gives `app/**/(<id>)/**` its internals, whatever the
  URL segments. Code outside every Module's group (Core pages, the shells, the proxy) reads
  Modules only through the registry.

## Migrations

- Flat in `supabase/migrations/` (the Supabase CLI reads no subfolders), named
  `<timestamp>_<id>_<what>.sql`, for example `20261201000000_attendance_roll_calls.sql`.
- Existing files keep their names; don't rename a migration that has run.
- Timestamps are synthetic, one day apart and ahead of the real date. A new migration must sort
  after every existing one, or `supabase db push` rejects it at deploy; a name with the real time
  (`supabase migration new`) sorts too early. Create migrations with `pnpm db:new <id>_<what>`,
  which takes the day after the latest one. The pre-commit hook checks staged new migrations
  against `HEAD`, and CI checks a pull request's against its base
  (`scripts/check-migration-order.mjs`).
- The deploy pushes migrations before the new code is live, so the previous release runs against
  the new schema until Dokploy finishes. Every migration must work with the previously deployed
  release: destructive changes (dropping or renaming a column or function, tightening a constraint)
  ship one release after the code stops using them.
- A Module's tables, RLS policies and functions live in its own migrations and use the Core's role
  helpers and audit triggers. Everything stays in the `public` schema.
- The Core's `write_audit_log` logs one entry per row change. Where that logs the wrong things a
  Module writes its own trigger, still into `audit_log`. Attendance's `roll_calls` and
  `roll_call_students` use `write_roll_call_audit` and `write_roll_call_student_audit`: while a
  Roll call is open only its start and its save are History (not every tap of a mark), the save
  carries the counts at save time, and deleting a Roll call doesn't log one entry per student
  row its cascade removes. Its lists (titles, marks) use `write_audit_log`. Duties follows the same
  pattern: `duty_types` uses `write_audit_log`, while the Duty plan commands write `duty_plans` and
  `duty_assignments` entries directly so unpublished draft edits and discards never enter History.
  `publish_duty_plan_draft()`, `record_duty_plan_past_round()`, `edit_published_duty_plan()` and
  `delete_archived_duty_plan()` write them through the internal `log_duty_plan_change()` helper
  (with a `reason` for record, edit and delete), and `retire_duty_type()` writes its own. These
  commands bypass the Duty plan guards through the transaction-local `duties.privileged_op` flag
  (`'publish'` for the plan commands, `'retire'` for retiring); the flag names the guard bypass, not
  only the publish command. One more exception there: a `duty_assignments`
  entry's `row_id` is the Student's id, not an assignment row's, because one entry summarizes a
  Student's whole change of Duties across many rows. Student History still finds it by
  `student_id` in the entry's data, as for every other table.
- `public.students` uses column-level `SELECT` grants (`20261118000000_student_accounts.sql`,
  excluding `notes`); any new column on `students` read by signed-in users must explicitly run
  `grant select (<col>) on public.students to authenticated;`.
- `supabase/seed.sql` runs `disable trigger user` on `roll_calls` and `duty_plans` for backdated
  fixtures; any new `BEFORE INSERT` trigger populating a `NOT NULL` column must be explicitly
  re-enabled during seeding (`enable trigger <name>`).
- Trigger-populated `NOT NULL` columns without a SQL `DEFAULT` (such as `public_id`) appear as
  required on generated `Insert` types; pass the shared sentinel (`GENERATED_PUBLIC_ID` in
  `lib/supabase.ts`) rather than repeating casts or hand-editing `lib/database.types.ts`.

## SQL tests

- Core tests: `supabase/tests/*.test.sql`. A Module's tests: `supabase/tests/<id>/*.test.sql`
  (Schedules: `supabase/tests/schedules/`).
- `pnpm test:db` runs the Core's files first, then each Module folder. The filter matches the path,
  so `pnpm test:db schedules/` runs one Module and `pnpm test:db uni_day` one file.
- `supabase/tests/helpers.sql` is loaded before every file, Core or Module.
- `pnpm test:db` loads `.env.test.local` from the checkout root and falls back to the main
  checkout's `.env.test.local` in a linked git worktree.

## Integration tests

- `pnpm test:int` runs `**/*.int.test.ts` sequentially against the local Supabase stack
  (`fileParallelism: false` in `vitest.config.mts`) and falls back to the main checkout's
  `.env.test.local` automatically in linked git worktrees.
- For single-ticket work and intermediate merges, run scoped tests for the touched area
  (`pnpm test:int modules/<id>/`, `pnpm test:int lib/<file>.int.test.ts`, plus `pnpm test:db <id>/`
  when SQL changes) rather than the full 40+-file suite. Run `pnpm db:reset` only when migrations
  or `supabase/seed.sql` changed (or before `pnpm test:db` if a prior `test:int` run dirtied shared
  tables such as `audit_log`), and reserve full `pnpm test:int` for the final pre-review / post-fix
  verification.

## Reads and invalidation

- Every read is dynamic: it goes through the request's Supabase client (`getSupabase()` in
  `lib/auth.ts`), bound to the signed-in User's cookies, so RLS scopes it. Nothing is cached across
  requests: no `"use cache"`, `cacheTag` or `unstable_cache` (`cacheComponents` stays on in
  `next.config.ts`).
- A Server Action that changes data calls `refresh()` so the page it ran from re-renders. When the
  change shows on other pages too, it also calls `revalidatePath("/[lang]/(<group>)/…", "page")` for
  each, whoever owns them: Attendance's report actions revalidate its roll-call and `/me/attendance`
  pages and the Core's `/students/[id]`; the Core's inbox actions revalidate `/me/inbox`.
- No `"use cache"`, by decision: a cached read cannot use the User's cookies, so it would have to
  read through the service-role client and bypass RLS. That changes the security model for a small
  saving. The `<id>:<thing>` cache tags ADR 0004 planned were never used; don't add them.

## Messages

- One `locales/<locale>/messages.json` per locale (the typed keys, fallback merge and
  `pnpm i18n:check` work on that one file).
- Each new Module gets one top-level namespace named after its id (`"attendance": { … }`).
- Schedules' existing keys (`board`, `students`, `myWeek`, …) stay where they are.

## Manifest and registry

- `modules/<id>/manifest.ts` is client-safe: id, name message key, icon, the URL prefixes the
  Module owns and its guide sections per shell (`ModuleManifest` in `lib/module-manifest.ts`).
  Icons are elements of components defined in a `"use client"` file (Schedules:
  `modules/schedules/icons.tsx`), so the manifest passes from the shell layout to the client guide.
  Define each icon there as a small component wrapping the lucide one; don't re-export it
  (`export { X } from "lucide-react"`). In dev, a client reference to a re-export can resolve to
  undefined in a tab left open across a server restart, and React fails with "Element type is
  invalid".
  A Module with no sections for a shell gets no guide row in that shell.
  A Student account's drawer is one flat list (ADR 0012): Home, every Module's student sections in
  Module order (a section's `drawerOrder` can move it, as My attendance goes after Duties), Inbox,
  then the sections a grant adds; it never names a Module.
- The fixed sidebar (ADR 0016) shows each Module as an area labelled after its main page, never the
  Module's name: the manifest's `areaLabel` (default: its first section's label). The area is a
  small heading with every section listed under it as a page, its main page (the first section)
  first; nothing expands or collapses, so every page is always one click away. In the rail an area
  is its icon, linking to its main page, with its pages in a flyout. At the bottom of the sidebar
  the account menu is a full-width row with the bell beside it, together on one card
  (`useNavSlotLayout()` is `row` for the account menu there, `icon` everywhere else). A section marked `nested` (the Uni plan,
  a tab inside My week) is a page of another section, not an area of its own in a Student account's
  sidebar, and shows as a tab beside its parent's page on every screen size.
- `shellNav` (`lib/module-manifest.ts`) returns the whole Navigation and nothing else: `navigation`
  (the sidebar tree and its bottom items), `tabBar` (the phone's five fixed tabs, which the Core
  fixes by area: staff get Home, the Schedules, Attendance and Roster areas; a Student account
  gets Home, My week, My duties, My attendance, so a Module's section there is a tab only if it
  is one of those pages) and `areaTabs` (a Student account's My week, which holds its `nested`
  Uni plan; staff have none: their pages without a tab are reached through summary cards). A tab is dotted when its
  area has a non-zero guide count, Home when anything is unread.
- **Reaching a page without a tab (ADR 0016).** A page of a Module's area that has no tab is linked
  from the pages that do, through **summary cards** (`components/summary-card.tsx`: `SummaryCard`, and
  `SummaryRows`/`SummaryRow` for a list of links): a Server Component of the Module that owns the page,
  rendered below (or above) the host page's content in its own `Suspense`, loading its own data, with
  its copy in messages and an arrow link to the page. The Core's own pages do the same for Core
  pages (the Students page shows Groups and Clubs). A Module never puts a card on a Core page.
- **Page actions (ADR 0016).** What a page offers on a phone is registered, not drawn: a client
  component calls `usePageAction({ key, label, icon, order, href | run })` from
  `components/page-actions.tsx` (`null` registers nothing, for an action that exists only in some
  state; `run` may close over fresh state). From a Server Component use `<PageActions actions={[...]} />`
  with links. The lowest `order` is the main action, nearest the + button; at most a handful, each named as a verb. Give the page's own
  button `max-md:hidden` (a `DialogButton` does it itself with its `pageAction` prop, and opens
  already with `defaultOpen`, for a page reached through a link like `/exceptions?add=1`). Filters go
  in `<PageFilters label order>` (in place from `md` up; behind a "Filter" action in a dialog on a
  phone, with `phone` for a different phone-only picker). The Core renders the floating button; Home's
  Module parts register their own actions, as the Core's page registers its own (search), from a
  part of their own that renders nothing (an action must not depend on another part's data).
- Add the Module to `modules/registry.ts`, in display order: its manifest plus a `ModuleEntry`
  from its entry (optionally `attention`: items waiting on staff, each with a translated label, a
  count and the page that handles it, which the Core shows both on staff Home's needs-attention
  row and as count badges on the Module's navigation pages (keyed by href), reading them once per
  request and dropping zero counts and a Module that fails; and `settingsSection`: a Server Component that is the whole of the Module's category of
  Administration, `/administration/<id>`, listed in Administration's sub-navigation in Module order).
  For the Roster's pages (ADR 0011) an entry may also offer `groupPanel` and `studentPanel`:
  Server Components showing what the Module knows about one Group or Club, or one Student, on
  that one's page, each under a loading boundary and failure notice the page supplies;
  `studentBadges`: for a set of Students, a few short badges each, shown next to the name on the
  Students list; and `groupSummaries`: for a set of Groups or Clubs, short summary parts each,
  shown after Core's member count on the Groups and Clubs list cards. A Module without one simply
  offers none.
  For staff Home (ADR 0016) an entry may offer `staffHomeParts`, each defined with `staffHomePart`
  (`lib/staff-home.ts`): an id, an `order` across Modules (10 needs attention, 20 pinned
  Announcements, then the Modules': 30 board now, 40 attendance, 50 Duties), a `load` that reads the
  part's data or null to show nothing, and a Server Component that renders it, usually inside
  `components/summary-card.tsx`. Staff Home is one column; the page gives each part its own
  loading boundary and failure notice. Parts are named for what they show, never for the Module.
  The Core's own parts (`components/needs-attention-part.tsx`, and the staff variant in
  `components/pinned-announcements-part.tsx`) join them in `staffHomeParts` in the registry. There
  are no Module tiles and no `shortcut` section flag any more.
  For a Student account's Home (ADR 0012) an entry may offer `studentHomeParts`, each defined with
  `studentHomePart` (`lib/student-home.ts`): an id, a column (`main` or `side`), an order within
  it across Modules (main: 10 open Roll calls, 20 pinned Announcements, 30 today, 40 tomorrow;
  side: 10 Duties, 20 My attendance), a `load` that reads the part's data or null to show
  nothing, and a Server Component that renders it. The Home page gives each part its own loading
  boundary and failure notice; `studentHome(ctx)` in the registry reads all parts' data in page
  order, which `modules/student-home.int.test.ts` tests without a DOM. Parts are named for what
  they show, never for the Module. The Core's own part (pinned Announcements,
  `components/pinned-announcements-part.tsx`) joins them in the registry the same way.
  Only the registry may import a Module's entry or manifest from outside the Modules; lint enforces
  it and finds the Modules from the `modules/*/` folders, so a new Module needs no lint change.
- A Module's Settings section (a category of Administration) and its Server Actions live in the Module (Schedules:
  `modules/schedules/settings/`). Each action checks the role itself (`requireAdmin()`), since
  the page showing the form is no guarantee of who calls the action. A section is built from
  `components/settings-layout.tsx` (groups, one setting or entry per row) and
  `components/settings-editor.tsx` (rows read-only until an admin presses Edit, one inline
  Cancel / Save editor open per page, rarer actions inside it); staff get the same rows without
  Edit or Add.
- Every table the Module audits belongs to it in History: its entry's `history` describer
  (`HistoryDescriber` in `lib/history.ts`; Schedules: `modules/schedules/history.ts`) lists them
  under its kinds, or as `unlisted`, and says how their entries read: its `fields` (label and
  how a value reads, after the Core's own), its summary line, and a `names` hook that loads the
  names its entries mention (Schedules: Locations). An optional `actionLabel` hook names an
  entry's action badge when a plain added / changed / removed doesn't say what happened
  (Schedules: an Archived plan's archived / activated / renamed); returning null keeps the
  default. The Core's History knows none of a Module's fields. The Module filter on History then
  offers the Module.
  `modules/history.int.test.ts` fails for an audited table nobody claims.
- Notifications: a Module declares its kinds in its manifest (`notifications`), binds one sender
  to that manifest in its own Notifications module (`createNotificationSender` in
  `lib/notification-sender.ts`; Schedules: `modules/schedules/notifications.ts`), and sends from
  inside its own commands, never from Server Actions. The caller names only the kind, audience,
  params, link and settle key; the module id and push copy come from the manifest, and an
  undeclared kind rejects before any database call. `send` and `settle` are best-effort (a failure
  is logged, never fails the committed write); `schedule` and `cancel` reject on failure.
  `settle(settleKey)` settles this Module's unsettled Notifications matching `settleKey` across all
  recipients without modifying `read_at`. `schedule` requires a settle key, and `cancel(settleKey)`
  matches because `schedule` stores it as the cancel key.

## Search palette

- Staff search is one palette (`components/search-palette.tsx`, mounted by `AppShell` when it gets
  `searchHref`; a Student account's shell has none). It finds active Students, Groups, Clubs and the
  pages of the Navigation, grouped by kind (`searchAll` in `lib/search.ts`, best match first).
- The Students, Groups and Clubs are not part of the shell's render: the palette fetches them
  from `GET /api/search-index` (staff only, `lib/search-index-server.ts`, never cached) the first
  time it opens, or when a pointer or focus reaches a search trigger, and keeps them for the life
  of the shell. Opening it again refetches only when they are stale (`searchIndexStale`: a minute
  old, or the server rendered the shell since); pages are found meanwhile.
- Pages are not listed by hand: `searchEntries` in `components/app-shell.tsx` derives them from the
  fixed Navigation (areas, their pages, Administration) the shell already filtered for this User,
  plus Settings and Administration's categories, labelled with their translated labels. A new Module page
  is searchable by being a manifest section; a page the User can't open never reaches the Navigation.
- Open it from anywhere under the shell with `useSearchPalette().open()` or the
  `<SearchPaletteButton />` (renders nothing without search); ⌘K/Ctrl+K and the sidebar's search row
  open it too. The palette's text is the shell's `useShellSearch()` query, so the Live board still
  filters by it live.
