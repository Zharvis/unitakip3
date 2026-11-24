import { expect, test } from "vitest";
import { dayParam, firstParam } from "./search-params";
import { nextDayKey } from "./time";

test("a param given twice reads as its first value", () => {
  expect(firstParam(["3", "4"])).toBe("3");
  expect(firstParam("3")).toBe("3");
  expect(firstParam(undefined)).toBeUndefined();
});

test("a day param is a real YYYY-MM-DD day, or null", () => {
  expect(dayParam(["2026-02-28", "x"])).toBe("2026-02-28");
  expect(dayParam("2026-02-30")).toBeNull();
  expect(dayParam("28.02.2026")).toBeNull();
  expect(dayParam(undefined)).toBeNull();
});

test("the next day crosses months and years", () => {
  expect(nextDayKey("2026-02-28")).toBe("2026-03-01");
  expect(nextDayKey("2026-12-31")).toBe("2027-01-01");
});
