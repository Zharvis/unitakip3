import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import { holidayModeFromRow, holidayPeriodFromForm } from "@/lib/holiday-period";

function errorKey(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    if (e instanceof UserError) return e.key;
    throw e;
  }
  throw new Error("expected a UserError");
}

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

describe("holidayPeriodFromForm", () => {
  it("reads the first and last day and a trimmed name", () => {
    expect(holidayPeriodFromForm(form({ first_day: "2026-12-21", last_day: "2027-01-03", name: "  Christmas  " }))).toEqual({
      first_day: "2026-12-21",
      last_day: "2027-01-03",
      name: "Christmas",
    });
  });

  it("allows a one-day period and no name", () => {
    expect(holidayPeriodFromForm(form({ first_day: "2026-12-08", last_day: "2026-12-08", name: " " }))).toEqual({
      first_day: "2026-12-08",
      last_day: "2026-12-08",
      name: null,
    });
  });

  it("rejects a period that ends before it starts", () => {
    expect(errorKey(() => holidayPeriodFromForm(form({ first_day: "2027-01-03", last_day: "2026-12-21" })))).toBe(
      "errors.holidayPeriodOrder",
    );
  });

  it("rejects a missing or impossible day", () => {
    expect(errorKey(() => holidayPeriodFromForm(form({ first_day: "", last_day: "2026-12-21" })))).toBe("errors.invalidDays");
    expect(errorKey(() => holidayPeriodFromForm(form({ first_day: "2026-02-30", last_day: "2026-03-01" })))).toBe(
      "errors.invalidDays",
    );
  });
});

describe("holidayModeFromRow", () => {
  const period = { period_id: 7, period_name: "Christmas", first_day: "2026-12-21", last_day: "2027-01-03" };
  const none = { period_id: null, period_name: null, first_day: null, last_day: null };

  it("is not in effect with the switch off and no period", () => {
    expect(holidayModeFromRow({ manual: false, ...none })).toBeNull();
  });

  it("is the manual switch when no period applies", () => {
    expect(holidayModeFromRow({ manual: true, ...none })).toEqual({ reason: "manual" });
  });

  it("names the period it falls in, also while the switch is on", () => {
    const expected = { reason: "period", period: { id: 7, name: "Christmas", firstDay: "2026-12-21", lastDay: "2027-01-03" } };
    expect(holidayModeFromRow({ manual: false, ...period })).toEqual(expected);
    expect(holidayModeFromRow({ manual: true, ...period })).toEqual(expected);
  });
});
