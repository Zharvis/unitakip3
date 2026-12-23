# Deploying

A merge to `main` is a production release. `.github/workflows/ci.yml` is the source; what it means
for an agent:

- **Merge = release.** Every push to `main` runs the checks, then the `Deploy to production` job:
  `supabase db push` applies the pending migrations to the production database, then
  `scripts/dokploy-deploy.mjs` deploys the app. Pull requests run the checks only; their deploy job
  shows as skipped.
- **The approval gate.** The deploy job waits on the `production` environment until someone approves
  it ("Review deployments" on the run). Approve only when the user asks. The
  dry run that lists the pending migrations in the run's summary is part of this job, so it appears
  only after approval. Before approving, read what changed in `supabase/migrations` since the last
  deployed commit.
- **One deploy at a time.** A deploy waiting for approval (`waiting`) holds the only slot. Newer runs
  queue behind it (`pending`) and can't be approved until it is approved, rejected or cancelled; of
  the queued ones, only the newest is kept. Approving a run releases its commit and everything merged
  before it, so clear an outdated waiting run instead of leaving it. Cancel or reject one only when
  the user asks.
- **Docs-only merges don't deploy.** Changes only to `**.md` or `docs/**` skip the workflow.
- **Migrations are one-way.** A migration that drops, deletes or rewrites production data cannot be
  rolled back by reverting the commit. Before merging a PR that adds one, tell the user which data it
  changes (the PR's Merge Danger section). `workflow_dispatch` redeploys `main` without a new commit.
- **CI tests production's versions.** The test jobs run the Postgres, PostgREST and Auth versions in
  `supabase/production-versions/`. The deploy job warns when production runs others; update those
  files in a PR, so the tests run on the new versions.
