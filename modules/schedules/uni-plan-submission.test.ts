import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import * as submissions from "@/modules/schedules/uni-plan-submission";
import { MAX_REASON_LENGTH, MAX_SUBMISSION_ENTRIES } from "@/modules/schedules/uni-plan-submission";

type Call = { fn: string; args: Record<string, unknown> };
type Client = Parameters<typeof submissions.submit>[0];

/** A client whose rpc() records the call and fails with `code` (or succeeds with `data`). */
function fakeClient(result: { code?: string; data?: unknown } = {}) {
  const calls: Call[] = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return result.code
        ? { data: null, error: { code: result.code, message: `SQL error ${result.code}` } }
        : { data: result.data ?? null, error: null };
    },
  } as unknown as Client;
  return { client, calls };
}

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
