import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  cycleCoveringDay,
  cycleFromForm,
  cycleLabel,
  cyclesNewestFirst,
  isCycleCoveringDay,
  matchingCycle,
  partitionCycles,
  validateCycleRange,
} from "@/lib/cycles";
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

describe("cycleFromForm / validateCycleRange", () => {
  it("accepts a multi-day Cycle and trims whitespace", () => {
    expect(cycleFromForm(form({ first_day: " 2026-12-01 ", last_day: "2026-12-28" }))).toEqual({
      first_day: "2026-12-01",
      last_day: "2026-12-28",
    });
  });

  it("allows a single-day Cycle where first_day equals last_day", () => {
    expect(validateCycleRange("2026-12-08", "2026-12-08")).toEqual({
      first_day: "2026-12-08",
      last_day: "2026-12-08",
    });
  });

  it("rejects a Cycle whose last day is before its first day", () => {
    expect(errorKey(() => cycleFromForm(form({ first_day: "2027-01-03", last_day: "2026-12-21" })))).toBe(
      "errors.cycleOrder",
    );
  });

  it("rejects missing, malformed, or impossible calendar days", () => {
    expect(errorKey(() => cycleFromForm(form({ first_day: "", last_day: "2026-12-21" })))).toBe("errors.invalidDays");
    expect(errorKey(() => cycleFromForm(form({ first_day: "2026-02-29", last_day: "2026-03-01" })))).toBe(
      "errors.invalidDays",
    );
    expect(errorKey(() => validateCycleRange("2026-12-1", "2026-12-10"))).toBe("errors.invalidDays");
  });
});

describe("cycleLabel", () => {
  const isoI18n = createI18n(localeSettings("en"), en);
  const dottedI18n = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);

  it("formats a single-day Cycle as a single localized date", () => {
    expect(cycleLabel(isoI18n, { firstDay: "2026-12-08", lastDay: "2026-12-08" })).toBe("2026-12-08");
    expect(cycleLabel(dottedI18n, { firstDay: "2026-12-08", lastDay: "2026-12-08" })).toBe("08.12.2026");
  });

  it("formats a multi-day Cycle as a localized date range", () => {
    expect(cycleLabel(isoI18n, { firstDay: "2026-12-01", lastDay: "2026-12-31" })).toBe("2026-12-01 – 2026-12-31");
    expect(cycleLabel(dottedI18n, { firstDay: "2026-12-01", lastDay: "2026-12-31" })).toBe("01.12.2026 – 31.12.2026");
  });
});

describe("isCycleCoveringDay / cycleCoveringDay", () => {
  const jan = { id: 1, firstDay: "2026-01-05", lastDay: "2026-01-31" };
  const feb = { id: 2, firstDay: "2026-02-02", lastDay: "2026-02-28" };
  const single = { id: 3, firstDay: "2026-03-05", lastDay: "2026-03-05" };

  it("treats firstDay and lastDay as inclusive boundaries", () => {
    expect(isCycleCoveringDay(jan, "2026-01-04")).toBe(false);
    expect(isCycleCoveringDay(jan, "2026-01-05")).toBe(true);
    expect(isCycleCoveringDay(jan, "2026-01-18")).toBe(true);
    expect(isCycleCoveringDay(jan, "2026-01-31")).toBe(true);
    expect(isCycleCoveringDay(jan, "2026-02-01")).toBe(false);
  });

  it("finds the Cycle covering a given day, including a single-day Cycle, and returns null in gaps", () => {
    const all = [jan, feb, single];
    expect(cycleCoveringDay(all, "2026-01-05")).toEqual(jan);
    expect(cycleCoveringDay(all, "2026-02-01")).toBeNull();
    expect(cycleCoveringDay(all, "2026-03-05")).toEqual(single);
    expect(cycleCoveringDay(all, "2026-03-06")).toBeNull();
  });
});

describe("partitionCycles", () => {
  const c = (id: number, firstDay: string, lastDay: string) => ({ id, firstDay, lastDay });

  it("splits Cycles into ascending current/upcoming and newest-first past relative to today", () => {
    const cycles = [
      c(4, "2026-12-15", "2027-01-10"),
      c(1, "2026-09-01", "2026-09-30"),
      c(3, "2026-11-20", "2026-11-24"),
      c(5, "2026-11-25", "2026-12-10"),
      c(2, "2026-10-05", "2026-11-19"),
    ];

    const { currentAndUpcoming, past } = partitionCycles(cycles, "2026-11-24");
    expect(currentAndUpcoming.map((x) => x.id)).toEqual([3, 5, 4]);
    expect(past.map((x) => x.id)).toEqual([2, 1]);
  });
});

describe("cyclesNewestFirst / matchingCycle", () => {
  const c1 = { id: 1, firstDay: "2026-10-01", lastDay: "2026-10-31" };
  const c2 = { id: 2, firstDay: "2026-11-01", lastDay: "2026-11-30" };
  const c3 = { id: 3, firstDay: "2026-12-05", lastDay: "2026-12-05" };

  it("sorts Cycles newest-first by firstDay without mutating the input array", () => {
    const input = [c1, c3, c2];
    expect(cyclesNewestFirst(input).map((x) => x.id)).toEqual([3, 2, 1]);
    expect(input.map((x) => x.id)).toEqual([1, 3, 2]);
  });

  it("matches an exact Cycle period and returns null for custom or off-by-one periods", () => {
    const all = [c1, c2, c3];
    expect(matchingCycle(all, { from: "2026-11-01", to: "2026-11-30" })).toEqual(c2);
    expect(matchingCycle(all, { from: "2026-12-05", to: "2026-12-05" })).toEqual(c3);
    expect(matchingCycle(all, { from: "2026-11-01", to: "2026-11-29" })).toBeNull();
    expect(matchingCycle(all, { from: "2026-11-02", to: "2026-11-30" })).toBeNull();
  });
});
