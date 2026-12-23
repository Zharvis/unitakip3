#!/usr/bin/env node
// Starts and stops the local Supabase stack, and gives a linked git worktree one of its own
// (scripts/worktree-stack.mjs says why and where it is kept).
//
// Usage:
//   pnpm db:start             main checkout: `supabase start`, with any flags given.
//                             Linked worktree: starts its own stack again.
//   pnpm db:stop              main checkout: `supabase stop`, with any flags given.
//                             Linked worktree: stops its own stack; the data is kept.
//   pnpm db:worktree          linked worktree: creates its stack (migrations and seed applied) and
//                             writes its .env.test.local. Run again, it starts the stack if needed
//                             and applies new migrations. Also deletes the stacks of deleted worktrees.
//   pnpm db:worktree --remove deletes the worktree's stack, with its data
//   pnpm db:worktree --prune  deletes the stacks of deleted worktrees (from any checkout)

import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { formatTestEnv, parseSupabaseStatus, writeEnvFile } from "./dev-setup.mjs";
import { isEnvFileOf } from "./test-env.mjs";
import {
  claimStack,
  databaseDrift,
  databaseFiles,
  dbPort,
  forgetStack,
  linkedWorktree,
  localSupabase,
  orphanedStacks,
  ownStack,
  recordApplied,
  requireStack,
  runSupabase,
  stackDir,
  SUPABASE,
} from "./worktree-stack.mjs";

const root = path.resolve(import.meta.dirname, "..");
const envFile = path.join(root, ".env.test.local");
// What CI leaves out too (.github/workflows/ci.yml).
const EXCLUDED = "studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgres-meta";

/** Ends the script with a message. @param {string} message @param {number} [code] @returns {never} */
function fail(message, code = 1) {
  console.error(message);
  process.exit(code);
}

/** Names of the project's containers or volumes, running or not. */
function dockerNames(/** @type {string} */ projectId) {
  const filter = ["--filter", `label=com.supabase.cli.project=${projectId}`];
  return [
    ["ps", "--all", ...filter, "--format", "{{.Names}}"],
    ["volume", "ls", ...filter, "--format", "{{.Name}}"],
  ].flatMap((args) => {
    const result = spawnSync("docker", args, { encoding: "utf8" });
    if (result.status !== 0) throw new Error(`Docker isn't available or running.\n${result.stderr ?? ""}`.trim());
    return result.stdout.split("\n").filter(Boolean);
  });
}

const isPortFree = (/** @type {number} */ port) =>
  new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });

/** Deletes a stack's containers and volumes. Only called with a stack from our own records. */
function deleteContainers(/** @type {string} */ commonDir, /** @type {import("./worktree-stack.mjs").Stack} */ stack) {
  if (dockerNames(stack.projectId).length === 0) return;
  const args = ["stop", "--no-backup", "--project-id", stack.projectId];
  const result = runSupabase(root, stackDir(commonDir, stack), args);
  const left = dockerNames(stack.projectId);
  if (result.status !== 0 || left.length > 0) {
    throw new Error(`Deleting ${stack.projectId} failed. Left: ${left.join(", ") || "nothing"}.\n${result.stderr}`);
  }
}

function deleteStack(/** @type {string} */ commonDir, /** @type {import("./worktree-stack.mjs").Stack} */ stack) {
  deleteContainers(commonDir, stack);
  forgetStack(commonDir, stack);
  console.log(`Deleted the stack ${stack.projectId} (${stack.worktree}).`);
}

/** Starts the worktree's stack, brings its database up to date and writes .env.test.local. */
function startOwnStack() {
  const own = requireStack(root);
  if (!own) throw new Error("Not a linked git worktree.");
  const supabase = localSupabase(root);
  const current = databaseFiles(root);

  // Nothing recorded: a first start, or one that failed halfway. The CLI fills only a new database,
  // so a half-filled one has to go.
  if (!own.stack.applied) deleteContainers(own.commonDir, own.stack);

  // Its output lists the keys and an unused Studio; ours follows.
  const started = supabase(["start", "--exclude", EXCLUDED], { stdio: ["ignore", "ignore", "inherit"] });
  if (started.status !== 0) fail(`Starting ${own.stack.projectId} failed.`);

  const status = parseSupabaseStatus(supabase(["status", "-o", "json"]).stdout);
  if (Number(new URL(status.dbUrl).port) !== dbPort(own.stack)) fail(`Unexpected database for ${own.stack.projectId}: ${status.dbUrl}`);
  writeEnvFile(envFile, formatTestEnv(status), { force: true });

  if (own.stack.applied) {
    const { pending, stale } = databaseDrift(own.stack.applied, current);
    if (stale.length > 0) {
      fail(`The stack runs, but these files changed since its database was built:\n${stale.map((f) => `  supabase/${f}`).join("\n")}\nRebuild it with: pnpm db:reset`);
    }
    if (pending.length > 0 && supabase(["migration", "up", "--include-all"], { stdio: "inherit" }).status !== 0) {
      fail("Applying the new migrations failed. Fix them, then run: pnpm db:reset");
    }
  }
  recordApplied(root, current);

  console.log(`This worktree's stack ${own.stack.projectId} is up: API ${status.apiUrl}, database ${status.dbUrl}`);
  console.log("pnpm test:db, test:int, test:e2e, db:reset and db:types use it (.env.test.local).");
  console.log("Delete it when you're done: pnpm db:worktree --remove");
}

/** Deletes the stacks whose worktree is gone. @returns {boolean} whether all of them could be deleted */
function prune(/** @type {string} */ commonDir) {
  let ok = true;
  for (const stack of orphanedStacks(commonDir)) {
    try {
      deleteStack(commonDir, stack);
    } catch (error) {
      ok = false;
      console.error(error instanceof Error ? error.message : error);
    }
  }
  return ok;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const worktree = linkedWorktree(root);

  if (command === "start" || command === "stop") {
    if (!worktree) {
      const result = spawnSync("pnpm", ["dlx", SUPABASE, command, ...args], { cwd: root, stdio: "inherit" });
      process.exit(result.status ?? 1);
    }
    requireStack(root);
    // `stop --all` and `stop --project-id` reach other stacks.
    if (args.length > 0) fail(`Refusing ${args.join(" ")}: in a git worktree, pnpm db:${command} takes no arguments.`, 2);
    if (command === "start") return startOwnStack();
    process.exit(localSupabase(root)(["stop"], { stdio: "inherit" }).status ?? 1);
  }

  if (command !== "worktree" || args.length > 1 || (args.length === 1 && !["--remove", "--prune"].includes(args[0]))) {
    fail("Usage: pnpm db:worktree [--remove | --prune]", 2);
  }
  if (args[0] === "--prune") {
    const commonDir = worktree?.commonDir ?? path.join(root, ".git");
    if (orphanedStacks(commonDir).length === 0) console.log("No stacks of deleted worktrees.");
    process.exit(prune(commonDir) ? 0 : 1);
  }
  if (!worktree) {
    fail("This is the main checkout: its stack is the one in supabase/config.toml (pnpm dev:setup, pnpm db:start). Run pnpm db:worktree in a linked git worktree.", 2);
  }
  const stack = ownStack(worktree);
  if (args[0] === "--remove") {
    if (!stack) return console.log("This worktree has no stack.");
    const ours = isEnvFileOf(stack, envFile);
    deleteStack(worktree.commonDir, stack);
    if (ours) rmSync(envFile);
    return;
  }

  prune(worktree.commonDir);
  if (!stack) {
    const claimed = await claimStack(root, worktree, async (projectId, ports) => {
      if (dockerNames(projectId).length > 0) return false;
      return (await Promise.all(ports.map(isPortFree))).every(Boolean);
    });
    console.log(`Creating the stack ${claimed.projectId} for this worktree...`);
  }
  startOwnStack();
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
