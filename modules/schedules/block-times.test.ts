import { describe, expect, test } from "vitest";
import { localToDate } from "@/lib/time";
import { testI18n } from "@/test/i18n";
import { blockEnd, blockTimes, isFreeDay, restOfToday } from "./block-times";
import type { Block } from "./block";

const at = (local: string) => localToDate(local).toISOString();
const i18n = testI18n();
const block = (source: Block["source"], label = "Facility"): Block => ({
  source,
  label,
  detail: null,
  place: null,
  color: null,
  oneOff: false,
  club: false,
});
const timed = (start: string, end: string, b = block("default")) => ({ block: b, startsAt: at(start), endsAt: at(end) });

describe("blockTimes", () => {
  test.each([
    ["a whole day", "2026-12-18T00:00", "2026-12-19T00:00", {}, "All day"],
    ["a whole day across a clock change", "2026-10-25T00:00", "2026-10-26T00:00", {}, "All day"],
    ["a block running to midnight", "2026-12-18T18:00", "2026-12-19T00:00", {}, "18:00–24:00"],
    ["a block running to midnight, 12-hour clock", "2026-12-18T18:00", "2026-12-19T00:00", { timeFormat: "h:mm a" }, "6:00 PM–12:00 AM"],
    ["a block from midnight", "2026-12-18T00:00", "2026-12-18T08:00", {}, "00:00–08:00"],
    ["a block within the day", "2026-12-18T08:00", "2026-12-18T09:30", {}, "08:00–09:30"],
  ])("%s", (_, start, end, settings, expected) => {
    expect(blockTimes(testI18n(settings), { startsAt: at(start), endsAt: at(end) })).toBe(expected);
  });
});

describe("blockEnd", () => {
  test.each([
    ["the midnight after the day", "2026-12-18T15:00", "2026-12-19T00:00", "24:00"],
    ["a later midnight", "2026-12-18T15:00", "2026-12-20T00:00", "00:00"],
    ["a time in the day", "2026-12-18T15:00", "2026-12-18T17:30", "17:30"],
  ])("%s", (_, from, end, expected) => {
    expect(blockEnd(i18n.f, at(end), at(from))).toBe(expected);
  });
});

describe("isFreeDay", () => {
  test.each([
    ["nothing at all", [], true],
    ["the Facility the whole day", [timed("2026-12-19T00:00", "2026-12-20T00:00")], true],
    ["a Group block the whole day", [timed("2026-12-19T00:00", "2026-12-20T00:00", block("group", "Football"))], false],
    [
      "something planned",
      [timed("2026-12-19T00:00", "2026-12-19T08:00"), timed("2026-12-19T08:00", "2026-12-19T10:00", block("uni_plan", "Uni"))],
      false,
    ],
  ])("%s", (_, blocks, expected) => {
    expect(isFreeDay(blocks)).toBe(expected);
  });
});

describe("restOfToday", () => {
  const now = new Date(at("2026-12-18T15:00"));
  const morning = timed("2026-12-18T08:00", "2026-12-18T12:00", block("uni_plan", "Uni"));
  const afternoon = timed("2026-12-18T12:00", "2026-12-18T18:00");
  const evening = timed("2026-12-18T18:00", "2026-12-19T00:00", block("group", "Football"));

  test.each([
    ["drops what has ended", [morning, afternoon, evening], [afternoon, evening]],
    ["is empty when only the current Block is left, as now already shows it", [morning, afternoon], []],
    ["is empty when nothing is left", [morning], []],
  ])("%s", (_, day, expected) => {
    expect(restOfToday(day, now)).toEqual(expected);
  });
});
