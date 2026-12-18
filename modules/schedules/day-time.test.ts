import { expect, test } from "vitest";
import { testI18n } from "@/test/i18n";
import { startsWhen, untilWhen } from "./day-time";

// 2026-12-18 14:30 in Berlin.
const now = "2026-12-18T13:30:00Z";

test.each([
  ["today", "2026-12-18T16:00:00Z", "Today 17:00", "until 17:00"],
  ["tomorrow", "2026-12-19T09:00:00Z", "Tomorrow 10:00", "until tomorrow 10:00"],
  ["tomorrow just after midnight", "2026-12-18T23:30:00Z", "Tomorrow 00:30", "until tomorrow 00:30"],
  ["later", "2026-12-21T16:00:00Z", "21/12/2026 17:00", "until 21/12/2026 17:00"],
])("a time %s reads relative to now", (_, iso, starts, until) => {
  const i18n = testI18n();
  expect([startsWhen(i18n, iso, now), untilWhen(i18n, iso, now)]).toEqual([starts, until]);
});
