// Resolves and loads .env.test.local for database and integration tests.
// In linked git worktrees (which lack the gitignored .env.test.local), falls back to the main
// checkout's file via `git rev-parse --git-common-dir`.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Finds `filename` in `root`, or in the main checkout of a linked git worktree.
 * @param {string} root
 * @param {string} [filename]
 * @returns {string | null}
 */
export function resolveTestEnvFile(root, filename = ".env.test.local") {
  const local = path.join(root, filename);
  if (existsSync(local)) return local;

  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_COMMON_DIR;

  const git = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8", env });
  const rawCommonDir = git.stdout?.trim();
  if (git.status !== 0 || !rawCommonDir) return null;

  const commonDir = path.resolve(root, rawCommonDir);
  const shared = path.join(path.dirname(commonDir), filename);
  return shared !== local && existsSync(shared) ? shared : null;
}

/**
 * Loads the resolved `.env.test.local` into `process.env` when any variable in `requiredVars` is unset.
 * @param {string} root
 * @param {readonly string[]} requiredVars
 * @returns {string | null}
 */
export function loadTestEnv(root, requiredVars) {
  if (requiredVars.every((name) => process.env[name])) return null;
  const envFile = resolveTestEnvFile(root);
  if (!envFile) return null;
  process.loadEnvFile(envFile);
  return envFile;
}
