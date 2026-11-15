# unitakip

Live board for a boarding school: shows teachers where every student *should* be right now, based on
each student's weekly plan, one-off entries and the internal activity groups. Domain terms and rules:
[docs/CONTEXT.md](docs/CONTEXT.md).

Stack: Next.js 16 (App Router, Cache Components) · Supabase (Postgres, Auth, RLS) · Tailwind 4 · pnpm.

## Setup

1. `cp .env.example .env.local` and fill in the Supabase URL and publishable key.
2. Apply the database migrations to the linked project:
   ```bash
   pnpm dlx supabase db push --remote
   ```
3. (Dev only) load sample data: `pnpm dlx supabase db query --remote -f supabase/seed.sql`
4. Create a staff account in the Supabase dashboard (Authentication → Users → Add user), then make
   the first admin in the SQL editor:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```
   Disable public sign-ups in the dashboard; staff accounts are created by admins.
5. `pnpm dev` and open http://localhost:3000.

After changing the schema, regenerate the types:

```bash
pnpm dlx supabase gen types typescript --remote > lib/database.types.ts
```

## Layout

| Path | Purpose |
|---|---|
| `supabase/migrations/` | Schema, RLS policies and the `board_at()` resolution function |
| `app/(app)/page.tsx` | Live board (grouped by location, time slider, auto-refresh) |
| `app/(app)/students`, `groups`, `locations`, `settings` | Editing screens |
| `lib/auth.ts` | `requireStaff()` / `requireAdmin()`, called by every page and Server Action |
| `lib/time.ts` | Facility time-zone helpers |
