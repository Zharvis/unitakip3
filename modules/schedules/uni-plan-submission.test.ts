import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { UserError } from "@/lib/action";
import * as submissions from "@/modules/schedules/uni-plan-submission";
import { MAX_REASON_LENGTH, MAX_SUBMISSION_ENTRIES } from "@/modules/schedules/uni-plan-submission-limits";

/** The service-role client Schedules' Notification sender inserts with: its RPCs always fail. */
const adminRpcCalls = vi.hoisted(() => [] as { fn: string; args: Record<string, unknown> }[]);
vi.mock("@/utils/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      adminRpcCalls.push({ fn, args });
      return { data: null, error: { code: "08006", message: "connection lost" } };
    },
  }),
}));

type Call = { fn: string; args: Record<string, unknown> };
type Client = Parameters<typeof submissions.submit>[0];

/**
 * A client whose rpc() records the call and fails with `code` (or succeeds with `data`). Its
 * table reads (the commands' re-read before sending a Notification) fail unless `reread` is set.
 */
function fakeClient(result: { code?: string; data?: unknown; reread?: "succeeds" } = {}) {
  const calls: Call[] = [];
  const read =
    result.reread === "succeeds"
      ? { data: { student: { first_name: "Ada", last_name: "Lovelace" }, student_id: 9 }, error: null }
      : { data: null, error: { code: "08006", message: "connection lost" } };
  const query: Record<string, unknown> = {
    select: () => query,
    eq: () => query,
    single: async () => read,
  };
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return result.code
        ? { data: null, error: { code: result.code, message: `SQL error ${result.code}` } }
        : { data: result.data ?? null, error: null };
    },
    from: () => query,
  } as unknown as Client;
  return { client, calls };
}

let consoleError: MockInstance<typeof console.error>;
beforeEach(() => {
  adminRpcCalls.length = 0;
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
});

async function errorOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (e) {
    return e instanceof UserError ? { key: e.key, values: e.values } : { message: (e as Error).message };
  }
  throw new Error("expected an error");
}

const entry = { weekday: 1, start_time: "08:00", end_time: "10:00", title: "Maths" };

describe("submit", () => {
  it("sends the validated entries and returns the new id", async () => {
    const { client, calls } = fakeClient({ data: 42 });
    expect(await submissions.submit(client, JSON.stringify([{ ...entry, start_time: "8:00", title: " Maths " }]))).toBe(42);
    expect(calls).toEqual([{ fn: "submit_uni_plan", args: { p_entries: [entry] } }]);
  });

  it("rejects invalid entries without calling the database", async () => {
    const { client, calls } = fakeClient();
    expect(await errorOf(submissions.submit(client, "nope"))).toEqual({ key: "errors.invalidPlan", values: undefined });
    expect(await errorOf(submissions.submit(client, JSON.stringify(Array(MAX_SUBMISSION_ENTRIES + 1).fill(entry))))).toMatchObject({
      key: "errors.tooManyEntries",
    });
    expect(calls).toEqual([]);
  });

  it.each(["22023", "23502", "23514", "22007", "22008"])("maps SQLSTATE %s to invalidPlan", async (code) => {
    expect(await errorOf(submissions.submit(fakeClient({ code }).client, "[]"))).toMatchObject({ key: "errors.invalidPlan" });
  });

  it("maps a lost Student account (42501) to forbidden", async () => {
    expect(await errorOf(submissions.submit(fakeClient({ code: "42501" }).client, "[]"))).toMatchObject({
      key: "errors.forbidden",
    });
  });
});

describe("withdraw", () => {
  it("calls withdraw_uni_plan_submission", async () => {
    const { client, calls } = fakeClient();
    await submissions.withdraw(client, 7);
    expect(calls).toEqual([{ fn: "withdraw_uni_plan_submission", args: { p_id: 7 } }]);
  });

  it("maps a missing pending submission (P0002)", async () => {
    expect(await errorOf(submissions.withdraw(fakeClient({ code: "P0002" }).client, 7))).toMatchObject({
      key: "errors.noPendingSubmission",
    });
  });
});

describe("confirm", () => {
  it("maps a submission that is no longer pending (P0002)", async () => {
    const { client, calls } = fakeClient({ code: "P0002" });
    expect(await errorOf(submissions.confirm(client, 3))).toMatchObject({ key: "errors.submissionNotPending" });
    expect(calls).toEqual([{ fn: "confirm_uni_plan_submission", args: { p_id: 3 } }]);
  });

  it("passes other errors on as they are", async () => {
    expect(await errorOf(submissions.confirm(fakeClient({ code: "XX000" }).client, 3))).toEqual({ message: "SQL error XX000" });
  });
});

describe("reject", () => {
  it("sends a trimmed reason, and none when it's blank", async () => {
    const { client, calls } = fakeClient();
    await submissions.reject(client, 3, "  Wrong semester ");
    await submissions.reject(client, 4, "   ");
    await submissions.reject(client, 5, null);
    expect(calls).toEqual([
      { fn: "reject_uni_plan_submission", args: { p_id: 3, p_reason: "Wrong semester" } },
      { fn: "reject_uni_plan_submission", args: { p_id: 4 } },
      { fn: "reject_uni_plan_submission", args: { p_id: 5 } },
    ]);
  });

  it("counts the reason's length in characters, as SQL does", async () => {
    const { client, calls } = fakeClient();
    await submissions.reject(client, 3, "😀".repeat(MAX_REASON_LENGTH)); // 1000 UTF-16 units
    expect(calls).toHaveLength(1);
    expect(await errorOf(submissions.reject(client, 3, "x".repeat(MAX_REASON_LENGTH + 1)))).toEqual({
      key: "errors.reasonTooLong",
      values: { max: MAX_REASON_LENGTH },
    });
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["P0002", "errors.submissionNotPending"],
    ["23514", "errors.reasonTooLong"],
  ])("maps SQLSTATE %s to %s", async (code, key) => {
    expect(await errorOf(submissions.reject(fakeClient({ code }).client, 3, "No"))).toMatchObject({ key });
  });
});

describe("a failed Notification", () => {
  // The write has committed by the time the Notification is sent, so a failure is logged and the
  // command still succeeds: the Student account or Staff member sees no error and doesn't retry.
  it("doesn't fail submit, confirm or reject when the re-read fails, and sends nothing", async () => {
    const { client, calls } = fakeClient({ data: 42 });
    expect(await submissions.submit(client, JSON.stringify([entry]))).toBe(42);
    await expect(submissions.confirm(client, 42)).resolves.toBeUndefined();
    await expect(submissions.reject(client, 43, "Wrong semester")).resolves.toBeUndefined();
    expect(calls.map((c) => c.fn)).toEqual(["submit_uni_plan", "confirm_uni_plan_submission", "reject_uni_plan_submission"]);
    expect(adminRpcCalls).toEqual([]);
    expect(consoleError.mock.calls.map(([prefix, details]) => [prefix, details.module])).toEqual([
      ["[notifications] re-read failed", "schedules"],
      ["[notifications] re-read failed", "schedules"],
      ["[notifications] re-read failed", "schedules"],
    ]);
  });

  it("doesn't fail submit, confirm or reject when the sender's insert fails", async () => {
    const { client } = fakeClient({ data: 42, reread: "succeeds" });
    expect(await submissions.submit(client, JSON.stringify([entry]))).toBe(42);
    await expect(submissions.confirm(client, 42)).resolves.toBeUndefined();
    await expect(submissions.reject(client, 43, "Wrong semester")).resolves.toBeUndefined();
    expect(adminRpcCalls.map((c) => [c.fn, c.args.p_module, c.args.p_kind])).toEqual([
      ["send_notifications", "schedules", "uni_plan_submission_waiting"],
      ["send_notifications", "schedules", "uni_plan_submission_confirmed"],
      ["send_notifications", "schedules", "uni_plan_submission_rejected"],
    ]);
    expect(consoleError.mock.calls.map(([prefix]) => prefix)).toEqual([
      "[notifications] send failed",
      "[notifications] send failed",
      "[notifications] send failed",
    ]);
  });

  it("isn't attempted by withdraw", async () => {
    await submissions.withdraw(fakeClient().client, 7);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
