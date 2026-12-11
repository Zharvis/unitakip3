# URL-addressable entities expose a 6-character `public_id`, while internal IDs stay sequential `bigint`

Every app table uses a `bigint generated always as identity` primary key (`profiles` excepted, which
mirrors `auth.users`). Sequential integers keep joins, indexes and foreign keys compact, and Supabase
RLS already prevents a Student account from reading another student's data by guessing adjacent IDs.
Even so, putting sequential integers in URLs leaks row counts, creation order and gaps — notably to
**Roll call takers** on `/attendance/[id]` (where a gap reveals a hidden location-scoped Roll call)
and to any future student-facing Module such as Laundry booking.

Each URL-addressable entity (`students`, `groups` covering Groups and Clubs, `roll_calls`,
`uni_plan_submissions`, `duty_plans`, and any future URL-addressable entity) carries an immutable
`public_id` column alongside its `bigint id` primary key: 6 random lowercase Crockford Base32
characters (`0123456789abcdefghjkmnpqrstvwxyz` — 32 characters, ~1.07 billion values, omitting `i`,
`l`, `o` and `u`). Postgres owns generation via a shared `generate_public_id()` function drawing
CSPRNG bytes from `gen_random_uuid()`, a per-table `BEFORE INSERT` trigger with a collision-retry
loop, a `UNIQUE` index, a `CHECK` format constraint and a `BEFORE UPDATE` immutability trigger.

`public_id` is strictly an opaque URL-layer identifier, never displayed as a code in the UI or on
badges. Dynamic route segments, URL query parameters referencing those entities (`?group=`,
`?student=`), and stored `notifications.link` / `scheduled_notifications.link` paths use `public_id`.
Pages resolve `public_id` to the internal `bigint id` on the server; Server Actions, form fields,
database RPCs, `audit_log` snapshots, `notifications.settle_key` and Next.js cache tags keep using
`bigint id`. Internal, child and settings tables (including `roll_call_titles` in `?title=` and
`announcements` in `#announcement-`) do not get a `public_id`.

## Considered options

- **Replace `bigint` primary keys with UUIDs.** Rejected: widens every foreign key and index, makes
  URLs 36 characters long, and requires rewriting the whole schema when only URL-addressable tables
  need opacity.
- **Stateless reversible encoding (Sqids / Hashids) over `bigint id`.** Rejected: deterministic
  encoding can be reversed if the alphabet or mapping leaks, and cannot be queried directly through
  PostgREST without a stored column or wrapper RPC.
- **Enforce a strict client boundary (never send `bigint id` to the browser, including Server Actions
  and RSC props).** Rejected: requires translating IDs across dozens of Server Actions, forms and
  matrix/board RPC payloads for marginal extra protection, since RLS — not ID obscurity — is the
  authorization boundary.
- **4-character IDs.** Rejected: ~1 million combinations collides after a few hundred rows, is
  trivially enumerable, and frequently generates accidental 4-letter words. 6 characters in Crockford
  Base32 gives ~1.07 billion values and drops `u` while keeping URLs short (`/students/k9x2m8`).
- **App-side NanoID generation.** Rejected: `roll_calls`, `uni_plan_submissions` and `duty_plans`
  are inserted inside SQL RPCs, so Postgres must generate `public_id` to cover every insert path
  without an extra JS dependency.

## Consequences

- Route parsing uses strict 6-character lowercase Crockford Base32 matching (`parsePublicId` in
  `lib/action.ts`). Malformed values, uppercase variants and old numeric URLs (`/students/42`)
  return 404 on routes and are ignored on filter query parameters; there is no numeric-to-`public_id`
  redirect shim.
- Adding a new URL-addressable table in a future Module must include the `public_id` column, `CHECK`
  constraint, `UNIQUE` index, and insert/immutability triggers.
- The cutover migration backfills `public_id` on all existing rows in the five tables and rewrites
  matching `notifications.link` and `scheduled_notifications.link` paths so existing inbox links keep
  working.
- Internal `bigint id` values remain visible in DevTools network payloads for Server Actions and
  forms; any future security requirement must still be enforced in RLS and server-side checks.
