import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  parsePlanEntries,
  parsePlanEntry,
  planEntriesFromForm,
  planEntriesFromJson,
  planEntryFromForm,
  planEntryFromRow,
} from "@/modules/schedules/plan-entry";

/** The message key of the UserError that `fn` throws. */
function errorKey(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    if (e instanceof UserError) return e.key;
    throw e;
  }
  throw new Error("expected a UserError");
}

function form(fields: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
}

describe("parsePlanEntry", () => {
  it("accepts a valid entry, normalising times and title", () => {
    expect(parsePlanEntry({ weekday: 3, start_time: "9:05", end_time: "1030", title: "  Maths  " })).toEqual({
      weekday: 3,
      start_time: "09:05",
      end_time: "10:30",
      title: "Maths",
    });
  });

  it("turns a blank or missing title into null", () => {
    expect(parsePlanEntry({ weekday: 1, start_time: "08:00", end_time: "09:00", title: "   " }).title).toBeNull();
    expect(parsePlanEntry({ weekday: 1, start_time: "08:00", end_time: "09:00" }).title).toBeNull();
  });

  it.each([
    [null, "errors.invalidPlan"],
    ["x", "errors.invalidPlan"],
    [{ weekday: 0, start_time: "08:00", end_time: "09:00" }, "errors.pickWeekday"],
    [{ weekday: 8, start_time: "08:00", end_time: "09:00" }, "errors.pickWeekday"],
    [{ weekday: "1", start_time: "08:00", end_time: "09:00" }, "errors.pickWeekday"],
    [{ weekday: 1.5, start_time: "08:00", end_time: "09:00" }, "errors.pickWeekday"],
    [{ weekday: 1, start_time: "25:00", end_time: "26:00" }, "errors.invalidTimes"],
    [{ weekday: 1, start_time: 800, end_time: "09:00" }, "errors.invalidTimes"],
    [{ weekday: 1, start_time: "09:00", end_time: "09:00" }, "errors.endAfterStart"],
    [{ weekday: 1, start_time: "10:00", end_time: "09:00" }, "errors.endAfterStart"],
    [{ weekday: 1, start_time: "08:00", end_time: "09:00", title: 5 }, "errors.invalidPlan"],
  ])("rejects %j with %s", (raw, key) => {
    expect(errorKey(() => parsePlanEntry(raw))).toBe(key);
  });

  it("checks the weekday before the times", () => {
    expect(errorKey(() => parsePlanEntry({ weekday: 9, start_time: "bad", end_time: "bad" }))).toBe("errors.pickWeekday");
  });
});

describe("planEntriesFromForm (add)", () => {
  it("gives one entry per distinct ticked weekday", () => {
    const entries = planEntriesFromForm(
      form({ weekday: ["1", "3", "3", "9"], start_time: "08:00", end_time: "09:30", title: " Lab " }),
    );
    expect(entries).toEqual([
      { weekday: 1, start_time: "08:00", end_time: "09:30", title: "Lab" },
      { weekday: 3, start_time: "08:00", end_time: "09:30", title: "Lab" },
    ]);
  });

  it("needs at least one weekday", () => {
    expect(errorKey(() => planEntriesFromForm(form({ start_time: "08:00", end_time: "09:00" })))).toBe("errors.pickWeekday");
  });

  it("checks the times before the weekdays", () => {
    expect(errorKey(() => planEntriesFromForm(form({ start_time: "09:00", end_time: "08:00" })))).toBe("errors.endAfterStart");
  });

  it("rejects missing times", () => {
    expect(errorKey(() => planEntriesFromForm(form({ weekday: "1", start_time: "", end_time: "09:00" })))).toBe(
      "errors.invalidTimes",
    );
  });
});

describe("planEntryFromForm (edit)", () => {
  it("gives exactly one entry", () => {
    expect(planEntryFromForm(form({ weekday: "7", start_time: "18:00", end_time: "19:00", title: "" }))).toEqual({
      weekday: 7,
      start_time: "18:00",
      end_time: "19:00",
      title: null,
    });
  });

  it("rejects more than one weekday", () => {
    expect(errorKey(() => planEntryFromForm(form({ weekday: ["1", "2"], start_time: "08:00", end_time: "09:00" })))).toBe(
      "errors.pickOneWeekday",
    );
  });

  it("checks the weekday before the times", () => {
    expect(errorKey(() => planEntryFromForm(form({ start_time: "09:00", end_time: "08:00" })))).toBe("errors.pickWeekday");
  });
});

describe("parsePlanEntries (Server Action arguments)", () => {
  const entry = { weekday: 4, start_time: "14:00", end_time: "15:00", title: null };

  it("validates every entry", () => {
    expect(parsePlanEntries([entry, { ...entry, weekday: 5 }], { max: 7 })).toHaveLength(2);
    expect(errorKey(() => parsePlanEntries([entry, { ...entry, start_time: "nope" }], { max: 7 }))).toBe(
      "errors.invalidTimes",
    );
  });

  it.each([null, entry, "[]"])("rejects a non-array %j", (raw) => {
    expect(errorKey(() => parsePlanEntries(raw, { max: 7 }))).toBe("errors.invalidPlan");
  });

  it("enforces the limit", () => {
    expect(errorKey(() => parsePlanEntries(Array(8).fill(entry), { max: 7 }))).toBe("errors.tooManyEntries");
  });
});

describe("planEntriesFromJson (submission)", () => {
  const entry = { weekday: 2, start_time: "10:00", end_time: "12:00", title: "Physics" };

  it("parses an array of entries", () => {
    expect(planEntriesFromJson(JSON.stringify([entry]), { max: 10 })).toEqual([entry]);
  });

  it("accepts an empty plan", () => {
    expect(planEntriesFromJson("[]", { max: 10 })).toEqual([]);
  });

  it.each(["", "not json", "{}", '"x"'])("rejects %j as invalidPlan", (json) => {
    expect(errorKey(() => planEntriesFromJson(json, { max: 10 }))).toBe("errors.invalidPlan");
  });

  it("enforces the limit", () => {
    const json = JSON.stringify([entry, entry, entry]);
    expect(planEntriesFromJson(json, { max: 3 })).toHaveLength(3);
    expect(errorKey(() => planEntriesFromJson(json, { max: 2 }))).toBe("errors.tooManyEntries");
  });

  it("rejects an invalid entry", () => {
    expect(errorKey(() => planEntriesFromJson(JSON.stringify([entry, { ...entry, end_time: "09:00" }]), { max: 10 }))).toBe(
      "errors.endAfterStart",
    );
  });
});

describe("planEntryFromRow", () => {
  it("shortens database times to HH:mm and keeps other fields", () => {
    const row = { id: 4, weekday: 1, start_time: "08:00:00", end_time: "09:45:00", title: null, location: { name: "Gym" } };
    expect(planEntryFromRow(row)).toEqual({ ...row, start_time: "08:00", end_time: "09:45" });
  });

  it("leaves HH:mm times as they are", () => {
    const row = { weekday: 1, start_time: "08:00", end_time: "09:45", title: null };
    expect(planEntryFromRow(row)).toEqual(row);
  });
});
