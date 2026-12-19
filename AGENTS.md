## General

Use conventional commits when committing.

## Coding standards

See `CODING_STANDARDS.md` for review standards (testing, DAL reuse, SQL privileges).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## UI: ui-sdk

Every control is a ui-sdk part, imported through the wrappers in `components/ui/`. Before any UI work, read `docs/ui-sdk.md` and follow the `ui-sdk` skill.

## Package manager: always use pnpm

This project uses **pnpm** exclusively (see `pnpm-lock.yaml`). Never use `npm`, `yarn`, or `bun`, and never create `package-lock.json`, `yarn.lock`, or `bun.lockb`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`Zharvis/unitakip3`), managed via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Pull requests

Write every PR's title and body with the `pr` skill (`.agents/skills/pr/SKILL.md`), whenever you open a PR.

### Merging and deploying

A merge to `main` deploys to production, migrations included. Before merging, or approving a deploy, read `docs/agents/deploy.md`.

### Triage labels

See `docs/agents/triage-labels.md`.

### Domain & module docs

- Domain glossary and rules: `docs/CONTEXT.md`; a Module's detailed rules: `docs/modules/<id>.md`
- Core/Module conventions (routes, migrations, SQL tests, reads and invalidation, messages, Notifications): `docs/module-conventions.md`
- Writing or changing messages (Turkish voice, the one word per concept): `docs/copy.md`
- Architecture decisions: `docs/adr/`
- Workflow for domain docs: `docs/agents/domain.md`
