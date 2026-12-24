#!/usr/bin/env node
// `pnpm look`: screenshots of the app's pages as a given kind of User, at phone and computer width,
// with whatever went wrong while they loaded. A tool for looking, not a test: it never runs in CI.
//
//   pnpm look --as staff /home /students
//
// It creates the Users in the seeded Facility of this checkout's local stack and deletes them
// afterwards. It uses this checkout's running `pnpm dev`, or starts a dev server and stops it again.
//
// Only ever the local stack: the connection comes from .env.test.local alone, checked as for the tests
// (scripts/test-env.mjs), and no page is opened before the server has shown that it knows a User who
// exists only there. A dev server started by hand may well run on the hosted project.

import { spawn } from "node:child_process";
import { mkdirSync, openSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { localAppEnv, STACK_VARS } from "./test-env.mjs";

const root = path.resolve(import.meta.dirname, "..");
const LOOK_DIR = path.join(root, ".look");
const START_TIMEOUT = 120_000;
/** Next gives its server 0.1 s to stop. Saving the compiled pages, which makes the next run faster, takes longer. */
const STOP_TIMEOUT = 10_000;

/**
 * The kinds of User. `facility: false`: belongs to none. `student`: linked to a seeded Student.
 * `modules`: Module access; the database allows only these (module_access_supports_guests).
 * @type {Record<string, { role: string; facility?: false; student?: true; taker?: true; modules?: string[] } | null>}
 */
const KINDS = {
  staff: { role: "staff" },
  "facility-admin": { role: "facility_admin" },
  "system-admin": { role: "system_admin", facility: false },
  student: { role: "student", student: true },
  "roll-call-taker": { role: "student", student: true, taker: true },
  guest: { role: "guest", modules: ["laundry"] },
  "guest-without-access": { role: "guest" },
  waiting: { role: "pending" },
  new: { role: "pending", facility: false },
  "signed-out": null,
};

/** CSS pixels, one image pixel each: what an image costs an agent grows with its size. */
const WIDTHS = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  computer: { viewport: { width: 1280, height: 800 } },
};

const USAGE = `Usage: pnpm look --as <kind>[,<kind>...] [options] [/path...]

Without a path it opens "/", which leads each User to their landing page.

  --as <kind>       ${Object.keys(KINDS).slice(0, 5).join(", ")},
                    ${Object.keys(KINDS).slice(5).join(", ")}
  --width <width>   only phone or computer
  --lang <code>     a language in locales/ (default: the app's)
  --dark            dark appearance
  --full            the full page, not only what fits the window
  --script <file>   runs its default export on each opened page, before the screenshot:
                      export default async ({ page, shot, width, kind }) => {
                        await page.getByRole("button").first().click();
                        await shot("opened"); // one more screenshot, on the way
                      };
  --out <folder>    where the screenshots go (default: .look)`;

/** A mistake in the arguments. */
class UsageError extends Error {}

/**
 * @param {string[]} argv
 * @param {{ codes: string[]; fallback: string }} languages
 */
export function parseLookArgs(argv, languages) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        as: { type: "string" },
        width: { type: "string" },
        lang: { type: "string", default: languages.fallback },
        dark: { type: "boolean", default: false },
        full: { type: "boolean", default: false },
        script: { type: "string" },
        out: { type: "string", default: LOOK_DIR },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    throw new UsageError(/** @type {Error} */ (error).message);
  }
  const { as, width, ...options } = parsed.values;
  if (options.help) return null;

  const oneOf = (/** @type {string} */ what, /** @type {string} */ value, /** @type {string[]} */ allowed) => {
    if (!allowed.includes(value)) throw new UsageError(`Unknown ${what} "${value}". One of: ${allowed.join(", ")}.`);
    return value;
  };
  if (!as) throw new UsageError("Say which kind of User with --as.");
  const kinds = [...new Set(as.split(","))].map((kind) => oneOf("kind of User", kind, Object.keys(KINDS)));
  const widths = width ? [oneOf("width", width, Object.keys(WIDTHS))] : Object.keys(WIDTHS);
  oneOf("language", options.lang, languages.codes);
  // "//host" and "https://host" would leave the local server.
  const notPath = parsed.positionals.find((p) => !/^\/(?![/\\])/.test(p));
  if (notPath !== undefined) throw new UsageError(`"${notPath}" isn't a path of the app, such as /home.`);
  return { ...options, kinds, widths, paths: parsed.positionals.length > 0 ? parsed.positionals : ["/"] };
}

/**
 * The screenshot's file name: what was looked at, and how. "/" within a path becomes "_".
 * @param {{ kind: string; path: string; width: string; shot?: string; lang?: string; dark?: boolean }} look
 */
export function fileName({ kind, path: page, width, shot, lang, dark }) {
  const slug = (/** @type {string} */ text) => text.replaceAll("/", "_").replace(/[^\p{L}\p{N}_-]+/gu, "-");
  const parts = [kind, slug(page.slice(1)) || "landing", shot && slug(shot), width, lang, dark && "dark"];
  return `${parts.filter(Boolean).join(".")}.jpg`;
}

/**
 * Problems as lines to print: without stack traces (bundled code) and colours, long ones (a hydration
 * diff) cut, repeats counted.
 * @param {string[]} problems
 */
export function problemLines(problems) {
  const counts = new Map();
  for (const problem of problems) {
    const lines = stripVTControlCharacters(problem).split("\n").map((line) => line.trim());
    const text = lines.filter((line) => line && !line.startsWith("at ")).join(" | ");
    const line = text.length > 600 ? `${text.slice(0, 600)}...` : text;
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts].map(([line, count]) => (count > 1 ? `${line} (${count} times)` : line));
}

/** Where the page ended, when that isn't the path asked for. @param {string} asked @param {string} url */
export function endedOn(asked, url) {
  const { origin, pathname, search, hash } = new URL(url);
  const wanted = new URL(asked, origin);
  return pathname + search === wanted.pathname + wanted.search ? null : pathname + search + hash;
}

/**
 * The dev server running in this checkout, from the lock file Next keeps in its build folder: never
 * another checkout's. The file can outlive its server.
 * @param {string} checkout
 * @returns {{ pid: number; appUrl: string } | null}
 */
export function runningServer(checkout) {
  try {
    const info = JSON.parse(readFileSync(path.join(checkout, ".next", "dev", "lock"), "utf8"));
    process.kill(info.pid, 0);
    return info;
  } catch {
    return null;
  }
}

/** @returns {Promise<number>} */
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer().once("error", reject);
    server.listen(0, "localhost", () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
      server.close(() => resolve(port));
    });
  });

/**
 * Whether the server uses our stack: "/" sends a User without a Facility to the waiting room, and
 * anyone it doesn't know elsewhere. Throws while nothing answers.
 * @param {string} url @param {string} cookie @param {AbortSignal} signal
 */
async function usesOurStack(url, cookie, signal) {
  const response = await fetch(url, { headers: { cookie }, redirect: "manual", signal });
  await response.body?.cancel();
  return new URL(response.headers.get("location") ?? "/", url).pathname === "/waiting";
}

/**
 * This checkout's dev server, checked with `usesOurStack`: the running one, or a new one.
 * @param {Record<string, string>} appEnv
 * @param {string} cookie
 * @param {AbortSignal} signal
 * @param {(stop: () => Promise<void>) => void} onStarted called before waiting for a new server
 */
async function devServer(appEnv, cookie, signal, onStarted) {
  const running = runningServer(root);
  if (running) {
    const ours = await usesOurStack(running.appUrl, cookie, signal).catch(() => {
      signal.throwIfAborted();
      return null;
    });
    if (ours) return running.appUrl;
    if (ours === false) {
      throw new Error(
        `The dev server running in this checkout (${running.appUrl}, pid ${running.pid}) doesn't use its local stack. ` +
          "Stop it and run this again.",
      );
    }
  }

  const port = await freePort();
  const url = `http://localhost:${port}`;
  mkdirSync(LOOK_DIR, { recursive: true });
  const logFile = path.join(LOOK_DIR, "server.log");
  const log = openSync(logFile, "w");
  // A process group of its own: Ctrl+C reaches only this script, which then stops the whole group.
  const server = spawn(
    process.execPath,
    [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--port", String(port), "--hostname", "localhost"],
    {
      cwd: root,
      env: { ...process.env, ...appEnv, NEXT_EXIT_TIMEOUT_MS: String(STOP_TIMEOUT) },
      detached: true,
      stdio: ["ignore", log, log],
    },
  );
  const exited = new Promise((resolve) => server.once("exit", resolve).once("error", resolve));
  const kill = (/** @type {NodeJS.Signals} */ name) => {
    try {
      if (server.pid) process.kill(-server.pid, name);
    } catch {
      // Already gone.
    }
  };
  onStarted(async () => {
    kill("SIGTERM");
    await Promise.race([exited, sleep(STOP_TIMEOUT + 1000, undefined, { ref: false })]);
    kill("SIGKILL");
  });

  const deadline = Date.now() + START_TIMEOUT;
  while (server.exitCode === null && Date.now() < deadline) {
    const ours = await usesOurStack(url, cookie, signal).catch(() => null);
    if (ours) return url;
    if (ours === false) throw new Error(`The dev server doesn't use the local stack, or fails. Its output: ${logFile}`);
    signal.throwIfAborted();
    await sleep(200);
  }
  throw new Error(`The dev server didn't start:\n${readFileSync(logFile, "utf8").trim().split("\n").slice(-15).join("\n")}`);
}

/**
 * A User of `kind` in the seeded Facility; the ids of new Users go into `created`.
 * @param {import("../e2e/users.ts")} users
 * @param {ReturnType<import("../e2e/users.ts").serviceClient>} db
 * @param {string[]} created
 * @param {string} kind
 */
async function userOf(users, db, created, kind) {
  const { role, facility, student, taker, modules = [] } = /** @type {NonNullable<typeof KINDS[string]>} */ (KINDS[kind]);
  const read = (/** @type {{ data: any; error: { message: string } | null }} */ { data, error }) => {
    if (error) throw new Error(`Preparing the User ${kind} failed: ${error.message}`);
    return data;
  };
  // The seeded Facility is the first one (supabase/seed.sql).
  const facilityId = facility === false ? null : read(await db.from("facilities").select("id").order("id").limit(1).single()).id;
  let studentId = null;
  if (student) {
    const taken = read(await db.from("profiles").select("student_id").not("student_id", "is", null));
    const students = read(await db.from("students").select("id").eq("facility_id", facilityId).eq("is_active", true).order("id"));
    const linked = new Set(taken.map((/** @type {{ student_id: number }} */ p) => p.student_id));
    studentId = students.find((/** @type {{ id: number }} */ s) => !linked.has(s.id))?.id;
    if (!studentId) throw new Error("Every seeded Student has an account already. Start over with: pnpm db:reset");
  }
  const user = await users.createUser(db, created, `Look ${kind}`, {
    role: /** @type {any} */ (role),
    facility_id: facilityId,
    student_id: studentId,
  });
  // A separate update: changing the role or link withdraws the grant (keep_student_link).
  if (taker) read(await db.from("profiles").update({ roll_call_taker: true }).eq("id", user.id).select());
  if (modules.length > 0) {
    read(await db.from("module_access").insert(modules.map((module_id) => ({ user_id: user.id, facility_id: facilityId, module_id }))).select());
  }
  return user;
}

/**
 * Waits until the page has been left unchanged for half a second (5 s at most). React shows streamed
 * parts a moment after they arrive, so an idle network can still mean a skeleton on the screen.
 * @param {import("@playwright/test").Page} page
 */
const domQuiet = (page) =>
  page
    .evaluate(
      () =>
        new Promise((resolve) => {
          const done = () => resolve(undefined);
          let quiet = setTimeout(done, 500);
          new MutationObserver(() => {
            clearTimeout(quiet);
            quiet = setTimeout(done, 500);
          }).observe(document, { childList: true, characterData: true, subtree: true });
          setTimeout(done, 5000);
        }),
    )
    // The page went elsewhere meanwhile.
    .catch(() => {});

/**
 * Opens one page, runs the script file on it, takes the screenshot and prints what it saw.
 * @param {import("@playwright/test").BrowserContext} context
 * @param {string} url
 * @param {{ kind: string; path: string; width: string; lang?: string; dark: boolean }} look
 * @param {{ out: string; full: boolean; steps?: (tools: object) => unknown }} options
 */
async function lookAt(context, url, look, { out, full, steps }) {
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const files = [];
  page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    // The browser's own line for a failed request, listed below with its URL.
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) problems.push(`console error: ${message.text()}`);
  });
  const short = (/** @type {string} */ address) => address.replace(url, "");
  page.on("response", (r) => r.status() >= 400 && problems.push(`HTTP ${r.status()}: ${r.request().method()} ${short(r.url())}`));
  page.on("requestfailed", (r) => {
    // Aborted: the page itself moved on, as in a redirect.
    const reason = r.failure()?.errorText;
    if (reason !== "net::ERR_ABORTED") problems.push(`request failed (${reason}): ${r.method()} ${short(r.url())}`);
  });

  const settled = async () => {
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    await domQuiet(page);
  };
  const shot = async (/** @type {string} */ name = "") => {
    await settled();
    const file = path.join(out, fileName({ ...look, shot: name }));
    // Without Next's dev tools, which cover a corner of the page.
    await page.screenshot({ path: file, type: "jpeg", quality: 75, fullPage: full, style: "nextjs-portal { display: none }" });
    files.push(file);
  };

  try {
    // The first visit compiles the page.
    await page.goto(url + look.path, { timeout: 90_000 });
    if (steps) {
      await settled();
      await steps({ page, shot, width: look.width, kind: look.kind });
    }
  } catch (error) {
    problems.push(`stopped: ${error instanceof Error ? error.message : error}`);
  }
  await shot().catch((error) => problems.push(`no screenshot: ${error.message}`));
  // The status can't tell: the page was already streaming, as a 200. Next marks it for search engines.
  if (await page.locator('meta[name="robots"][content="noindex"]').count()) problems.push("page not found");

  const ended = endedOn(look.path, page.url());
  console.log(`\n${look.kind} ${look.path} (${look.width})${ended ? ` -> ended on ${ended}` : ""}`);
  for (const file of files) console.log(`  ${file}`);
  for (const line of problemLines(problems)) console.log(`  ! ${line}`);
  await page.close();
}

async function main() {
  const locales = path.join(root, "locales");
  const codes = readdirSync(locales, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const fallback = JSON.parse(readFileSync(path.join(locales, "config.json"), "utf8")).defaultLocale;
  const args = parseLookArgs(process.argv.slice(2), { codes, fallback });
  if (!args) return console.log(USAGE);
  if (process.env.CI) throw new Error("pnpm look is for looking at pages by hand; it doesn't run in CI.");

  // Only the file counts: a variable left in the shell could name another checkout's stack.
  for (const name of STACK_VARS) delete process.env[name];
  const appEnv = localAppEnv(root);
  const { default: steps } = args.script ? await import(pathToFileURL(path.resolve(args.script)).href) : {};
  if (args.script && typeof steps !== "function") throw new UsageError(`${args.script} has no function as its default export.`);
  const [{ chromium }, users, { LOCALE_COOKIE }] = await Promise.all([
    import("@playwright/test"),
    import("../e2e/users.ts"),
    import("../lib/i18n/config.ts"),
  ]);

  // However this ends, what it made is removed: an interruption stops the work below, not the process.
  const interrupted = new AbortController();
  const { signal } = interrupted;
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(name, () => interrupted.abort(new Error(`Interrupted (${name}).`)));
  process.on("uncaughtException", (error) => interrupted.abort(error));
  // `pnpm look ... | head` closes the pipe early.
  process.stdout.on("error", () => {});
  process.stderr.on("error", () => {});
  /** @type {Promise<never>} */
  const interruption = new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  interruption.catch(() => {});

  /** @type {(() => Promise<unknown>)[]} */
  const cleanups = [];
  try {
    const db = users.serviceClient();
    /** @type {string[]} */
    const created = [];
    cleanups.push(async () => {
      for (const id of created) {
        const { error } = await db.auth.admin.deleteUser(id);
        if (error) throw new Error(`Deleting the User ${id} failed: ${error.message}`);
      }
    });
    const reached = await db.from("facilities").select("id").limit(1);
    if (reached.error) {
      throw new Error(`The local stack at ${appEnv.NEXT_PUBLIC_SUPABASE_URL} doesn't answer (${reached.error.message}). Start it with: pnpm db:start`);
    }

    const probe = await users.sessionCookies(await users.createUser(db, created, "Look probe", {}));
    const cookie = probe.map(({ name, value }) => `${name}=${value}`).join("; ");
    const url = await devServer(appEnv, cookie, signal, (stop) => cleanups.push(stop));

    // Playwright's own signal handlers would end the process before the clean-up.
    const browser = await chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
    cleanups.push(() => browser.close());
    const out = path.resolve(args.out);
    mkdirSync(out, { recursive: true });

    for (const kind of args.kinds) {
      signal.throwIfAborted();
      const session = KINDS[kind] ? await users.sessionCookies(await userOf(users, db, created, kind)) : [];
      for (const width of args.widths) {
        const context = await browser.newContext({
          ...WIDTHS[/** @type {keyof typeof WIDTHS} */ (width)],
          locale: args.lang,
          timezoneId: "Europe/Berlin",
          colorScheme: args.dark ? "dark" : "light",
          reducedMotion: "reduce",
        });
        await context.addCookies([{ name: LOCALE_COOKIE, value: args.lang }, ...session].map((c) => ({ ...c, url })));
        for (const page of args.paths) {
          const look = { kind, path: page, width, lang: args.lang === fallback ? undefined : args.lang, dark: args.dark };
          await Promise.race([lookAt(context, url, look, { out, full: args.full, steps }), interruption]);
        }
        await context.close();
      }
    }
  } finally {
    // Last made, first removed; one failure doesn't keep the others from running.
    for (const cleanup of cleanups.reverse()) {
      await cleanup().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
      });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    () => process.exit(),
    (error) => {
      console.error(error instanceof Error ? error.message : error);
      if (error instanceof UsageError) console.error(`\n${USAGE}`);
      process.exit(error instanceof UsageError ? 2 : 1);
    },
  );
}
