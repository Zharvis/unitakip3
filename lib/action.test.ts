import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { notFound, redirect } from "next/navigation";
import { UserError, check, errorToMessage, guardAction, idArg, parsePublicId, runAction, throwFor, timestampArg } from "@/lib/action";

/** Text an unexpected error carries that must never reach the user. */
const RAW = 'new row violates row-level security policy for table "profiles"';

let logged: MockInstance<typeof console.error>;
beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  logged.mockRestore();
});

describe("parsePublicId", () => {
  it.each([
    ["012345", "012345"],
    ["k9x2m8", "k9x2m8"],
    ["abcdefghjkmnpqrstvwxyz".slice(0, 6), "abcdef"],
    ["ghjkmn", "ghjkmn"],
    ["pqrstv", "pqrstv"],
    ["vwxyz9", "vwxyz9"],
  ])("accepts valid 6-char lowercase Crockford Base32 %j", (input, expected) => {
    expect(parsePublicId(input)).toBe(expected);
  });

  it.each([
    ["K9X2M8"],
    ["Abc123"],
    [""],
    ["a"],
    ["12345"],
    ["1234567"],
    ["42"],
    ["i12345"],
    ["l12345"],
    ["o12345"],
    ["u12345"],
    ["abc-12"],
    ["abc 12"],
    ["abc_12"],
    [123456],
    [null],
    [undefined],
    [{}],
  ])("rejects %j as null", (input) => {
    expect(parsePublicId(input)).toBeNull();
  });
});

describe("idArg", () => {
  it("accepts a positive integer", () => {
    expect(idArg(42)).toBe(42);
  });

  it.each([0, 1.5, Number.MAX_SAFE_INTEGER + 1, "42"])("rejects %j", (value) => {
    expect(() => idArg(value)).toThrow(UserError);
  });
});

describe("timestampArg", () => {
  it("passes a timestamp through unchanged, keeping its microseconds", () => {
    expect(timestampArg("2026-12-01T10:00:00.123456+00:00")).toBe("2026-12-01T10:00:00.123456+00:00");
  });

  it("rejects a value that is not a timestamp", () => {
    expect(() => timestampArg("yesterday")).toThrow(UserError);
  });
});

describe("errorToMessage", () => {
  it("converts a UserError into a keyed Message with values, without reporting it", () => {
    expect(errorToMessage(new UserError("errors.tooManyStudents", { max: 200 }))).toEqual({
      key: "errors.tooManyStudents",
      values: { max: 200 },
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ["an Error", new Error(RAW)],
    ["a Supabase error object", { message: RAW, code: "42P01" }],
  ])("reports %s once and gives errors.generic", (_, error) => {
    expect(errorToMessage(error)).toEqual({ key: "errors.generic" });
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toMatchObject({ source: "action", error: { message: RAW } });
  });
});

describe("check", () => {
  const failed = (code: string) => ({ data: null, error: { code, message: RAW } });
  const thrown = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e;
    }
  };

  it("maps the SQLSTATEs every module reads the same way to UserErrors", () => {
    const keys = Object.fromEntries(
      ["23505", "23503", "42501"].map((code) => [code, (thrown(() => check(failed(code))) as UserError).key]),
    );
    expect(keys).toEqual({ "23505": "errors.exists", "23503": "errors.inUse", "42501": "errors.forbidden" });
  });

  it("throws any other error as a plain Error carrying the Supabase error, for the log", () => {
    const res = failed("42P01");
    const error = thrown(() => check(res));
    expect(error).not.toBeInstanceOf(UserError);
    expect(error).toMatchObject({ message: RAW, cause: res.error });
  });

  it("passes a successful result through", () => {
    const res = { data: [1], error: null };
    expect(check(res)).toBe(res);
  });
});

describe("throwFor", () => {
  it.each([
    ["the module's own mapping", "23505", "errors.studentAlreadyLinked"],
    ["check()'s mapping for a code the module doesn't map", "42501", "errors.forbidden"],
  ])("throws %s", (_, code, key) => {
    expect(() => throwFor({ code, message: RAW }, { "23505": "errors.studentAlreadyLinked" })).toThrow(
      expect.objectContaining({ key }),
    );
  });

  it("does nothing without an error", () => {
    expect(() => throwFor(null, {})).not.toThrow();
  });
});

describe("runAction", () => {
  it("returns ok when the body succeeds", async () => {
    expect(await runAction(async () => {})).toEqual({ ok: true });
  });

  it.each([
    ["a UserError", new UserError("errors.tooManyStudents", { max: 200 }), { key: "errors.tooManyStudents", values: { max: 200 } }],
    ["a mapped SQLSTATE", { code: "23503", message: RAW }, { key: "errors.inUse" }],
  ])("passes the message of %s through", async (_, error, message) => {
    const state = await runAction(async () => {
      if (error instanceof UserError) throw error;
      check({ data: null, error });
    });
    expect(state).toEqual({ error: message });
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([
    ["a thrown Error", () => Promise.reject(new Error(RAW))],
    ["an unmapped SQLSTATE", async () => void check({ data: null, error: { code: "42P01", message: RAW } })],
    ["an unmapped SQLSTATE through throwFor", async () => throwFor({ code: "P0001", message: RAW }, { "23505": "errors.exists" })],
  ])("turns %s into errors.generic, reported once on the server", async (_, fn) => {
    const state = await runAction(fn);
    expect(state).toEqual({ error: { key: "errors.generic" } });
    expect(JSON.stringify(state)).not.toContain("row-level security");
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.parse(String(logged.mock.calls[0][0]))).toMatchObject({ source: "action", error: { message: RAW } });
  });

  it.each([
    ["redirect()", () => redirect("/login")],
    ["notFound()", () => notFound()],
  ])("lets %s propagate to Next.js", async (_, fn) => {
    const error = await runAction(async () => fn()).catch((e: unknown) => e);
    expect(error).toHaveProperty("digest");
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("guardAction", () => {
  it("returns {} for void and preserves returned fields on success", async () => {
    expect(await guardAction(async () => {})).toEqual({});
    expect(await guardAction(async () => ({ code: "ABCD2345" }))).toEqual({ code: "ABCD2345" });
  });

  it("turns a UserError into { error } without logging", async () => {
    expect(await guardAction(async () => {
      throw new UserError("errors.forbidden");
    })).toEqual({ error: { key: "errors.forbidden" } });
    expect(logged).not.toHaveBeenCalled();
  });

  it("reports unexpected errors and returns errors.generic", async () => {
    const res = await guardAction(async () => {
      throw new Error(RAW);
    });
    expect(res).toEqual({ error: { key: "errors.generic" } });
    expect(logged).toHaveBeenCalledOnce();
  });

  it.each([
    ["redirect()", () => redirect("/login")],
    ["notFound()", () => notFound()],
  ])("lets %s propagate to Next.js", async (_, fn) => {
    const error = await guardAction(async () => fn()).catch((e: unknown) => e);
    expect(error).toHaveProperty("digest");
    expect(logged).not.toHaveBeenCalled();
  });
});
