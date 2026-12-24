#!/usr/bin/env node
// `pnpm dev:setup`: prepares a freshly cloned checkout for local development and testing.
//
// 1. Verifies Docker is installed and running.
// 2. Starts the local Supabase stack if it isn't running yet.
// 3. Writes `.env.development.local` and `.env.test.local` from `supabase status -o json`
//    (existing files are preserved unless `--force` is passed).
// 4. Reports optional tool checks (`psql`, `gh`, remote Supabase link).
//
// In a linked git worktree it uses that worktree's own stack (`pnpm db:worktree`) and refuses
// without one.
//
// Usage: pnpm dev:setup [--force]

import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { linkedWorktree, localSupabase } from "./worktree-stack.mjs";

const ALLOWED_FLAGS = new Set(["--force"]);
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

/**
 * @typedef {{
 *   apiUrl: string;
 *   dbUrl: string;
 *   publishableKey: string;
 *   secretKey: string;
 *   linkedProjectRef: string | null;
 * }} LocalSupabaseStatus
 */

/**
 * Parses `supabase status -o json` output and verifies all endpoints are local.
 * @param {string} stdout
 * @returns {LocalSupabaseStatus}
 */
export function parseSupabaseStatus(stdout) {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    throw new Error("Could not find JSON output from `supabase status -o json`.");
  }

  /** @type {Record<string, unknown>} */
  let data;
  try {
    data = JSON.parse(stdout.slice(start, end + 1));
  } catch {
    throw new Error("Failed to parse JSON output from `supabase status -o json`.");
  }

  const required = /** @type {const} */ (["API_URL", "DB_URL", "PUBLISHABLE_KEY", "SECRET_KEY"]);
  const missing = required.filter((key) => typeof data[key] !== "string" || data[key].length === 0);
  if (missing.length > 0) {
    throw new Error(`Supabase status is missing required fields: ${missing.join(", ")}.`);
  }

  const apiUrl = /** @type {string} */ (data.API_URL);
  const dbUrl = /** @type {string} */ (data.DB_URL);

  for (const [label, value] of /** @type {const} */ ([
    ["API_URL", apiUrl],
    ["DB_URL", dbUrl],
  ])) {
    let hostname;
    try {
      hostname = new URL(value).hostname;
    } catch {
      throw new Error(`Invalid ${label}: ${value}`);
    }
    if (!LOCAL_HOSTS.has(hostname)) {
      throw new Error(`Refusing non-local ${label} (${hostname}); pnpm dev:setup only configures the local stack.`);
    }
  }

  const rawRef = data.linked_project_ref ?? data.LINKED_PROJECT_REF;
  const linkedProjectRef = typeof rawRef === "string" && rawRef.length > 0 ? rawRef : null;

  return {
    apiUrl,
    dbUrl,
    publishableKey: /** @type {string} */ (data.PUBLISHABLE_KEY),
    secretKey: /** @type {string} */ (data.SECRET_KEY),
    linkedProjectRef,
  };
}

/**
 * Formats `.env.development.local` contents for `pnpm dev`.
 * @param {LocalSupabaseStatus} status
 * @returns {string}
 */
export function formatDevEnv(status) {
  return [
    `NEXT_PUBLIC_SUPABASE_URL=${status.apiUrl}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${status.publishableKey}`,
    `SUPABASE_SECRET_KEY=${status.secretKey}`,
    "",
  ].join("\n");
}

/**
 * Formats `.env.test.local` contents for `pnpm test:db` and `pnpm test:int`.
 * @param {LocalSupabaseStatus} status
 * @returns {string}
 */
export function formatTestEnv(status) {
  return [
    `TEST_DATABASE_URL=${status.dbUrl}`,
    `TEST_SUPABASE_URL=${status.apiUrl}`,
    `TEST_SUPABASE_PUBLISHABLE_KEY=${status.publishableKey}`,
    `TEST_SUPABASE_SECRET_KEY=${status.secretKey}`,
    "",
  ].join("\n");
}

/**
 * Writes an env file unless it already exists and `force` is false.
 * @param {string} filePath
 * @param {string} content
 * @param {{ force?: boolean }} [options]
 * @returns {"written" | "overwritten" | "skipped"}
 */
export function writeEnvFile(filePath, content, { force = false } = {}) {
  const existed = existsSync(filePath);
  if (existed && !force) return "skipped";
  writeFileSync(filePath, content, "utf8");
  return existed ? "overwritten" : "written";
}

function main() {
  const root = path.resolve(import.meta.dirname, "..");
  const args = process.argv.slice(2);
  const refused = args.filter((arg) => !ALLOWED_FLAGS.has(arg));
  if (refused.length > 0) {
    console.error(`Unknown argument(s): ${refused.join(" ")}`);
    console.error("Usage: pnpm dev:setup [--force]");
    process.exit(2);
  }
  const force = args.includes("--force");

  const run = (cmd, cmdArgs, opts = {}) =>
    spawnSync(cmd, cmdArgs, { cwd: root, encoding: "utf8", ...opts });

  let supabase;
  try {
    supabase = localSupabase(root);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  }

  // 1. Docker must be installed and running for local Supabase.
  const docker = run("docker", ["info", "--format", "{{.ServerVersion}}"]);
  if (docker.status !== 0) {
    console.error("Docker isn't available or running. Install/start Docker first, then re-run `pnpm dev:setup`.");
    process.exit(1);
  }

  // 2. Start local Supabase if it isn't already running.
  let statusRes = supabase(["status", "-o", "json"]);
  let status;
  try {
    status = statusRes.status === 0 ? parseSupabaseStatus(statusRes.stdout) : null;
  } catch {
    status = null;
  }

  if (!status) {
    console.log("Starting local Supabase stack...");
    const started = run("node", [path.join("scripts", "db-stack.mjs"), "start"], { stdio: "inherit" });
    if (started.status !== 0) {
      console.error("Failed to start the local Supabase stack.");
      process.exit(started.status ?? 1);
    }
    statusRes = supabase(["status", "-o", "json"]);
    if (statusRes.status !== 0) {
      process.stderr.write(statusRes.stderr || statusRes.stdout);
      console.error("Local Supabase started, but `supabase status -o json` failed.");
      process.exit(1);
    }
    status = parseSupabaseStatus(statusRes.stdout);
  } else {
    console.log("Local Supabase stack is already running.");
  }

  // 3. Write local env files.
  const files = [
    [".env.development.local", formatDevEnv(status)],
    [".env.test.local", formatTestEnv(status)],
  ];
  for (const [name, content] of files) {
    const result = writeEnvFile(path.join(root, name), content, { force });
    if (result === "written") console.log(`Created ${name}`);
    else if (result === "overwritten") console.log(`Overwrote ${name}`);
    else console.log(`Kept existing ${name} (pass --force to overwrite)`);
  }

  // 4. Optional environment checks.
  const notes = [];
  if (run("psql", ["--version"]).status !== 0) {
    notes.push("`psql` isn't installed (needed for `pnpm test:db` — e.g. `sudo apt install postgresql-client` or `brew install libpq`).");
  }
  const gh = run("gh", ["auth", "status"]);
  if (gh.error || gh.status !== 0) {
    notes.push("GitHub CLI isn't logged in (run `gh auth login` to manage issues/PRs).");
  }
  // Migrations are pushed from the main checkout; a worktree's stack is never linked.
  if (!status.linkedProjectRef && !linkedWorktree(root)) {
    notes.push("Supabase CLI isn't linked to a remote project (run `pnpm dlx supabase login` and `pnpm dlx supabase link --project-ref <ref>` only if you push migrations).");
  }

  if (notes.length > 0) {
    console.log("\nOptional checks:");
    for (const note of notes) console.log(`- ${note}`);
  }

  console.log("\nReady! Run `pnpm dev` (http://localhost:3000), `pnpm test:db`, or `pnpm test:int`.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
