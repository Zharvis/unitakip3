import { afterEach, beforeEach, describe, expect, it, test, vi, type MockInstance } from "vitest";
import { MAX_LINE, formatErrorReport, logErrorReport } from "@/lib/report-error";

const AT = new Date("2026-12-15T10:00:00.000Z");

/** The parsed report line; it must always be one line of valid JSON. */
function format(error: unknown, context: Parameters<typeof formatErrorReport>[1] = { source: "request" }) {
  const line = formatErrorReport(error, context, AT);
  expect(line).not.toContain("\n");
  expect(line.length).toBeLessThanOrEqual(MAX_LINE);
  return JSON.parse(line);
}

/** An Error with a fixed stack, so expectations don't depend on where it was created. */
function errorWith(message: string, props: Record<string, unknown> = {}, cause?: unknown) {
  const e = new Error(message, cause === undefined ? undefined : { cause });
  e.stack = `Error: ${message}\n    at here (file.js:1:1)`;
  return Object.assign(e, props);
}

describe("formatErrorReport", () => {
  it("writes the request, Next's route context and the digest the error page shows", () => {
    const error = errorWith("boom", { digest: "2291235112" });
    expect(
      format(error, {
        source: "request",
        method: "GET",
        path: "/home",
        next: {
          routerKind: "App Router",
          routePath: "/[lang]/(staff)/(core)/home",
          routeType: "render",
          renderSource: "react-server-components",
          revalidateReason: undefined,
          renderType: "dynamic",
        },
      }),
    ).toEqual({
      ts: "2026-12-15T10:00:00.000Z",
      level: "error",
      msg: "unexpected error",
      source: "request",
      digest: "2291235112",
      method: "GET",
      path: "/home",
      routerKind: "App Router",
      routePath: "/[lang]/(staff)/(core)/home",
      routeType: "render",
      renderSource: "react-server-components",
      renderType: "dynamic",
      error: { name: "Error", message: "boom", stack: "Error: boom\n    at here (file.js:1:1)" },
    });
  });

  test.each([
    ["/login/callback?code=SECRET&next=/home", "/login/callback"],
    ["/students?q=Mia#top", "/students"],
    ["/home#frag?x", "/home"],
  ])("drops the query string and fragment of %j", (path, expected) => {
    expect(format(new Error("x"), { source: "request", path }).path).toBe(expected);
  });

  it("shortens pnpm store paths in the stack", () => {
    const error = new Error("x");
    error.stack =
      "Error: x\n    at a (/app/node_modules/.pnpm/next@16.4.6_react@19.3.0/node_modules/next/dist/server/base-server.js:1:2)\n    at b (/app/.next/server/chunks/x.js:1:1)";
    expect(format(error).error.stack).toBe(
      "Error: x\n    at a (node_modules/next/dist/server/base-server.js:1:2)\n    at b (/app/.next/server/chunks/x.js:1:1)",
    );
  });

  it("copies only the known route-context fields, and only strings", () => {
    const report = format(new Error("x"), {
      source: "request",
      next: { routeType: "route", routePath: 42, headers: { cookie: "sb-access-token=SECRET" } },
    });
    expect(report.routeType).toBe("route");
    expect(report).not.toHaveProperty("routePath");
    expect(JSON.stringify(report)).not.toContain("SECRET");
  });

  it("follows the cause chain to the Supabase/PostgREST error check() wraps", () => {
    const postgrest = {
      code: "23514",
      message: 'new row for relation "students" violates check constraint "students_name_check"',
      details: "Failing row contains (42, Mia).",
      hint: null,
    };
    const error = errorWith(postgrest.message, {}, errorWith("middle", { status: 400 }, postgrest));
    expect(format(error, { source: "action" }).error).toEqual({
      name: "Error",
      message: postgrest.message,
      stack: `Error: ${postgrest.message}\n    at here (file.js:1:1)`,
      cause: {
        name: "Error",
        message: "middle",
        stack: "Error: middle\n    at here (file.js:1:1)",
        status: 400,
        cause: postgrest,
      },
    });
  });

  test.each([
    ["a string", "boom", "boom"],
    ["a number", 42, 42],
    ["null", null, null],
    ["undefined", undefined, "[undefined]"],
    ["a bigint", BigInt(7), "7n"],
    ["NaN", NaN, "NaN"],
    ["a plain object", { reason: "nope" }, { reason: "nope" }],
    ["an empty object", {}, { type: "[object Object]" }],
    ["a function", function named() {}, "[Function named]"],
  ])("describes %s that was thrown", (_label, thrown, expected) => {
    expect(format(thrown).error).toEqual(expected);
  });

  it("marks circular references instead of following them", () => {
    const a: Record<string, unknown> = { name: "a" };
    a.self = a;
    const error = errorWith("loop", { data: a });
    error.cause = error;
    expect(format(error).error).toMatchObject({ data: { name: "a", self: "[Circular]" }, cause: "[Circular]" });
  });

  it("keeps a huge error under one log line", () => {
    const huge = "x".repeat(1_000_000);
    const error = errorWith(huge, { rows: Array.from({ length: 1000 }, (_, i) => ({ i, huge })) });
    error.stack = huge;
    const report = format(error);
    expect(report.error.message).toMatch(/…\[\+\d+ chars\]$/);
  });

  it("keeps a very deep cause chain under one log line", () => {
    let error: unknown = "root";
    for (let i = 0; i < 10_000; i++) error = errorWith(`level ${i}`, {}, error);
    expect(JSON.stringify(format(error).error)).toContain("[Truncated]");
  });

  it("survives values that throw when read", () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("getter");
        },
        ownKeys() {
          throw new Error("keys");
        },
        getPrototypeOf() {
          throw new Error("proto");
        },
      },
    );
    const error = errorWith("outer", { hostile });
    Object.defineProperty(error, "explodes", {
      enumerable: true,
      get() {
        throw new Error("getter");
      },
    });
    expect(format(error).error).toMatchObject({ message: "outer", hostile: { type: "[object]" }, explodes: "[Unreadable]" });
    expect(format(hostile).error).toEqual({ type: "[object]" });
  });

  it("still writes a line when the context itself is hostile", () => {
    const source = {
      toString() {
        throw new Error("toString");
      },
    } as unknown as string;
    expect(format(new Error("x"), { source })).toMatchObject({ source: "unknown", error: { unreadable: true } });
  });
});

describe("logErrorReport", () => {
  let logged: MockInstance<typeof console.error>;
  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    logged.mockRestore();
  });

  it("writes exactly one line to stderr", () => {
    logErrorReport(new Error("boom"), { source: "action" });
    expect(logged).toHaveBeenCalledTimes(1);
    const [line] = logged.mock.calls[0];
    expect(JSON.parse(line as string)).toMatchObject({ source: "action", error: { message: "boom" } });
  });

  it("never throws, even when writing fails", () => {
    logged.mockImplementation(() => {
      throw new Error("stderr closed");
    });
    expect(() => logErrorReport(new Error("boom"), { source: "action" })).not.toThrow();
  });
});
