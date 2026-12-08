import { describe, expect, test } from "vitest";
import { replaceRollCallDay, type ReplaceRollCallDayResult } from "./roll-call-date";

describe("replaceRollCallDay", () => {
  test.each<{
    name: string;
    currentStartedAt: string;
    targetDay: string;
    now: Date;
    expected: ReplaceRollCallDayResult;
  }>([
    {
      name: "moves to an earlier day in winter preserving Europe/Berlin HH:mm:ss",
      currentStartedAt: "2026-12-08T17:30:45.000Z", // 18:30:45 CET (+01:00)
      targetDay: "2026-12-01",
      now: new Date("2026-12-08T18:00:00.000Z"),
      expected: { ok: true, startedAt: "2026-12-01T17:30:45.000Z" },
    },
    {
      name: "moves from winter CET to summer CEST preserving facility-local wall-clock time",
      currentStartedAt: "2026-12-08T17:30:00.000Z", // 18:30 CET (+01:00)
      targetDay: "2026-07-15",
      now: new Date("2026-12-08T18:00:00.000Z"),
      expected: { ok: true, startedAt: "2026-07-15T16:30:00.000Z" }, // 18:30 CEST (+02:00)
    },
    {
      name: "moves from summer CEST to winter CET preserving facility-local wall-clock time",
      currentStartedAt: "2026-07-15T16:30:12.000Z", // 18:30:12 CEST (+02:00)
      targetDay: "2026-01-10",
      now: new Date("2026-07-15T18:00:00.000Z"),
      expected: { ok: true, startedAt: "2026-01-10T17:30:12.000Z" }, // 18:30:12 CET (+01:00)
    },
    {
      name: "allows targetDay equal to today in Europe/Berlin across UTC midnight",
      currentStartedAt: "2026-12-01T20:15:00.000Z", // 21:15 CET
      targetDay: "2026-12-09", // already 2026-12-09 00:30 in Europe/Berlin
      now: new Date("2026-12-08T23:30:00.000Z"),
      expected: { ok: true, startedAt: "2026-12-09T20:15:00.000Z" },
    },
    {
      name: "rejects targetDay in the future in Europe/Berlin",
      currentStartedAt: "2026-12-08T17:30:00.000Z",
      targetDay: "2026-12-09",
      now: new Date("2026-12-08T22:59:00.000Z"), // 23:59 on 2026-12-08 in Berlin
      expected: { ok: false, error: "future" },
    },
    {
      name: "rejects empty targetDay as invalid",
      currentStartedAt: "2026-12-08T17:30:00.000Z",
      targetDay: "",
      now: new Date("2026-12-08T18:00:00.000Z"),
      expected: { ok: false, error: "invalid" },
    },
    {
      name: "rejects impossible calendar date (2026-02-29) as invalid",
      currentStartedAt: "2026-12-08T17:30:00.000Z",
      targetDay: "2026-02-29",
      now: new Date("2026-12-08T18:00:00.000Z"),
      expected: { ok: false, error: "invalid" },
    },
    {
      name: "rejects out-of-range month (2026-13-01) as invalid",
      currentStartedAt: "2026-12-08T17:30:00.000Z",
      targetDay: "2026-13-01",
      now: new Date("2026-12-08T18:00:00.000Z"),
      expected: { ok: false, error: "invalid" },
    },
    {
      name: "rejects malformed currentStartedAt as invalid",
      currentStartedAt: "not-a-date",
      targetDay: "2026-12-01",
      now: new Date("2026-12-08T18:00:00.000Z"),
      expected: { ok: false, error: "invalid" },
    },
  ])("$name", ({ currentStartedAt, targetDay, now, expected }) => {
    expect(replaceRollCallDay(currentStartedAt, targetDay, now)).toEqual(expected);
  });
});
