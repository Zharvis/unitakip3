/**
 * The one sink for unexpected server errors: each is written to stderr (the container log) as a
 * single JSON line. Used by `onRequestError` in instrumentation.ts (errors Next.js catches in
 * Server Components, Route Handlers and Server Actions), by proxy.ts, and by `reportError` in
 * lib/action.ts (errors a Server Action turns into errors.generic).
 *
 * The line carries the error page's reference (`digest`) so an admin can find it: grep the log
 * for it. What it leaves out, on purpose: request bodies and form fields, headers (cookies, the
 * Authorization header), the query string (the auth callback carries `code=`) and the user.
 * Error messages themselves can still hold data (a Postgres error's `details` names the row values
 * of a violated constraint); they stay in the server log and never reach the user.
 *
 * Formatting never throws: a reporter that crashes while reporting would hide the error it was
 * given. Circular, huge or hostile values are cut down, never followed.
 */

/** Where an error was caught, and what Next.js told us about the request (all optional). */
export type ErrorReportContext = {
  /** "request" for Next.js's onRequestError, "action" for a Server Action's errorToMessage. */
  source: string;
  method?: string;
  /** The request's path; anything from "?" or "#" on is dropped. */
  path?: string;
  /** Next.js's RequestErrorContext: routerKind, routePath, routeType, renderSource, … */
  next?: object;
};

/** The RequestErrorContext fields copied into a report, when Next.js gives them as strings. */
const NEXT_FIELDS = ["routerKind", "routePath", "routeType", "renderSource", "revalidateReason", "renderType"] as const;

/**
 * Docker's log driver splits a line longer than 16 KiB into pieces; a report stays under it, so
 * one error is one line.
 */
export const MAX_LINE = 16_000;

type Limits = { string: number; stack: number; keys: number; items: number; depth: number };
const FULL: Limits = { string: 2_000, stack: 8_000, keys: 25, items: 10, depth: 8 };
const SMALL: Limits = { string: 300, stack: 1_500, keys: 10, items: 3, depth: 4 };

/** One JSON line for `error`, caught at `at`. Pure; never throws. */
export function formatErrorReport(error: unknown, context: ErrorReportContext, at: Date): string {
  try {
    for (const limits of [FULL, SMALL]) {
      const line = JSON.stringify(report(error, context, at, limits));
      if (line.length <= MAX_LINE) return line;
    }
    return JSON.stringify({ ...header(context, at), digest: digestOf(error), error: { truncated: true } });
  } catch {
    return fallback(context, at);
  }
}

/** Writes `error` to the server log as one line (see formatErrorReport). Never throws. */
export function logErrorReport(error: unknown, context: ErrorReportContext): void {
  try {
    console.error(formatErrorReport(error, context, new Date()));
  } catch {
    // Nowhere left to report to.
  }
}

function report(error: unknown, context: ErrorReportContext, at: Date, limits: Limits) {
  const fields: Record<string, unknown> = header(context, at);
  const digest = digestOf(error);
  if (digest) fields.digest = digest;
  if (context.method !== undefined) fields.method = cut(String(context.method), 16);
  if (context.path !== undefined) fields.path = pathOnly(String(context.path));
  if (context.next) {
    for (const key of NEXT_FIELDS) {
      const value = read(context.next, key);
      if (typeof value === "string") fields[key] = cut(value, 300);
    }
  }
  fields.error = describe(error, limits, 0, new WeakSet());
  return fields;
}

function header(context: ErrorReportContext, at: Date) {
  return { ts: timestamp(at), level: "error", msg: "unexpected error", source: cut(String(context.source), 40) };
}

function fallback(context: ErrorReportContext, at: Date) {
  let source = "unknown";
  try {
    source = cut(String(context.source), 40);
  } catch {}
  return JSON.stringify({ ts: timestamp(at), level: "error", msg: "unexpected error", source, error: { unreadable: true } });
}

function timestamp(at: Date) {
  const ms = at.getTime();
  return Number.isNaN(ms) ? null : at.toISOString();
}

/** The `digest` Next.js put on the error, the reference the error page shows. */
function digestOf(error: unknown): string | undefined {
  const digest = isObject(error) ? read(error, "digest") : undefined;
  return typeof digest === "string" ? cut(digest, 100) : undefined;
}

/** The path without its query string or fragment, which can carry tokens (`?code=`). */
export function pathOnly(path: string): string {
  return cut(path.split(/[?#]/, 1)[0], 300);
}

/** A JSON-safe description of any thrown value, its own fields and its `cause` chain. */
function describe(value: unknown, limits: Limits, depth: number, seen: WeakSet<object>): unknown {
  try {
    return describeValue(value, limits, depth, seen);
  } catch {
    return "[Unreadable]";
  }
}

function describeValue(value: unknown, limits: Limits, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "string") return cut(value, limits.string);
  if (typeof value === "undefined") return "[undefined]";
  if (typeof value === "bigint") return `${value}n`;
  if (typeof value === "symbol") return cut(safeString(value), limits.string);
  if (typeof value === "function") return `[Function ${cut(safeString(read(value, "name")) || "anonymous", 100)}]`;

  if (seen.has(value)) return "[Circular]";
  if (depth >= limits.depth) return "[Truncated]";
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const items = value.slice(0, limits.items).map((item) => describe(item, limits, depth + 1, seen));
      if (value.length > limits.items) items.push(`[+${value.length - limits.items} more]`);
      return items;
    }

    const out: Record<string, unknown> = {};
    if (isError(value)) {
      out.name = cut(safeString(read(value, "name")), limits.string);
      out.message = cut(safeString(read(value, "message")), limits.string);
      const stack = read(value, "stack");
      if (typeof stack === "string") out.stack = cut(shortenStack(stack), limits.stack);
    }
    let keys: string[];
    try {
      keys = Object.keys(value);
    } catch {
      keys = [];
    }
    const skip = new Set(["name", "message", "stack", "cause", "digest"]);
    const own = keys.filter((key) => !(isError(value) && skip.has(key)) && key !== "cause");
    for (const key of own.slice(0, limits.keys)) {
      out[cut(key, 100)] = describe(read(value, key), limits, depth + 1, seen);
    }
    if (own.length > limits.keys) out["[keys]"] = `+${own.length - limits.keys} more`;
    if (hasOwn(value, "cause")) out.cause = describe(read(value, "cause"), limits, depth + 1, seen);
    if (!isError(value) && keys.length === 0) out.type = cut(tag(value), 100);
    return out;
  } finally {
    seen.delete(value);
  }
}

const PNPM_STORE = "/node_modules/.pnpm/";
const NODE_MODULES = "/node_modules/";

/**
 * pnpm's store paths ("/app/node_modules/.pnpm/next@16…/node_modules/next/…") as
 * "node_modules/next/…", a frame per line. Plain string search, linear in the stack's length.
 */
function shortenStack(stack: string) {
  return stack
    .split("\n")
    .map((line) => {
      const store = line.indexOf(PNPM_STORE);
      if (store < 0) return line;
      const end = line.indexOf(NODE_MODULES, store + PNPM_STORE.length);
      if (end < 0) return line;
      const start = Math.max(line.lastIndexOf("(", store), line.lastIndexOf(" ", store)) + 1;
      return `${line.slice(0, start)}node_modules/${line.slice(end + NODE_MODULES.length)}`;
    })
    .join("\n");
}

function isObject(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

function isError(value: object) {
  try {
    return value instanceof Error || Object.prototype.toString.call(value) === "[object Error]";
  } catch {
    return false;
  }
}

function hasOwn(value: object, key: string) {
  try {
    return Object.prototype.hasOwnProperty.call(value, key);
  } catch {
    return false;
  }
}

/** Reads a property, or a marker when reading throws (a throwing getter, a revoked Proxy). */
function read(value: object, key: string): unknown {
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return "[Unreadable]";
  }
}

function safeString(value: unknown): string {
  try {
    return String(value);
  } catch {
    return "[Unreadable]";
  }
}

function tag(value: object) {
  try {
    return Object.prototype.toString.call(value);
  } catch {
    return "[object]";
  }
}

function cut(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max)}…[+${text.length - max} chars]` : text;
}
