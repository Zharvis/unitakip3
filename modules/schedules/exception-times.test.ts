import { describe, expect, test } from "vitest";
import { defaultExceptionTimes } from "@/modules/schedules/exception-times";

// The board's "Add exception" starts at the shown instant rounded down to the quarter hour and
// ends one hour later, both as facility-local (Berlin) "YYYY-MM-DDTHH:mm".
describe("default exception times from the board's shown instant", () => {
  test("rounds the start down to the quarter hour and ends one hour later", () => {
    // 09:37:42 in Berlin (winter, UTC+1).
    expect(defaultExceptionTimes("2026-11-23T08:37:42.123Z")).toEqual({
      startsAt: "2026-11-23T09:30",
      endsAt: "2026-11-23T10:30",
    });
  });

  test("keeps an instant already on the quarter hour", () => {
    expect(defaultExceptionTimes("2026-11-23T13:45:00Z")).toEqual({
      startsAt: "2026-11-23T14:45",
      endsAt: "2026-11-23T15:45",
    });
  });

  test("an end past midnight falls on the next day", () => {
    expect(defaultExceptionTimes("2026-11-23T22:20:00Z")).toEqual({
      startsAt: "2026-11-23T23:15",
      endsAt: "2026-11-24T00:15",
    });
  });

  test("one hour later is one real hour across the spring clock change", () => {
    // 01:50 CET on 29 March 2026; clocks jump from 02:00 to 03:00.
    expect(defaultExceptionTimes("2026-03-29T00:50:00Z")).toEqual({
      startsAt: "2026-03-29T01:45",
      endsAt: "2026-03-29T03:45",
    });
  });
});
