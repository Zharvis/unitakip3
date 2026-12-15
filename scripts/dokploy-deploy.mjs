#!/usr/bin/env node
// Deploy workflow helper: triggers a Dokploy deployment of the application and waits until it ends.
//
// `application.deploy` only queues a job and returns no deployment id; Dokploy creates the
// deployment record when the job starts. So before triggering, this script records the newest
// deployment's `createdAt`, then polls `deployment.all` for a deployment created after it with the
// title it sent, and from then on follows that deployment by its id: when a build ends, Dokploy
// replaces the title with the built commit's message and the description with `Commit: <hash>`
// (deployApplication's `finally` in packages/server/src/services/application.ts), so the title only
// identifies a deployment while it runs. It exits 0 when that deployment's status is `done`, and 1
// when it is `error` or `cancelled`, when the timeout passes, or when Dokploy cannot be reached.
//
// Endpoints and fields, from the Dokploy source (apps/dokploy/server/api/routers/application.ts,
// routers/deployment.ts, packages/server/src/db/schema/deployment.ts) and its OpenAPI reference:
//   POST /api/application.deploy  {applicationId, title?, description?}
//   GET  /api/deployment.all?applicationId=…  → deployments, newest first
//   deployment.status: "running" | "done" | "error" | "cancelled"
//
// Env: DOKPLOY_URL, DOKPLOY_API_TOKEN, DOKPLOY_APPLICATION_ID, DEPLOY_TITLE (required);
// DEPLOY_DESCRIPTION, DEPLOY_TIMEOUT_SECONDS (default 1200), DEPLOY_POLL_INTERVAL_SECONDS
// (default 10), DEPLOY_COMMIT (the commit this run deploys: a different built commit is a warning). Writes the outcome to $GITHUB_STEP_SUMMARY when set. Never logs the API token.

import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const FINAL_STATUSES = new Set(["done", "error", "cancelled"]);
const REQUEST_TIMEOUT_MS = 30_000;

export class HttpError extends Error {
  constructor(status, body) {
    super(`HTTP ${status}${body ? `: ${body.slice(0, 200)}` : ""}`);
    this.status = status;
  }
}

/** Network errors, request timeouts, 408, 429 and 5xx may pass; anything else will not. */
export function isTransient(error) {
  if (error instanceof HttpError) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }
  // fetch rejects with a TypeError on network failure and a TimeoutError from AbortSignal.timeout.
  return error instanceof TypeError || error?.name === "TimeoutError";
}

/** Calls `fn`, retrying transient failures up to `retries` times, `delayMs` apart. */
export async function retryTransient(fn, { retries, delayMs, sleep = defaultSleep, log = () => {} }) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!isTransient(error) || attempt > retries) throw error;
      log(`Request failed (retry ${attempt} of ${retries}): ${error.message}`);
      await sleep(delayMs);
    }
  }
}

/** The newest `createdAt` in a deployment list, or null for an empty list. */
export function newestCreatedAt(deployments) {
  let newest = null;
  for (const deployment of deployments) {
    if (newest === null || Date.parse(deployment.createdAt) > Date.parse(newest)) {
      newest = deployment.createdAt;
    }
  }
  return newest;
}

/**
 * The deployment this run triggered: the one with `id` once it is known (Dokploy renames a
 * deployment when its build ends, so the title no longer finds it); before that, the first one
 * created after `after` (any, if null) with this title. Null if there is none (yet).
 * @param {any[]} deployments
 * @param {{ after: string | null, title: string, id?: string | null }} options
 */
export function findTriggeredDeployment(deployments, { after, title, id }) {
  if (id != null) return deployments.find((deployment) => deployment.deploymentId === id) ?? null;
  const candidates = deployments.filter(
    (deployment) =>
      deployment.title === title &&
      (after === null || Date.parse(deployment.createdAt) > Date.parse(after)),
  );
  candidates.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return candidates[0] ?? null;
}

/** The commit Dokploy says it built (`Commit: <hash>` in a finished deployment's description), or null. */
export function builtCommit(deployment) {
  return /^Commit: ([0-9a-f]{7,40})$/.exec(deployment?.description ?? "")?.[1] ?? null;
}

/** Whether two commit hashes name the same commit, one possibly abbreviated. */
export function sameCommit(a, b) {
  return a.startsWith(b) || b.startsWith(a);
}

/**
 * Polls `listDeployments` until the triggered deployment reaches a final status.
 * Returns {outcome: "done" | "error" | "cancelled" | "timeout", deployment}. Throws when
 * listing fails with a non-transient error, or transiently more than `maxConsecutiveFailures` times.
 */
export async function waitForDeployment({
  listDeployments,
  after,
  title,
  timeoutMs,
  intervalMs,
  maxConsecutiveFailures = 5,
  sleep = defaultSleep,
  now = () => Date.now(),
  log = () => {},
}) {
  const deadline = now() + timeoutMs;
  let failures = 0;
  let deployment = null;
  let lastStatus;
  for (;;) {
    try {
      const deployments = await listDeployments();
      failures = 0;
      const id = deployment?.deploymentId ?? null;
      deployment = findTriggeredDeployment(deployments, { after, title, id }) ?? deployment;
      const status = deployment?.status ?? "queued";
      if (status !== lastStatus) {
        log(`Deployment status: ${status}`);
        lastStatus = status;
      }
      if (FINAL_STATUSES.has(status)) return { outcome: status, deployment };
    } catch (error) {
      failures += 1;
      if (!isTransient(error) || failures > maxConsecutiveFailures) throw error;
      log(`Could not read deployments (attempt ${failures} of ${maxConsecutiveFailures}): ${error.message}`);
    }
    if (now() >= deadline) return { outcome: "timeout", deployment };
    await sleep(Math.min(intervalMs, Math.max(0, deadline - now())));
  }
}

function createDokployClient({ baseUrl, apiToken, applicationId }) {
  const headers = { "x-api-key": apiToken, accept: "application/json" };
  async function request(path, init = {}) {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/${path}`, {
      ...init,
      headers: { ...headers, ...init.headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    if (!response.ok) throw new HttpError(response.status, text);
    return text ? JSON.parse(text) : null;
  }
  return {
    async listDeployments() {
      const query = new URLSearchParams({ applicationId });
      const deployments = await request(`deployment.all?${query}`);
      if (!Array.isArray(deployments)) {
        throw new Error("deployment.all did not return a list; check the Dokploy version");
      }
      return deployments;
    },
    deploy({ title, description }) {
      return request("application.deploy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ applicationId, title, description }),
      });
    },
  };
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function positiveSeconds(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value * 1000;
}

function writeSummary(lines) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${lines.join("\n")}\n`);
}

const OUTCOME_TEXT = {
  done: "Deployment finished.",
  error: "Deployment failed in Dokploy. See its deployment log.",
  cancelled: "Deployment was cancelled in Dokploy.",
  timeout: "Timed out waiting for the deployment to finish. It may still be running in Dokploy.",
};

async function main() {
  const title = requireEnv("DEPLOY_TITLE");
  const timeoutMs = positiveSeconds("DEPLOY_TIMEOUT_SECONDS", 1200);
  const intervalMs = positiveSeconds("DEPLOY_POLL_INTERVAL_SECONDS", 10);
  const client = createDokployClient({
    baseUrl: requireEnv("DOKPLOY_URL"),
    apiToken: requireEnv("DOKPLOY_API_TOKEN"),
    applicationId: requireEnv("DOKPLOY_APPLICATION_ID"),
  });
  const log = (message) => console.log(message);

  // A read, so retrying is safe. Only deployments created after this one can be ours.
  const after = newestCreatedAt(
    await retryTransient(client.listDeployments, { retries: 5, delayMs: intervalMs, log }),
  );

  // Not retried: a retry after a lost response could queue a second deployment.
  await client.deploy({ title, description: process.env.DEPLOY_DESCRIPTION ?? "" });
  log(`Triggered "${title}". Waiting up to ${timeoutMs / 1000}s for it to finish.`);

  const { outcome, deployment } = await waitForDeployment({
    listDeployments: client.listDeployments,
    after,
    title,
    timeoutMs,
    intervalMs,
    log,
  });

  log(OUTCOME_TEXT[outcome]);
  const built = builtCommit(deployment);
  const expected = process.env.DEPLOY_COMMIT ?? "";
  const mismatch = built !== null && expected !== "" && !sameCommit(built, expected);
  if (mismatch) {
    // Dokploy builds the branch head: a commit merged after this run started ships without its migrations.
    console.log(`::warning::Dokploy built commit ${built}, but this run deploys ${expected}.`);
  }
  writeSummary([
    "### Dokploy deployment",
    "",
    "| | |",
    "|---|---|",
    `| Title | ${title} |`,
    `| Deployment id | ${deployment?.deploymentId ?? "not created yet"} |`,
    `| Status | ${deployment?.status ?? "queued"} |`,
    `| Built commit | ${built ?? "unknown"}${mismatch ? ` (this run deploys ${expected})` : ""} |`,
    `| Outcome | ${OUTCOME_TEXT[outcome]} |`,
  ]);
  return outcome === "done" ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`Deploy failed: ${error.message}`);
      writeSummary(["### Dokploy deployment", "", `Deploy failed: ${error.message}`]);
      process.exit(1);
    },
  );
}
