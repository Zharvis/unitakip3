# unitakip

Live board for a boarding school: shows teachers where every student *should* be right now, based on
each student's uni plan, one-off entries and the internal activity groups. Domain terms and rules:
[docs/CONTEXT.md](docs/CONTEXT.md).

Stack: Next.js 16 (App Router, Cache Components) · Supabase (Postgres, Auth, RLS) · Tailwind 4 · pnpm.

## Setup

1. `cp .env.example .env.local` and fill in the Supabase URL and publishable key.
2. Apply the database migrations to the linked project:
   ```bash
   pnpm dlx supabase db push --remote
   ```
3. (Dev only) load sample data: `pnpm dlx supabase db query --remote -f supabase/seed.sql`
4. Sign in once with Google (you land in the waiting room), then make yourself the first admin in
   the SQL editor:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```
   Sign-up stays open: every new account starts as `pending` and waits until an admin assigns a
   role in the admin console (`/admin`).
5. `pnpm dev` and open http://localhost:3000.

After changing the schema, regenerate the types:

```bash
pnpm dlx supabase gen types typescript --remote > lib/database.types.ts
```

## Tests

`pnpm test` runs the TypeScript tests (`lib/**/*.test.ts`, Vitest). They are pure-logic tests of
modules through their interface, such as `lib/plan-entry.ts`; they need no database.

## Database tests

`pnpm test:db` runs the SQL tests in `supabase/tests/*.test.sql` with `psql` against the hosted
project. Add a name filter to run one file: `pnpm test:db board`. The run stops at the first failed
assertion, prints the file and the assertion name, and exits non-zero.

Each file runs in a single transaction that always rolls back, so tests leave no data behind, also
when an assertion fails. A test that commits or ends the transaction itself fails. Tests never
reset the database. Fixtures (users, Students, groups, plans, settings) are created inside that
transaction. While a test runs, it holds a lock on the `app_settings` row, so a settings change in the
app waits for a second or two.

Setup:

1. Install the PostgreSQL client (`psql`), e.g. `sudo apt install postgresql-client` or
   `brew install libpq`.
2. Create `.env.test.local` (git-ignored by the `.env*` rule) with the connection string of the
   **session pooler** or the direct connection (Supabase dashboard → Connect), user `postgres`:
   ```bash
   TEST_DATABASE_URL=postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```
   `TEST_DATABASE_URL` set in the environment takes precedence over the file.

Writing a test: `supabase/tests/helpers.sql` is loaded first and documents the helpers, all in
`pg_temp`.

- Fixtures: `pg_temp.create_user(role)`, `create_student`, `create_group(name, members)`,
  `create_season`, `create_location`, `add_uni_entry`, `add_group_entry`, `add_exception`,
  `set_settings`, `create_student_account(student)` (a linked Student account), plus `facility_id()` / `uni_id()`. Name an id with `pg_temp.remember('ada', …)`
  and use it as `pg_temp.fx('ada')` (or `pg_temp.fx_ids('ada', 'ben')` for a list), also inside
  query strings.
- Acting as a user: `act_as_anon()`, `act_as_pending()`, `act_as_student_role()` (not linked to a
  Student), `act_as_staff()` and `act_as_admin()` each create a fresh user and return their id.
  `act_as(user_id)` switches to an existing one, `act_as_owner()` goes back to creating fixtures.
- Assertions: `assert(ok, name)`, `assert_eq(actual, expected, name)`,
  `assert_rows(actual_sql, expected_sql, name)` (same rows, any order) and
  `assert_raises(sql, name, sqlstate)`.

The hosted database holds real data, so limit queries to your fixtures.

## Layout

| Path | Purpose |
|---|---|
| `supabase/migrations/` | Schema, RLS policies and the `board_at()` resolution function |
| `supabase/tests/` | SQL tests of the database API (`pnpm test:db`) |
| `app/[lang]/(app)/page.tsx` | Live board (grouped by location, time slider, auto-refresh) |
| `app/[lang]/(app)/students`, `groups`, `locations`, `settings` | Editing screens |
| `app/[lang]/(app)/submissions` | Staff review of pending Uni plan submissions: the diff against the current Uni plan, Confirm / Reject |
| `app/[lang]/my-week` | The Student account app, with its own shell (`layout.tsx`). My week: now / coming up next and the week's blocks, plus a prompt to send a uni plan while the student has none. Uni plan (`uni-plan/`): the student's own read-only record, laid out like the staff student page. "Change my uni plan" (`uni-plan/edit/`) sends a Uni plan submission |
| `lib/auth.ts` | `requireStaff()` / `requireAdmin()` / `requireStudent()`, called by every page and Server Action |
| `lib/time.ts` | Facility time-zone helpers, date/time patterns |
| `locales/` | Languages: one folder per locale (see below) |
| `lib/i18n/` | Translation and formatting runtime |

## Languages

Every folder in `locales/` that contains a `locale.json` is a language. The folder name is the
locale code (BCP 47: `de`, `pt-BR`, …). Nothing in the code lists languages.

```
locales/
  config.json          { "defaultLocale": "en" }
  en/locale.json       name + formats (l10n)
  en/messages.json     UI strings (i18n), the source language: every key lives here first
  tr/…
  en-US/locale.json    regional variant: only formats, messages come from "en"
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
   | `dateFormat` | `"DD.MM.YYYY"` | Display and input: `DD`/`D`, `MM`/`M`, `YYYY` and separators |
   | `datePlaceholder` | `"TT.MM.JJJJ"` | Hint in empty date fields (default: `dateFormat`) |
   | `timeFormat` | `"HH:mm"` | `HH:mm`, `H:mm` (24h) or `hh:mm a`, `h:mm a` (12h) |
   | `timePlaceholder` | `"h:mm AM"` | Hint in empty time fields (default: `timeFormat`) |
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
- `f` formats in the facility time zone and the user's language: `f.date`, `f.time`, `f.dateTime`,
  `f.clock("08:00")`, `f.weekday(1, "short")`, `f.week` (weekday order), `f.compare` (sorting),
  `f.lower` (search), `f.number`.
- Server Actions don't know the locale. They throw `new UserError("errors.someKey")` (from
  `lib/action.ts`), and `<ActionForm>` translates the message on the client.
- Use logical Tailwind classes (`ms-*`, `ps-*`, `start-*`, `text-start`, `border-s`) instead of
  `ml-*`/`left-*` so right-to-left languages lay out correctly.
