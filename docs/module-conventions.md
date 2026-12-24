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
- Settings (`/settings`, every User's own page) is the one page shared by every shell: it lives in
  `app/[lang]/(settings)/`, whose layout picks the viewer's shell. Its sections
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
- Guest pages (ADR 0021) sit under `app/[lang]/(guest)/`, the Guest shell, all under `/guest`: each
  Module that supports Guests has its pages at `/guest/<module>`, in its own group
  (`(guest)/(<id>)/guest/<id>`), and lists that prefix in its manifest. There is no Guest Home, and
  `/guest` itself is no page: a Guest lands on the first page of their first Module, in registry
  order (`landingPath`).
- Roll call pages (`/attendance`, `/attendance/new`, `/attendance/<id>`) have one URL in the staff and Student shells
  (ADR 0008) but are served from each shell's own group, so moving to them never remounts the shell:
  staff get `(staff)/(attendance)/attendance`, everyone else the Roll call taker's copies in
  `(student)/(attendance)/me/attendance/roll-calls`, which re-export the staff pages. The proxy picks
  the copy from the User's role (`lib/roll-call-paths.ts`, `utils/supabase/middleware.ts`); that only
  picks a shell, the pages still check access. `useAppPath()` reports a copy at its public URL.
- Not found and failed pages stay in the viewer's shell: each shell's group ((staff), (student),
  (guest), (settings)) has a `not-found.tsx` and an `error.tsx` (`components/not-found-page.tsx`,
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
  A Module's Guest pages and the Server Actions they call use `requireGuestModule("<id>")`;
  `requireGuest()` (a Guest with any Module) is for the Guest shell and its Core pages.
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
  helpers and authorship triggers (`set_authorship`). Everything stays in the `public` schema.
- Duties' plan commands bypass the Duty plan guards through the transaction-local
  `duties.privileged_op` flag (`'publish'` for the plan commands, `'retire'` for retiring); the
  flag names the guard bypass, not only the publish command.
- `public.students` uses column-level `SELECT` grants (`20261118000000_student_accounts.sql`,
  excluding `notes`); any new column on `students` read by signed-in users must explicitly run
  `grant select (<col>) on public.students to authenticated;`.
- `public.profiles` uses column-level `UPDATE` grants (`20270322000000_core_guest_module_access.sql`,
  excluding `full_name`); any new column on `profiles` that clients update must explicitly run
  `grant update (<col>) on public.profiles to authenticated;`.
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
  so `pnpm test:db schedules/` runs one Module and `pnpm test:db uni_day` one file. It stops at the
  first failing file; `pnpm test:db --keep-going` runs them all and lists the failures.
- A function clients can execute is declared, with who may use it, in the catalogue: the Core's in
  `supabase/tests/client_functions.sql` (its header says how), a Module's in
  `supabase/tests/<id>/client_functions.sql`. Any other function revokes execute from `authenticated`.
- Tests run against the seeded database (`supabase/seed.sql`; CI loads it too), which has two
  Facilities: owner-level reads scope to `pg_temp.default_facility_id()`.
- `supabase/tests/helpers.sql` is loaded before every file, Core or Module.
- `pnpm test:db` loads `.env.test.local` from the checkout root. A linked git worktree needs its own
  stack: `pnpm db:worktree`.

## Integration tests

- `pnpm test:int` runs `**/*.int.test.ts` against the local Supabase stack; in a linked git worktree,
  against its own (`pnpm db:worktree`). Files run side by side, each in its own Facility, so a
  service-role write must stay inside it (`fx.ownFacilityId()`). A file that touches what all
  Facilities share goes in `serialFiles` (`vitest.config.mts`).
- For single-ticket work and intermediate merges, run scoped tests for the touched area
  (`pnpm test:int modules/<id>/`, `pnpm test:int lib/<file>.int.test.ts`, plus `pnpm test:db <id>/`
  when SQL changes) rather than the full 40+-file suite. Run `pnpm db:reset` only when migrations
  or `supabase/seed.sql` changed (or before `pnpm test:db` if a prior `test:int` run dirtied shared
  tables), and reserve full `pnpm test:int` for the final pre-review / post-fix verification.

## Reads and invalidation

- Every read is dynamic: it goes through the request's Supabase client (`getSupabase()` in
  `lib/auth.ts`), bound to the signed-in User's cookies, so RLS scopes it. Nothing is cached across
  requests: no `"use cache"`, `cacheTag` or `unstable_cache` (`cacheComponents` stays on in
  `next.config.ts`).
- A Server Action that changes data calls `refresh()` so the page it ran from re-renders. When the
  change shows on other pages too, it also calls `revalidatePath("/[lang]/(<group>)/…", "page")` for
  each, whoever owns them: Attendance's report actions revalidate its roll-call and `/me/attendance`
  pages and the Core's `/students/[id]`; the Core's inbox actions revalidate `/me/inbox`.
- Client code calls a Server Action through `callAction` (`lib/call-action.ts`), or hands it to an
  `ActionForm` (or a form built on one) as its `action`: a call that gets no answer (offline) then
  shows `errors.unsaved` where the component shows its errors, instead of replacing the page.
  `lib/call-action.guard.test.ts` fails on client code (a "use client" file, or a hook without the
  directive that imports a client-only React hook) that imports an action and calls it any other
  way. It can't follow an action a Server Component hands to a client component as a prop: there
  the component receiving it must call it through `callAction`, which review checks.
- No `"use cache"`, by decision: a cached read cannot use the User's cookies, so it would have to
  read through the service-role client and bypass RLS. That changes the security model for a small
  saving. The `<id>:<thing>` cache tags ADR 0004 planned were never used; don't add them.

## Messages

- One `locales/<locale>/messages.json` per locale (the typed keys, fallback merge and
  `pnpm i18n:check` work on that one file).
- Each new Module gets one top-level namespace named after its id (`"attendance": { … }`).
- Schedules' existing keys (`board`, `students`, `myWeek`, …) stay where they are.

## Supporting Guests

A Module supports Guests (ADR 0021) exactly when its manifest declares sections for the Guest shell
(`sections.guest`); there is no separate flag. Leave `guest` out and nothing changes for the Module.
To open one to Guests:

1. Declare `sections.guest` in the manifest and add `/guest/<id>` to its `prefixes`. That puts it in
   `guestModules` (`modules/registry.ts`), the Modules a Facility admin can give access to.
2. Add its id to the `module_access_supports_guests` check on `module_access`, in a migration.
   `modules/registry.int.test.ts` fails while the two lists differ (`laundry` is allowed there ahead
   of its Module).
3. Check `requireGuestModule("<id>")` in every Guest page and Server Action, and
   `has_module_access('<id>')` in the Module's policies and commands. `current_facility_id()` alone
   is never enough: a Guest has one too.
4. Never show a Guest another person's name or other personal data, enforced in the database.
5. Send them Notifications as below, if the Module has any for them.

**Notifications to Guests.** They go through the Module's sender like any other (see "Notifications"
under "Manifest and registry"), with three things to get right:

- Declare the kind with `shell: "guest"`, or a list including it. That lists it in the Settings of
  Guests with access to the Module, where they turn its push on or off.
- Address one Guest: `audience: { type: "user", userId }`. The shared audiences (`everyone`,
  `all_staff`, `all_students`, a Group or Club) never include Guests; to reach several, send one each.
- Link to a Guest page (`/guest/<id>/...`). To one User who may be Staff, a Student account or a
  Guest, pick the link by their role.

The database does the rest (`guest_reads_notification()` and the policies on `notifications`): a Guest
gets a Notification only while they have access to the Module that sent it, asked again when a
scheduled one is due. A Notification to a Guest without access, or whose link isn't a Guest page,
reaches nobody and raises no error: `send` returns `[]`. When access ends, the Module's Notifications
leave the Guest's inbox and unread count at once, and giving it back shows them again, so a Module
has nothing to clean up. Losing their last Module also ends push on all of a Guest's devices, as for
anyone who loses access; giving a Module back, by Undo too, doesn't turn it on again: the Guest does
that on each device. No text in a Notification to a Guest may name another person.

In the Guest shell a Module with one section is a plain link; with more it is an area with its pages
under it, named after its first section. On a phone every Module has one tab, to its first section,
so the others are reached through summary cards, as for staff.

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
- Shortcuts on the installed app's icon are the manifests' `installShortcuts` (href, label message
  key, shell), which the web app manifest (`lib/web-manifest.ts`, served by `app/manifest/[lang]`)
  reads through the registry; no Core code names a Module's URL or message. The browser fetches
  the manifest without the session cookie and it is static, so every installer gets the same one:
  only a shortcut whose `shell` is every shell is served. Today no Module declares one, so the
  installed app offers no shortcuts; a staff-only page (the Live board) would put a link a Student
  account can't open on their icon.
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
  is one of those pages; a Guest gets one per Module, then the inbox and the account menu) and `areaTabs` (a Student account's My week, which holds its `nested`
  Uni plan; staff and Guests have none: their pages without a tab are reached through summary cards). A tab is dotted when its
  area has a non-zero guide count, Home (for a Guest, the inbox) when anything is unread.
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
  shown after Core's member count on the Groups and Clubs list cards; `groupNextSessions`: for a
  set of Groups or Clubs, the next session of each, on a line of its own on those cards (the first
  Module's that has one). A Module without one simply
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
  `modules/schedules/settings/`). Each action checks the role itself (`requireFacilityAdmin()`), since
  the page showing the form is no guarantee of who calls the action. A section is built from
  `components/settings-layout.tsx` (groups, one setting or entry per row) and
  `components/settings-editor.tsx` (rows read-only until an admin presses Edit, one inline
  Cancel / Save editor open per page, rarer actions inside it); staff get the same rows without
  Edit or Add. The one exception is a single on/off setting whose change needs a warning (Holiday
  mode, `modules/schedules/settings/holiday-mode-switch.tsx`): its row holds a `Switch` that admins
  flip directly, a `ConfirmDialog` says what the change does, and only confirming saves it; a
  failed save puts the switch back and shows the error under it. Staff see the value read-only.
- Notifications: a Module declares its kinds in its manifest (`notifications`), binds one sender
  to that manifest in its own Notifications module (`createNotificationSender` in
  `lib/notification-sender.ts`; Schedules: `modules/schedules/notifications.ts`; the Core's own is
  `coreSender` there), and sends from inside its own commands, never from Server Actions. A kind
  sent only to Facility admins is marked `adminOnly`, so other staff don't see its push toggle in
  Settings. The caller names only the kind, audience,
  params, link and settle key; the module id and push copy come from the manifest, and an
  undeclared kind rejects before any database call. `send` and `settle` are best-effort (a failure
  is logged, never fails the committed write); `schedule` and `cancel` reject on failure.
  `settle(settleKey)` settles this Module's unsettled Notifications matching `settleKey` across all
  recipients without modifying `read_at`. `schedule` requires a settle key, and `cancel(settleKey)`
  matches because `schedule` stores it as the cancel key.

## Search palette

- Staff search is one palette (`components/search-palette.tsx`, mounted by `AppShell` when it gets
  `searchHref`; the Student and Guest shells have none). It finds active Students, Groups, Clubs and the
  pages of the Navigation, grouped by kind (`searchAll` in `lib/search.ts`, best match first).
  What was typed is completed (the faint hint, Tab filling it in) only into a Student's, Group's
  or Club's name, never a page title (`completesInto`): a typed "Can" is a name, not "Canlı pano".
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
