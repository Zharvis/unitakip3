// The local Supabase stack a checkout uses (`pnpm db:*`, `pnpm dev:setup`, the tests).
//
// The main checkout, and a CI checkout, use the stack supabase/config.toml describes. A linked git
// worktree never does: every worktree has the same project_id, so its commands would reset and test
// against the main checkout's database. It gets a stack of its own (`pnpm db:worktree`,
// scripts/db-stack.mjs), and until it has one, everything here refuses.
//
// A worktree's stack is a directory in the main checkout's .git, so no tracked file changes and it
// outlives the worktree, which is what lets a stack be deleted after its worktree is gone:
//   .git/worktree-stacks/<project id>/stack.json   the record: ports, worktree, applied migrations
//   .git/worktree-stacks/<project id>/supabase/    the CLI's --workdir: config.toml with the stack's
//                                                  id and ports, links to the worktree's other files
//   .git/worktrees/<name>/supabase-stack           the worktree's claim: the project id. Git deletes
//                                                  it with the worktree, so a later worktree of the
//                                                  same name doesn't inherit the stack.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

/** Pinned: an unpinned `pnpm dlx supabase` picks up whatever was released last. */
export const SUPABASE = "supabase@3.2.0";

/** Below Linux's ephemeral ports (32768 and up), so no outgoing connection can hold one of them. */
const FIRST_PORT = 25000;
const PORTS_PER_STACK = 10;
const MAX_STACKS = 100;

/**
 * `gitDir` is the worktree's own directory in the main checkout's .git (`commonDir`).
 * @typedef {{ gitDir: string; commonDir: string }} LinkedWorktree
 * @typedef {{
 *   projectId: string;
 *   basePort: number;
 *   gitDir: string;
 *   worktree: string;
 *   applied?: Record<string, string>;
 * }} Stack
 */

/**
 * The linked git worktree at `root`, or null for a main checkout and outside git. Reads the .git file
 * instead of asking git, so GIT_DIR (set in hooks) doesn't matter, and a worktree git no longer knows
 * is an error instead of passing for a main checkout.
 * @param {string} root
 * @returns {LinkedWorktree | null}
 */
export function linkedWorktree(root) {
  const dotGit = path.join(root, ".git");
  if (!existsSync(dotGit) || statSync(dotGit).isDirectory()) return null;
  const gitDir = path.resolve(root, readFileSync(dotGit, "utf8").replace(/^gitdir:/, "").trim());
  if (!existsSync(gitDir)) {
    throw new Error(`${dotGit} points at ${gitDir}, which doesn't exist: this worktree was removed from git.`);
  }
  // Only a linked worktree has a commondir file; a submodule's .git is a file too.
  const commonDirFile = path.join(gitDir, "commondir");
  if (!existsSync(commonDirFile)) return null;
  return { gitDir, commonDir: path.resolve(gitDir, readFileSync(commonDirFile, "utf8").trim()) };
}

/** @param {string} commonDir */
const stacksDir = (commonDir) => path.join(commonDir, "worktree-stacks");

/** @param {string} commonDir @param {Stack} stack */
export const stackDir = (commonDir, stack) => path.join(stacksDir(commonDir), stack.projectId);

/** @param {string} gitDir */
const claimFile = (gitDir) => path.join(gitDir, "supabase-stack");

/** @param {string} file */
const readIfExists = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim() : null);

/**
 * Every stack `pnpm db:worktree` made and hasn't deleted.
 * @param {string} commonDir
 * @returns {Stack[]}
 */
export function listStacks(commonDir) {
  if (!existsSync(stacksDir(commonDir))) return [];
  return readdirSync(stacksDir(commonDir)).flatMap((name) => {
    const record = readIfExists(path.join(stacksDir(commonDir), name, "stack.json"));
    const stack = record && JSON.parse(record);
    return stack?.projectId === name ? [stack] : [];
  });
}

/**
 * The stack of one worktree: the one it claims, if that stack's record names the worktree too.
 * @param {LinkedWorktree} worktree
 * @returns {Stack | null}
 */
export function ownStack({ gitDir, commonDir }) {
  const claimed = readIfExists(claimFile(gitDir));
  return listStacks(commonDir).find((s) => s.projectId === claimed && s.gitDir === gitDir) ?? null;
}

/**
 * The stacks whose worktree is gone, whether git removed it or only its directory was deleted.
 * @param {string} commonDir
 * @returns {Stack[]}
 */
export function orphanedStacks(commonDir) {
  return listStacks(commonDir).filter((stack) => {
    if (readIfExists(claimFile(stack.gitDir)) !== stack.projectId) return true;
    // Git keeps this file up to date when a worktree moves; it holds the path of its .git file.
    const dotGit = readIfExists(path.join(stack.gitDir, "gitdir"));
    return !dotGit || !existsSync(path.resolve(stack.gitDir, dotGit));
  });
}

/**
 * The stack that commands in `root` use: null for the one in supabase/config.toml (main checkout, CI),
 * the worktree's own in a linked worktree. Throws in a linked worktree without one.
 * @param {string} root
 * @returns {{ stack: Stack; commonDir: string } | null}
 */
export function requireStack(root) {
  const worktree = linkedWorktree(root);
  if (!worktree) return null;
  const stack = ownStack(worktree);
  if (!stack) {
    throw new Error(
      "This git worktree has no Supabase stack of its own, and doesn't use the main checkout's. Create one with: pnpm db:worktree",
    );
  }
  return { stack, commonDir: worktree.commonDir };
}

/** @param {Stack} stack */
export const apiPort = (stack) => stack.basePort + 1;
/** @param {Stack} stack */
export const dbPort = (stack) => stack.basePort + 2;
/** For `pnpm test:e2e`'s app server. supabase/config.toml doesn't use 54328. @param {Stack} stack */
export const e2ePort = (stack) => stack.basePort + 8;

/**
 * supabase/config.toml for a worktree's stack: its project_id, and every 5432x port moved to the
 * stack's block. Throws when a port would stay where the main checkout's stack has it.
 * @param {string} toml
 * @param {Pick<Stack, "projectId" | "basePort">} stack
 */
export function worktreeConfig(toml, { projectId, basePort }) {
  const ids = toml.match(/^project_id = .*$/gm) ?? [];
  if (ids.length !== 1) throw new Error("supabase/config.toml must have exactly one top-level project_id.");
  const config = toml
    .replace(/^project_id = .*$/m, `project_id = "${projectId}"`)
    .replace(/^((?:\w+_)?port = )5432(\d)\b/gm, (_, key, digit) => `${key}${basePort + Number(digit)}`);
  // The edge runtime's inspector_port is outside the block; the edge runtime is off.
  const outside = [...config.matchAll(/^\s*(?!inspector_)((?:\w+_)?port)\s*=\s*(\d+)/gm)].filter(
    ([, , port]) => Number(port) < basePort || Number(port) >= basePort + PORTS_PER_STACK,
  );
  if (outside.length > 0) {
    throw new Error(
      `supabase/config.toml has ports outside 54320-54329, which a worktree's stack can't move: ${outside.map(([line]) => line.trim()).join(", ")}.`,
    );
  }
  return config;
}

/**
 * Writes the stack's CLI workdir from the worktree's supabase/ folder. Migrations and the seed are
 * links, so the CLI always reads the worktree's current ones.
 * @param {string} root
 * @param {string} commonDir
 * @param {Stack} stack
 */
export function writeWorkdir(root, commonDir, stack) {
  const source = path.join(root, "supabase");
  const target = path.join(stackDir(commonDir, stack), "supabase");
  mkdirSync(path.join(target, ".temp"), { recursive: true });
  writeFileSync(path.join(target, "config.toml"), worktreeConfig(readFileSync(path.join(source, "config.toml"), "utf8"), stack));

  const linked = readdirSync(source).filter((name) => !name.startsWith(".") && name !== "config.toml");
  const upToDate = new Set();
  for (const name of readdirSync(target)) {
    const link = path.join(target, name);
    if (!lstatSync(link).isSymbolicLink()) continue;
    if (linked.includes(name) && readlinkSync(link) === path.join(source, name)) upToDate.add(name);
    else unlinkSync(link);
  }
  for (const name of linked) if (!upToDate.has(name)) symlinkSync(path.join(source, name), path.join(target, name));

  // The CLI reads image versions from .temp. Take the main checkout's (saved by `supabase link`), or
  // without them the ones CI tests. Only these files: with the project ref, the workdir would be
  // linked to production.
  const main = path.join(path.dirname(commonDir), "supabase", ".temp");
  for (const name of readdirSync(path.join(source, "production-versions"))) {
    const used = existsSync(path.join(main, name)) ? main : path.join(source, "production-versions");
    copyFileSync(path.join(used, name), path.join(target, ".temp", name));
  }
}

/**
 * Runs the pinned Supabase CLI against the stack of the checkout at `root` (see `requireStack`).
 * @param {string} root
 * @returns {(args: string[], opts?: import("node:child_process").SpawnSyncOptions) => import("node:child_process").SpawnSyncReturns<string>}
 */
export function localSupabase(root) {
  const own = requireStack(root);
  if (own) writeWorkdir(root, own.commonDir, own.stack);
  return (args, opts = {}) => runSupabase(root, own && stackDir(own.commonDir, own.stack), args, opts);
}

/**
 * @param {string} cwd
 * @param {string | null} workdir
 * @param {string[]} args
 * @param {import("node:child_process").SpawnSyncOptions} [opts]
 */
export function runSupabase(cwd, workdir, args, opts = {}) {
  const env = { ...process.env };
  if (workdir) {
    // SUPABASE_PROJECT_ID, SUPABASE_DB_PORT and the like override config.toml, and with it the stack.
    for (const name of Object.keys(env)) if (name.startsWith("SUPABASE_")) delete env[name];
  }
  return /** @type {import("node:child_process").SpawnSyncReturns<string>} */ (
    spawnSync("pnpm", ["dlx", "--silent", SUPABASE, ...args, ...(workdir ? ["--workdir", workdir] : [])], {
      cwd,
      env,
      encoding: "utf8",
      maxBuffer: 64 << 20,
      ...opts,
    })
  );
}

/**
 * Reserves an id and a block of ports for the worktree. `isFree` says whether nothing outside our own
 * records uses them. Safe when several worktrees do this at once: the rename succeeds for one only.
 * @param {string} root
 * @param {LinkedWorktree} worktree
 * @param {(projectId: string, ports: number[]) => boolean | Promise<boolean>} isFree
 * @returns {Promise<Stack>}
 */
export async function claimStack(root, { gitDir, commonDir }, isFree) {
  const toml = readFileSync(path.join(root, "supabase", "config.toml"), "utf8");
  const mainId = toml.match(/^project_id = "(.+)"$/m)?.[1];
  mkdirSync(stacksDir(commonDir), { recursive: true });
  for (let i = 0; i < MAX_STACKS; i++) {
    const basePort = FIRST_PORT + i * PORTS_PER_STACK;
    /** @type {Stack} */
    const stack = { projectId: `${mainId}-wt-${basePort}`, basePort, gitDir, worktree: root };
    if (existsSync(stackDir(commonDir, stack))) continue;
    if (!(await isFree(stack.projectId, Array.from({ length: PORTS_PER_STACK }, (_, n) => basePort + n)))) continue;

    const draft = mkdtempSync(path.join(stacksDir(commonDir), ".draft-"));
    writeFileSync(path.join(draft, "stack.json"), JSON.stringify(stack, null, 2));
    writeFileSync(claimFile(gitDir), stack.projectId);
    try {
      renameSync(draft, stackDir(commonDir, stack));
      return stack;
    } catch (error) {
      rmSync(draft, { recursive: true, force: true });
      if (!["ENOTEMPTY", "EEXIST"].includes(/** @type {NodeJS.ErrnoException} */ (error).code ?? "")) throw error;
    }
  }
  throw new Error(`No free ports for another stack in ${FIRST_PORT}-${FIRST_PORT + MAX_STACKS * PORTS_PER_STACK - 1}.`);
}

/**
 * Forgets a stack, once its containers and volumes are deleted.
 * @param {string} commonDir
 * @param {Stack} stack
 */
export function forgetStack(commonDir, stack) {
  rmSync(stackDir(commonDir, stack), { recursive: true, force: true });
  if (readIfExists(claimFile(stack.gitDir)) === stack.projectId) rmSync(claimFile(stack.gitDir));
}

/**
 * Hashes of the files a database is built from: the migrations and the seed.
 * @param {string} root
 * @returns {Record<string, string>}
 */
export function databaseFiles(root) {
  const dir = path.join(root, "supabase");
  const files = readdirSync(path.join(dir, "migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => `migrations/${f}`);
  return Object.fromEntries(
    [...files, "seed.sql"].map((f) => [f, createHash("sha256").update(readFileSync(path.join(dir, f))).digest("hex")]),
  );
}

/**
 * Compares the files the database was built from with the current ones. New migrations can be applied
 * on top; an edited or deleted file needs a reset.
 * @param {Record<string, string>} applied
 * @param {Record<string, string>} current
 */
export function databaseDrift(applied, current) {
  return {
    pending: Object.keys(current).filter((f) => !(f in applied)),
    stale: Object.keys(applied).filter((f) => applied[f] !== current[f]),
  };
}

/**
 * Records what the worktree's database was built from. Does nothing in the main checkout.
 * @param {string} root
 * @param {Record<string, string>} applied
 */
export function recordApplied(root, applied) {
  const own = requireStack(root);
  if (!own) return;
  writeFileSync(path.join(stackDir(own.commonDir, own.stack), "stack.json"), JSON.stringify({ ...own.stack, applied }, null, 2));
}
