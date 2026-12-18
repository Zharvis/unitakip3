import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  parsePlanEntries,
  parsePlanEntry,
  planEntriesFromForm,
  planEntriesFromJson,
  planEntryFromForm,
  planEntryFromRow,
  sameEntryOtherDays,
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

function form(fields: Record<string, string | readonly string[]>) {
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
    [{ weekday: 1, start_time: "08:00", end_time: "bad" }, "errors.invalidTimes"],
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

describe("plan entry forms", () => {
  it("add gives one entry per distinct ticked weekday", () => {
    const entries = planEntriesFromForm(
      form({ weekday: ["1", "3", "3", "9"], start_time: "08:00", end_time: "09:30", title: " Lab " }),
    );
    expect(entries).toEqual([
      { weekday: 1, start_time: "08:00", end_time: "09:30", title: "Lab" },
      { weekday: 3, start_time: "08:00", end_time: "09:30", title: "Lab" },
    ]);
  });

  it("edit gives exactly one entry", () => {
    expect(planEntryFromForm(form({ weekday: "7", start_time: "18:00", end_time: "19:00", title: "" }))).toEqual({
      weekday: 7,
      start_time: "18:00",
      end_time: "19:00",
      title: null,
    });
  });

  // add checks the times before the weekdays; edit checks the weekday first.
  it.each([
    ["add", planEntriesFromForm, { start_time: "08:00", end_time: "09:00" }, "errors.pickWeekday"],
    ["add", planEntriesFromForm, { start_time: "09:00", end_time: "08:00" }, "errors.endAfterStart"],
    ["edit", planEntryFromForm, { weekday: ["1", "2"], start_time: "08:00", end_time: "09:00" }, "errors.pickOneWeekday"],
    ["edit", planEntryFromForm, { start_time: "09:00", end_time: "08:00" }, "errors.pickWeekday"],
  ] as const)("%s form rejects %j with %s", (_, fn, fields, key) => {
    expect(errorKey(() => fn(form(fields)))).toBe(key);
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
    expect(parsePlanEntries(Array(7).fill(entry), { max: 7 })).toHaveLength(7);
    expect(errorKey(() => parsePlanEntries(Array(8).fill(entry), { max: 7 }))).toBe("errors.tooManyEntries");
  });
});

describe("planEntriesFromJson (submission)", () => {
  const entry = { weekday: 2, start_time: "10:00", end_time: "12:00", title: "Physics" };

  it.each([[[entry]], [[]]])("parses %j", (entries) => {
    expect(planEntriesFromJson(JSON.stringify(entries), { max: 10 })).toEqual(entries);
  });

  it.each(["not json", "{}"])("rejects %j as invalidPlan", (json) => {
    expect(errorKey(() => planEntriesFromJson(json, { max: 10 }))).toBe("errors.invalidPlan");
  });
});

describe("planEntryFromRow", () => {
  it("shortens database times to HH:mm and keeps other fields", () => {
    const row = { id: 4, weekday: 1, start_time: "08:00:00", end_time: "09:45:00", title: null, location: { name: "Gym" } };
    expect(planEntryFromRow(row)).toEqual({ ...row, start_time: "08:00", end_time: "09:45" });
  });
});

describe("sameEntryOtherDays", () => {
  const medicine = { id: 1, weekday: 1, start_time: "08:15", end_time: "13:15", title: "Medicine", location_id: 4 };
  const entries = [
    medicine,
    { ...medicine, id: 2, weekday: 2 },
    { ...medicine, id: 3, weekday: 4, title: " Medicine " },
    { ...medicine, id: 4, weekday: 3, end_time: "13:00" },
    { ...medicine, id: 5, weekday: 5, title: "Physics" },
    { ...medicine, id: 6, weekday: 6, location_id: 7 },
    { ...medicine, id: 7, weekday: 1, start_time: "15:00", end_time: "16:00" },
  ];

  it("finds the entries with the same times, title and location on other weekdays, in week order", () => {
    expect(sameEntryOtherDays(medicine, entries).map((e) => e.id)).toEqual([2, 3]);
  });

  it("treats an empty title like no title", () => {
    const untitled = [
      { id: 1, weekday: 1, start_time: "08:00", end_time: "09:00", title: null },
      { id: 2, weekday: 3, start_time: "08:00", end_time: "09:00", title: "" },
    ];
    expect(sameEntryOtherDays(untitled[0], untitled).map((e) => e.id)).toEqual([2]);
  });
});
