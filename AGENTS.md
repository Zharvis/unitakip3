## General

use conventional commits when commiting.

## Testing Rules
- **No mocked Supabase query chains:** Test DB queries and RLS policies against local Supabase (`.int.test.ts`), and keep pure data-transformation logic in standalone functions for unit testing.
- **Consolidate input variations:** Use `test.each` for behavioral variations and single `toEqual` lookup tables for static mappings—never create separate `it()` blocks that hit the same code branch.
- **Check existing suites before adding tests:** Extend existing `describe` blocks and verify that new test inputs trigger a distinct branch in production code.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Package manager: always use pnpm

This project uses **pnpm** exclusively (see `pnpm-lock.yaml`). Never use `npm`, `yarn`, or `bun`, and never create `package-lock.json`, `yarn.lock`, or `bun.lockb`.

- Install dependencies: `pnpm install`
- Add a dependency: `pnpm add <pkg>` (dev: `pnpm add -D <pkg>`)
- Remove a dependency: `pnpm remove <pkg>`
- Run scripts: `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm <script>`
- One-off binaries: `pnpm dlx <pkg>` (instead of `npx`) or `pnpm exec <bin>` for installed binaries

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`Zharvis/unitakip3`), managed via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Pull requests

Write every PR's title and body with the `mattpocock-skills:pr` skill, whenever you open a PR.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: glossary and domain rules in `docs/CONTEXT.md`, ADRs in `docs/adr/`. See `docs/agents/domain.md`.
