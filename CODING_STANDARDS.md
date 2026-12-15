# Coding Standards

Review standards for judgement calls not already enforced by ESLint, TypeScript, i18n, or SQL boundary tests.

## Testing

- Test database queries and RLS policies against local Supabase in `.int.test.ts`; keep pure data-transformation logic in standalone functions for unit tests. Keep mocked Supabase query chains out of unit tests, including legacy fakes such as `fakeTakerClient` in `modules/attendance/roll-calls.test.ts` (avoid extending them).
- Consolidate behavioral input variations with `test.each` and static mappings with a single `toEqual` lookup table rather than separate `it()` blocks exercising the same code branch.
- Extend existing `describe` blocks when adding cases, and verify each new input triggers a distinct branch in production code.

## Data access and types

- Reuse existing DAL lookup helpers (`students.byPublicId`, `groups.detailByPublicId`, etc.) rather than duplicating inline Supabase queries across pages or server helpers.
- Use shared typed sentinels (`GENERATED_PUBLIC_ID` in `lib/supabase.ts`) for trigger-populated `Insert` columns rather than inline `undefined as unknown as string` casts.

## Database privileges

- Revoke `EXECUTE` from `public, anon, authenticated` (not only `public, anon`) on internal SQL helper functions that are not called directly as client RPCs or from RLS policies.

## Related references

- Module structure, migrations, SQL tests, reads and invalidation, History, and Notifications: `docs/module-conventions.md`
- Domain glossary and resolution rules: `docs/CONTEXT.md`
- Architectural decisions: `docs/adr/`
