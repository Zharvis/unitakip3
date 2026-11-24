import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import { currentAndUpcoming, holidayModeFromRow, holidayModeText, holidayPeriodFromForm } from "@/modules/schedules/holiday-period";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import en from "@/locales/en/messages.json";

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
    expect(holidayModeFromRow({ manual: true, ...none })).toEqual({ period: null, manual: true });
  });

  it("names the period it falls in, and whether the switch is on too", () => {
    const christmas = { id: 7, name: "Christmas", firstDay: "2026-12-21", lastDay: "2027-01-03" };
    expect(holidayModeFromRow({ manual: false, ...period })).toEqual({ period: christmas, manual: false });
    expect(holidayModeFromRow({ manual: true, ...period })).toEqual({ period: christmas, manual: true });
  });
});

describe("currentAndUpcoming", () => {
  const p = (id: number, firstDay: string, lastDay: string) => ({ id, firstDay, lastDay, name: null });

  it("keeps the periods in effect today and those still to come, in order, and drops past ones", () => {
    const periods = [
      p(1, "2026-10-01", "2026-10-05"),
      p(2, "2026-11-20", "2026-11-24"),
      p(3, "2026-11-24", "2026-11-30"),
      p(4, "2026-12-21", "2027-01-03"),
      p(5, "2026-11-01", "2026-11-23"),
    ];
    expect(currentAndUpcoming(periods, "2026-11-24").map((x) => x.id)).toEqual([2, 3, 4]);
  });
});

describe("holidayModeText", () => {
  const i18n = createI18n(localeSettings("en"), en);
  const christmas = { id: 7, name: "Christmas", firstDay: "2026-12-21", lastDay: "2026-12-21" };
  const period = "Christmas, 2026-12-21";

  it("says nothing while Holiday mode isn't in effect", () => {
    expect(holidayModeText(i18n, null, "badge")).toBeNull();
  });

  it("names the switch, the period, or both", () => {
    expect(holidayModeText(i18n, { period: null, manual: true }, "badge")).toBe("Holiday mode is on");
    expect(holidayModeText(i18n, { period: christmas, manual: false }, "badge")).toBe(`Holiday mode: ${period}`);
    expect(holidayModeText(i18n, { period: christmas, manual: true }, "badge")).toBe(
      `Holiday mode: ${period}, also switched on`,
    );
  });

  it("has a board and a My week wording for both at once", () => {
    const both = { period: christmas, manual: true };
    expect(holidayModeText(i18n, both, "board")).toBe(`Holiday mode (${period}, also switched on): uni plans paused`);
    expect(holidayModeText(i18n, both, "note")).toBe(
      `It’s the holidays (${period}) and Holiday mode is switched on: your uni plan is paused, so uni classes don’t show up.`,
    );
  });
});
