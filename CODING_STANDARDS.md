# Coding Standards

Review standards for judgement calls not already enforced by ESLint, TypeScript, i18n, or SQL boundary tests.

## Testing

- Test database queries and RLS policies against local Supabase in `.int.test.ts`; keep pure data-transformation logic in standalone functions for unit tests. Keep mocked Supabase query chains out of unit tests, including legacy fakes such as `fakeTakerClient` in `modules/attendance/roll-calls.test.ts` (avoid extending them).
- Consolidate behavioral input variations with `test.each` and static mappings with a single `toEqual` lookup table rather than separate `it()` blocks exercising the same code branch.
- Extend existing `describe` blocks when adding cases, and verify each new input triggers a distinct branch in production code.

## Data access and types

- Reuse existing DAL lookup helpers (`students.byPublicId`, `groups.detailByPublicId`, etc.) rather than duplicating inline Supabase queries across pages or server helpers.
- Send an id list that grows with the Facility (every Student, every cell of a plan) to a SQL function as an array argument, not through a PostgREST filter such as `.in("id", ids)`: the filter travels in the request URL, which fails past a few hundred ids ("URI too long"). A short list with a fixed bound may stay a filter.
- Use shared typed sentinels (`GENERATED_PUBLIC_ID` in `lib/supabase.ts`) for trigger-populated `Insert` columns rather than inline `undefined as unknown as string` casts.

## Copy and formatting

- Join names and words for a sentence with `f.list` ("Ada, Ben ve Cem"); join codes or other non-words with `", "` ("p, a, e"). Lint covers `Intl.ListFormat` and `Intl.Collator`; a hand-built `.join(", ")` of names is the reviewer's to catch.
- Turkish copy follows `docs/copy.md`: the formal siz in sentences, sentence case, one word per concept. `pnpm i18n:check` catches the replaced terms; the siz forms and capitalisation are the reviewer's.

## Database privileges

- Revoke `EXECUTE` from `public, anon, authenticated` (not only `public, anon`) on internal SQL helper functions that are not called directly as client RPCs or from RLS policies.

## Related references

- Module structure, migrations, SQL tests, reads and invalidation, and Notifications: `docs/module-conventions.md`
- Domain glossary and resolution rules: `docs/CONTEXT.md`
- Architectural decisions: `docs/adr/`
