# unitakip

Live board for a boarding school: shows teachers where every student *should* be right now, based on
each student's uni plan, one-off entries and the internal activity groups. Domain terms and rules:
[docs/CONTEXT.md](docs/CONTEXT.md).

Stack: Next.js 16 (App Router, Cache Components) · Supabase (Postgres, Auth, RLS) · Tailwind 4 · pnpm.

## Local development

Production runs on the hosted Supabase project. Development runs against a **local copy** of it: the
Supabase stack in Docker (`supabase start`), with the schema from `supabase/migrations/` and the
sample data in `supabase/seed.sql`. Nothing you do in `pnpm dev` or `pnpm test:db` touches production.

Needs Docker and the PostgreSQL client (`psql`).

1. After `pnpm install`, run the one-shot local setup:
   ```bash
   pnpm dev:setup
   ```
   This verifies Docker is running, starts the local Supabase stack (`pnpm db:start`, first
   run pulls images and loads `supabase/seed.sql`; services the app doesn't use, Studio included, are
   off in `supabase/config.toml`), writes
   `.env.development.local` and `.env.test.local` from `supabase status` (preserving existing files
   unless `--force` is passed), and reports optional tool checks (`psql`, `gh`, remote Supabase link).
2. `pnpm db:reset` rebuilds the local database from the migrations and loads `supabase/seed.sql`:
   12 Students with different uni plans (one without a plan, one paused), a Group and three Clubs
   with active weekly plans (Football also has an Archived plan), locations and a few one-off entries placed around the day of the reset. `supabase
   start` loads it too on the first run. It only ever resets the local database: it refuses
   `--remote` and every other flag except `--no-seed` (see `scripts/db-reset.mjs`).
3. `pnpm dev` and open http://localhost:3000. Google sign-in isn't configured locally; use the
   **Dev only** sign-in buttons on `/login`, one per seeded login (shown only when the app talks to
   the local stack). The logins, with their emails, passwords and roles, are listed in
   `lib/dev-auth.ts`.

`pnpm db:stop` stops the stack (data is kept until the next reset).

### Git worktrees

A linked git worktree never uses the main checkout's stack: until it has its own, the `db:*`
commands, `pnpm dev:setup` and the database, integration and e2e tests refuse there.

- `pnpm db:worktree` creates one, with its own ports and the worktree's migrations and seed, and
  writes the worktree's `.env.test.local`. The commands above then use it. Run it again after pulling
  new migrations; an edited one needs `pnpm db:reset`.
- `pnpm db:worktree --remove` deletes it with its data. The stack of a worktree that is already gone is
  deleted by the next `pnpm db:worktree` anywhere, or by `pnpm db:worktree --prune`.

The stacks are kept in `.git/worktree-stacks/`; see `scripts/worktree-stack.mjs`.

### Env files

| File | Used by | Points at |
|---|---|---|
| `.env.development.local` | `pnpm dev` | local stack |
| `.env.production.local` | `pnpm build` / `pnpm start` on your machine | production |
| `.env.test.local` | `pnpm test:db`, `pnpm test:int`, `pnpm test:e2e` | local stack (in a linked worktree, its own) |

The Docker image gets the production values as build secrets (see `Dockerfile`).

### Schema changes

1. Write a migration: `pnpm db:new <id>_<what>`, then edit the new file in
   `supabase/migrations/`. Don't use `supabase migration new`: its real-time timestamp sorts
   before the existing migrations (see "Migrations" in `docs/module-conventions.md`).
2. Apply it locally from scratch and test: `pnpm db:reset`, then `pnpm test:db`. Extend
   `supabase/seed.sql` when the change needs sample data.
3. Regenerate the types from the local database: `pnpm db:types`.
4. When it's ready, apply it to production:
   ```bash
   pnpm dlx supabase db push --remote
   ```
   Check first that production hasn't drifted from the migrations (e.g. edits in the dashboard):
   `pnpm dlx supabase db diff --remote --schema public` should report no changes.

Never edit production's schema in the dashboard: every change goes through a migration.

### Production setup (once)

Apply the migrations with `pnpm dlx supabase db push --remote`, sign in once with your dedicated
platform-operator Google account, then promote it to the first `system_admin` in the dashboard's
SQL editor (clearing `facility_id` as required by `profiles_system_admin_invariants`):

```sql
update public.profiles set role = 'system_admin', facility_id = null where email = 'you@example.com';
```

Once promoted, sign in to `/system` to create Facilities, manage Facility codes, and promote each
Facility's initial `facility_admin` (use a separate Google account if you also operate inside a
Facility, because `system_admin` accounts have no operational Facility access). Never run
`supabase/seed.sql` against production. Sign-up stays open: every new account starts as `pending`
without a Facility, enters a Facility's **Facility code** in `/waiting`, and waits until that
Facility's `facility_admin` assigns a role in the Users console in Administration
(`/administration/users`).

Configure `SUPABASE_SECRET_KEY` (Project Settings -> API -> Secret key) as a server-only runtime
environment variable on the Next.js container — never bake it into Docker image build layers.
The server admin client uses it for sending/settling Notifications and for storing schedule Block
snapshots on Roll calls taken by Roll call takers.

#### Notifications, Web Push, and Scheduled Delivery (once)

1. Generate a VAPID key pair for Web Push:
   ```bash
   pnpm dlx web-push generate-vapid-keys
   ```
2. Generate a random shared secret for the scheduled-notifications cron endpoint:
   ```bash
   openssl rand -hex 32
   ```
3. Configure these additional server-only runtime environment variables on the Next.js container
   (alongside `SUPABASE_SECRET_KEY` above; never bake them into Docker image build layers):
   - `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: from step 1 (`VAPID_PUBLIC_KEY` is passed from
     Server Components to notification settings at runtime).
   - `VAPID_SUBJECT`: contact URI, e.g. `mailto:admin@example.org` or `https://your-domain.example`.
   - `CRON_SECRET`: from step 2.
   If VAPID keys are omitted (for example in local dev or CI), the in-app inbox continues to work
   normally while Web Push stays a no-op and settings report push as unavailable.
4. Store the app's public HTTPS base URL and the same `CRON_SECRET` in Supabase Vault (SQL editor
   in the Supabase dashboard) so the 5-minute `pg_cron` + `pg_net` job can call
   `POST /api/cron/notifications`:
   ```sql
   select vault.create_secret('https://your-domain.example', 'notifications_app_url');
   select vault.create_secret('<CRON_SECRET>', 'notifications_cron_secret');
   ```
   When these Vault secrets are absent (such as local development), the `pg_cron` wrapper cleanly
   does nothing.
5. **Supabase Free-tier note:** Supabase Free projects automatically pause after 7 days of
   inactivity, and `pg_cron` jobs (both the 5-minute scheduled delivery job and the daily 90-day
   retention purge) do not run while a project is paused.

### Security headers

`next.config.ts` sends the headers built in `lib/security-headers.ts` on every route (and drops
`X-Powered-By`): a Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options:
nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` that turns off
camera, microphone, geolocation, payment and similar unused features, and, outside `next dev`,
`Strict-Transport-Security: max-age=15552000` (no `includeSubDomains`, no `preload`). The values are
fixed at build time, so a change needs a new image.

The policy allows only the app's own origin for scripts, styles, fonts, images (plus `data:` and
`blob:`), fetches and form posts, and forbids framing. Scripts and styles also need
`'unsafe-inline'`: Next's inline bootstrap scripts and the theme script can only be allowed
otherwise by a per-request nonce, which would make every page render dynamically. The browser never
talks to Supabase directly; if it ever does (the browser client, realtime), add the Supabase origin
(and its `wss://` form for realtime) to `connect-src` in `lib/security-headers.ts`. A new third-party
script, font, image or iframe likewise needs its origin added to the matching directive; the
browser console names the directive a blocked request violated. If the reverse proxy also sets any
of these headers, keep one source so browsers don't receive conflicting values.

### Finding an error in the log

The container's log (Dokploy: the app's Logs tab, or `docker logs <container>`) is the only error
log. Every unexpected server error is written there as one JSON line (`lib/report-error.ts`):

```json
{"ts":"…","level":"error","msg":"unexpected error","source":"request","digest":"1834644004","method":"GET","path":"/home","routePath":"/[lang]/home","routeType":"render",…,"error":{"name":"Error","message":"…","stack":"…","cause":{…}}}
```

- **A user reports a reference** ("give an admin this reference: 1834644004"): that is the
  `digest`. `docker logs <container> 2>&1 | grep '"digest":"1834644004"'`. Next.js also prints its
  own multi-line `⨯ Error: …` with `digest: '1834644004'` just before it.
- **A form said "Something went wrong"** (a Server Action's errors.generic): there is no reference;
  find the `"source":"action"` line by time. Route Handler (`"routeType":"route"`) and proxy
  (`"source":"proxy"`) errors have no reference either.
- `grep '"msg":"unexpected error"'` lists them all; a Supabase error is under `error.cause` with its
  `code`, `message`, `details` and `hint`.

What it leaves out: headers, cookies, request bodies and form fields, the query string, and who
the user was (match by time). Postgres error `details` can contain row values (a unique violation
names the duplicate key), so treat the log as personal data. Errors that happen only in the
browser are not reported to the server.

## Tests

The TypeScript tests run with Vitest in three projects (see `vitest.config.mts`):

- `pnpm test` runs the unit tests (`lib/**/*.test.ts`, `modules/**/*.test.ts`) and the lint
  boundaries (`eslint.config.test.ts`). They are pure-logic tests of modules through their interface,
  such as `modules/schedules/plan-entry.ts`; they need no database. It also runs the component
  tests (`**/*.test.tsx`, alone with `pnpm test:ui`), which render in jsdom with Testing Library;
  see `docs/ui-sdk.md`.
- `pnpm test:int` runs the integration tests (`**/*.int.test.ts`) against the local stack, see
  "Integration tests" below.

`pnpm test:e2e` runs a few end-to-end tests with Playwright, see "E2E tests" below.

`pnpm typecheck` generates Next's route types (`next typegen`) and runs `tsc --noEmit`.

## CI

`.github/workflows/ci.yml` runs on every pull request and every push to `main`, in three parallel
jobs. Both install with pnpm from the lockfile (`--frozen-lockfile`, store cached).

- **checks**: `pnpm lint`, `pnpm test`, `pnpm i18n:check`, `pnpm typecheck` and `pnpm build`. The
  build gets placeholder values for `NEXT_PUBLIC_SUPABASE_URL` and
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; it never calls Supabase.
- **e2e**: starts the local Supabase stack like **database**, then runs `pnpm test:e2e` on Chromium.
  A failed test's trace is uploaded as the `playwright-report` artifact.
- **database**: two parallel shards, each starting the local Supabase stack with the Supabase CLI
  (migrations and seed applied) and writing `.env.test.local` from `supabase status -o env`. Each
  runs half of the integration test files (`pnpm test:int --shard=<n>/2`); shard 1 also runs
  `pnpm test:db` and checks that `lib/database.types.ts` matches `pnpm db:types`.

On pull requests, **checks** also verifies that added migrations sort after the base's
(`scripts/check-migration-order.mjs`, see "Migrations" in `docs/module-conventions.md`).

**checks**, **database** and **e2e** use no secrets and never link to, push to or read from the hosted
project. Any failing step fails the run.

On a push to `main` (or a manual run of the workflow on `main`, with an optional release note), a
last job, **deploy**, runs after all three pass. It uses the `production` environment, so it waits until
a required reviewer approves it in the run's page. It then pushes the pending Supabase migrations
(listing them in the job summary first) and deploys to Dokploy with `scripts/dokploy-deploy.mjs`,
waiting until the new release is up. One deploy runs at a time; while one waits, a newer commit's
deploy replaces any older one still queued behind it.

## Integration tests

`pnpm test:int` tests TypeScript modules against the local stack (`pnpm db:start`) as real
signed-in users, so RLS is part of what's tested. Two files run at a time, each in a
Facility of its own; the few that touch what all Facilities share (`serialFiles` in
`vitest.config.mts`) run after them, one by one. Before any test runs, the setup checks the
connection details and that the stack answers; when something is missing it stops with a message and
exits non-zero, like `pnpm test:db`. It refuses any host but the local stack.

Setup: `pnpm dev:setup` (in a linked worktree `pnpm db:worktree`) writes the connection details. By
hand, add the local API URL and keys to `.env.test.local`, next to `TEST_DATABASE_URL`
(`pnpm dlx supabase status -o env` prints them as `API_URL`, `PUBLISHABLE_KEY` and `SECRET_KEY`):

```bash
TEST_SUPABASE_URL=http://127.0.0.1:54321
TEST_SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY>
TEST_SUPABASE_SECRET_KEY=<SECRET_KEY>
```

Variables set in the environment take precedence over the file.

Writing a test: name it `*.int.test.ts` and use the helpers in `integration/fixtures.ts`.

- `const fx = setupFixtures()` at the top level of the file. Its helpers seed fixtures with a
  service-role client: `student`, `group(name, members)`, `club(name, members)`, `location`,
  `holidayPeriod`, `uniEntry`, `groupEntry`, `groupPlanArchive`, `exception`, `staff()` and `studentAccount(studentId)` (a
  linked Student account), plus the read-only `systemLocation(role)` and `settings()`. They work in
  the file's own Facility (`ownFacilityId()`) unless given another from `facility()`. Names get a
  random suffix. Everything created is deleted after the file's last test, also when a test fails.
- `await signIn(user)` signs in as a seeded user, with a one-time token instead of a password (Auth
  hashes those slowly), and returns a client that RLS applies to, typed like the app's own.

A file's tests share its Facility, so compare through the fixtures' ids, never through names or row
counts: a read for every Student (such as `board.now(staff, at)`) also returns the other tests'
Students, so assert on your fixtures' entries. The service-role client `fx.db` sees every Facility:
scope its writes to ids you made or to `ownFacilityId()`, or they hit the files running beside yours.
A test that reads or changes something outside any Facility (due Notifications, the System admins, a
table's constraint) goes in a file listed in `serialFiles`; tests never reset the database. Modules
that `import "server-only"` work: the import is stubbed in this project. `modules/schedules/board.int.test.ts`
(the board-read module) is an example.

## E2E tests

`pnpm test:e2e` runs the main user workflows in `e2e/*.spec.ts` in a real browser (Chromium,
desktop): staff taking a Roll call, and a Uni plan submission confirmed by staff. It builds the app,
starts the standalone server on port 3100 against the local stack, and needs the same
`.env.test.local` as the integration tests. A server already on port 3100 is reused (not on CI), so
you can rerun without a new build. A linked worktree uses a port of its own and always builds. Browsers: `pnpm exec playwright install chromium` once.

Keep the suite small: see "E2E tests" in `CODING_STANDARDS.md` for what belongs here. Each test
builds its own Facility with `e2e/fixtures.ts` (`seed.facility()`, `seed.student()`,
`seed.user(role, …)`), signs users in with `signedIn(user)` (a session cookie, no login page), and
finds controls by role, with names from the Turkish messages (`t(key)`). Everything it created is
deleted after the test. `pnpm exec playwright show-trace <trace.zip>` opens a failed test's trace.

## Looking at pages

`pnpm look --as staff /home /students` opens pages as a given kind of User and saves a screenshot of
each at phone and computer width in `.look/` (git-ignored). It prints the files' paths with what went
wrong: console and page errors, failed requests, a page not found, and where a redirect ended. It is
for looking, not a test, and doesn't run in CI. `pnpm look --help` lists the kinds of User and the options.

It creates the Users in the seeded Facility of the checkout's own local stack and deletes them
afterwards, also when interrupted; what a script does to other data stays. It needs what the E2E tests
need: `.env.test.local` and Playwright's Chromium. It uses the checkout's running `pnpm dev`, if that is
on the local stack, or else starts a dev server and stops it again. Run one at a time in a checkout.

For what takes clicks or typing, `--script <file>` runs a short Playwright script on each opened page
before the screenshot:

```js
export default async ({ page, shot, width, kind }) => {
  await page.getByRole("button", { name: "Filtre" }).click();
  await shot("filter"); // one more screenshot, on the way
};
```

## Database tests

`pnpm test:db` runs the SQL tests in `supabase/tests/*.test.sql` (the Core) and
`supabase/tests/<module id>/*.test.sql` (one folder per Module, e.g. `schedules/`) with `psql` against the local
stack (`pnpm db:start`). It refuses any other host unless `TEST_DB_ALLOW_REMOTE=1` is set. Add a path filter to run
one file or one Module: `pnpm test:db board`, `pnpm test:db schedules/`. The run stops at the first failed assertion, prints the file and the assertion name, and exits non-zero; `pnpm test:db --keep-going` runs every file and lists the failed ones at the end.

Each file runs in a single transaction that always rolls back, so tests leave no data behind, also
when an assertion fails. A test that commits or ends the transaction itself fails. Tests never
reset the database. Fixtures (users, Students, groups, plans, settings) are created inside that
transaction. While a test runs, it holds a lock on the `schedules_settings` row, so a settings change in the
app waits for a second or two.

Setup: install the PostgreSQL client (`psql`), e.g. `sudo apt install postgresql-client` or
`brew install libpq`. `pnpm dev:setup` (in a linked worktree `pnpm db:worktree`) writes
`.env.test.local` (git-ignored by the `.env*` rule) with the local database:

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

`TEST_DATABASE_URL` set in the environment takes precedence over the file.

Writing a test: `supabase/tests/helpers.sql` is loaded first and documents the helpers, all in
`pg_temp`.

- Fixtures: `pg_temp.create_user(role)`, `create_student`, `create_group(name, members)`, `create_club(name, members)` (Club plan entries go through `add_group_entry`),
  `create_location`, `add_uni_entry`, `add_group_entry`, `create_group_plan_archive`,
  `add_group_plan_archive_entry`, `add_exception`,
  `set_settings`, `create_student_account(student)` (a linked Student account), plus `facility_id()` / `uni_id()`. Name an id with `pg_temp.remember('ada', …)`
  and use it as `pg_temp.fx('ada')` (or `pg_temp.fx_ids('ada', 'ben')` for a list), also inside
  query strings.
- Acting as a user: `act_as_anon()`, `act_as_pending()`, `act_as_student_role()` (not linked to a
  Student), `act_as_staff()` and `act_as_admin()` each create a fresh user and return their id.
  `act_as(user_id)` switches to an existing one, `act_as_owner()` goes back to creating fixtures.
- Assertions: `assert(ok, name)`, `assert_eq(actual, expected, name)`,
  `assert_rows(actual_sql, expected_sql, name)` (same rows, any order) and
  `assert_raises(sql, name, sqlstate)`.

The local database also holds the seed data, so limit queries to your fixtures.

## Layout

| Path | Purpose |
|---|---|
| `supabase/migrations/` | Schema, RLS policies and the `board_at()` resolution function |
| `supabase/tests/` | SQL tests of the database API (`pnpm test:db`): the Core's at the top, each Module's in its own folder |
| `integration/` | Setup, fixtures and sign-in for the TypeScript integration tests (`pnpm test:int`) |
| `app/[lang]/(staff)/(schedules)/board` | Live board (grouped by location, time slider, auto-refresh, day previews) |
| `modules/schedules/board.ts` | The board-read module: now, coming up next, the week and its day, for one Student or everyone. Every screen reads the board through it |
| `modules/schedules/exceptions.ts` | The Exceptions module: the one place that reads and changes Exceptions (add for one or several Students, edit, remove, a Student's recent ones, everyone's in a period). `modules/schedules/components/exception-form.tsx` is the one form for adding and editing them |
| `app/[lang]/(staff)/(schedules)/exceptions` | Upcoming Exceptions: everyone's running and upcoming Exceptions by day, with a period and a Group filter in the URL (`?days=`, `?group=`). The period and the grouping by day are in `modules/schedules/exception-days.ts` |
| `app/[lang]/(staff)/(core)/students`, `groups`, `clubs` | The Roster (ADR 0011, `lib/roster.ts`): the Students list and the Student, Group and Club pages, Core pages on which Modules show their Panels |
| `app/[lang]/(staff)/(schedules)/students/[id]/plan`, `groups/[id]/plan`, `clubs/[id]/plan`, `locations` | Schedules' editing screens: the plan editors, under the Roster's URLs, and Locations |
| `app/[lang]/(staff)/(core)/home`, `administration` | Core pages: staff Home (parts from the registry, `lib/staff-home.ts`), Administration (General, the Modules' settings, Users and roles) |
| `app/[lang]/(staff)/(schedules)/submissions` | Schedules' Uni plans section: the pending Uni plan submissions, then every active Student's Uni plan status with the schedule flags (`uniPlan.statusAll` in `modules/schedules/uni-plan.ts`), and the detailed review page of one submission. Day-to-day review happens on the Student page's Schedules tab |
| `app/[lang]/(student)` | The Student account app under `/me`, with its own shell (`layout.tsx`). Home (`(core)/me`): one page of the Student account's own data (ADR 0012). My week (`(schedules)/me/week`, the old `/my-week/*` URLs redirect there permanently): now / coming up next and the week's blocks, plus a prompt to send a uni plan while the student has none. Uni plan (`uni-plan/`): the student's own read-only record, laid out like the staff student page. "Change my uni plan" (`uni-plan/edit/`) sends a Uni plan submission |
| `modules/schedules/` | The Schedules Module (ADR 0004): its code, components and unit tests. Code outside it imports only its entry, `modules/schedules/index.ts`; lint holds that and keeps `lib/` and `components/` (the Core) from importing any Module |
| `lib/auth.ts` | `requireStaff()` / `requireFacilityAdmin()` / `requireSystemAdmin()` / `requireStudent()`, called by every page and Server Action |
| `lib/time.ts` | Facility time-zone helpers, date/time patterns |
| `locales/` | Languages: one folder per locale (see below) |
| `lib/i18n/` | Translation and formatting runtime |

## Languages

Every folder in `locales/` that contains a `locale.json` is a language. The folder name is the
locale code (BCP 47: `de`, `pt-BR`, …). Nothing in the code lists languages.

```
locales/
  config.json          { "defaultLocale": "tr" }
  en/locale.json       name + formats (l10n)
  en/messages.json     UI strings (i18n), the source language: every key lives here first
  tr/…                 the default language
  de/…
```

### Adding a language

1. Copy `locales/en` to `locales/<code>` and translate `messages.json`. Keep the keys, the
   `{placeholders}` and the `<tags>`. Messages use [ICU MessageFormat](https://formatjs.github.io/docs/core-concepts/icu-syntax),
   so plurals follow the language's own rules: `{count, plural, one {# student} other {# students}}`.
2. Adjust `locale.json`:

   | Field | Example | Meaning |
   |---|---|---|
   | `name` | `"Deutsch"` | Shown in the language picker (required) |
   | `fallback` | `"de"` | Where missing messages and settings come from (default: `defaultLocale`) |
   | `dir` | `"rtl"` | Text direction |
   | `intlLocale` | `"en-GB"` | The `Intl` locale date and time fields follow (default: the code; not inherited) |
   | `dateFormat` | `"DD.MM.YYYY"` | Display: `DD`/`D`, `MM`/`M`, `YYYY` and separators. Date and time fields follow `intlLocale`'s `Intl` conventions instead |
   | `timeFormat` | `"HH:mm"` | Display: `HH:mm`, `H:mm` (24h) or `hh:mm a`, `h:mm a` (12h) |
   | `dayPeriods` | `["vorm.", "nachm."]` | AM/PM labels (default: from the browser's `Intl` data) |
   | `weekStart` | `7` | First column of the week grids, 1 = Monday … 7 = Sunday |
   | `workdays` | `[7, 1, 2, 3, 4]` | The "Weekdays" shortcut in the plan editor |
   | `weekdayNames` | `{ "short": [...], "long": [...] }` | Override weekday names, Monday first |

   Weekday names, number formats, plural rules and name sorting come from `Intl` for the code.
3. Run `pnpm i18n:check`. It reports unknown keys, broken ICU syntax and placeholders that differ
   from English, and lists missing keys (those fall back).
4. Restart `pnpm dev` (or rebuild). Languages are discovered when Next starts.

A regional variant only needs a `locale.json` with `"fallback"` and the settings that differ, plus
a `messages.json` with just the overridden strings, if any.

### How the locale is chosen

URLs carry no locale. The proxy rewrites `/students` to `/<locale>/students` internally (all
routes live in `app/[lang]`). It takes the locale from the `locale` cookie set by the language
picker, then from `Accept-Language`, then `defaultLocale`. A prefixed link such as `/tr/students`
sets the cookie and redirects to `/students`, so you can share a link in a given language.

### In code

- Server Components: `const { t, f } = await getI18n()` from `@/lib/i18n/server`. Page titles:
  `export const generateMetadata = pageTitle("students.title")`.
- Client Components: `const { t, f } = useI18n()` from `@/lib/i18n/client`.
- `t("key", values)` returns a string. `t.rich("key", { link: (chunks) => <Link…>{chunks}</Link> })`
  renders tags. Keys are type-checked against `locales/en/messages.json`.
- `f` formats in Berlin time (the facility's time) and the user's language: `f.date`, `f.time`, `f.dateTime`,
  `f.clock("08:00")`, `f.weekday(1, "short")`, `f.week` (weekday order), `f.compare` (sorting),
  `f.lower` (search), `f.number`.
- Server Actions don't know the locale. They throw `new UserError("errors.someKey")` (from
  `lib/action.ts`), and `<ActionForm>` translates the message on the client.
- Use logical Tailwind classes (`ms-*`, `ps-*`, `start-*`, `text-start`, `border-s`) instead of
  `ml-*`/`left-*` so right-to-left languages lay out correctly.
