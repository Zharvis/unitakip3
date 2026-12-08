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

  it.each([
    [{ first_day: "2027-01-03", last_day: "2026-12-21" }, "errors.holidayPeriodOrder"],
    [{ first_day: "", last_day: "2026-12-21" }, "errors.invalidDays"],
    [{ first_day: "2026-02-30", last_day: "2026-03-01" }, "errors.invalidDays"],
    [{ first_day: "2026-12-21", last_day: "2026-13-01" }, "errors.invalidDays"],
  ])("rejects %j with %s", (fields, key) => {
    expect(errorKey(() => holidayPeriodFromForm(form(fields)))).toBe(key);
  });
});

describe("holidayModeFromRow", () => {
  const period = { period_id: 7, period_name: "Christmas", first_day: "2026-12-21", last_day: "2027-01-03" };
  const none = { period_id: null, period_name: null, first_day: null, last_day: null };
  const christmas = { id: 7, name: "Christmas", firstDay: "2026-12-21", lastDay: "2027-01-03" };

  it.each([
    [false, none, null],
    [true, none, { period: null, manual: true }],
    [false, period, { period: christmas, manual: false }],
    [true, period, { period: christmas, manual: true }],
  ])("with the switch %s and %j is %j", (manual, columns, mode) => {
    expect(holidayModeFromRow({ manual, ...columns })).toEqual(mode);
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

  const both = { period: christmas, manual: true };

  it.each([
    [null, "badge", null],
    [{ period: null, manual: true }, "badge", "Holiday mode is on"],
    [{ period: christmas, manual: false }, "badge", `Holiday mode: ${period}`],
    [both, "badge", `Holiday mode: ${period}, also switched on`],
    [both, "board", `Holiday mode (${period}, also switched on): uni plans paused`],
    [
      both,
      "note",
      `It’s the holidays (${period}) and Holiday mode is switched on: your uni plan is paused, so uni classes don’t show up.`,
    ],
  ] as const)("says %j on the %s as %j", (mode, place, text) => {
    expect(holidayModeText(i18n, mode, place)).toBe(text);
  });
});
