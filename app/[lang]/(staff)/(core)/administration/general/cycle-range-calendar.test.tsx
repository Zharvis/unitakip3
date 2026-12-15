import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { CycleRangeCalendar } from "./cycle-range-calendar";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const today = "2026-10-10";
const other = { id: 2, firstDay: "2026-10-20", lastDay: "2026-10-22" };
const own = { id: 1, firstDay: "2026-10-05", lastDay: "2026-10-09" };

const submitted = () => Object.fromEntries(new FormData(document.querySelector("form")!));
const day = (date: string) => document.querySelector<HTMLElement>(`[data-value="${date}"]`)!;
const announcement = () => document.querySelector('p[aria-live="polite"]')!.textContent;
const reset = () =>
  act(async () => {
    document.querySelector("form")!.reset();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

function setup(props: Partial<React.ComponentProps<typeof CycleRangeCalendar>> = {}) {
  render(
    <form>
      <CycleRangeCalendar cycles={[own, other]} today={today} {...props} />
    </form>,
  );
  return userEvent.setup();
}

test("it is a named calendar in the app's language that starts empty on today's month", () => {
  setup();

  expect(screen.getByRole("group", { name: "Cycle date range calendar" })).toBeTruthy();
  expect(screen.getByRole("grid", { name: "October 2026" }).getAttribute("aria-multiselectable")).toBe("true");
  expect(screen.getAllByRole("columnheader").map((th) => [th.textContent, th.getAttribute("aria-label")])[0]).toEqual(["Mon", "Monday"]);
  expect(screen.getByRole("button", { name: "Previous month" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Next month" })).toBeTruthy();
  expect(day("2026-10-10").getAttribute("aria-label")).toBe("Saturday, 10/10/2026, Today");
  expect(day("2026-10-10").getAttribute("aria-current")).toBe("date");
  // Each grid shows its own month only.
  expect(document.querySelector('[data-value="2026-09-30"]')).toBeNull();
  expect(screen.getByText("Pick first day")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  expect(submitted()).toEqual({ first_day: "", last_day: "" });
});

test.each([
  { picks: ["2026-10-12", "2026-10-16"], value: { first_day: "2026-10-12", last_day: "2026-10-16" }, summary: "12/10/2026 – 16/10/2026", days: "5 days" },
  { picks: ["2026-10-13", "2026-10-13"], value: { first_day: "2026-10-13", last_day: "2026-10-13" }, summary: "13/10/2026", days: "1 day" },
  // A day before the first one ends the range too, and becomes its first day.
  { picks: ["2026-10-16", "2026-10-12"], value: { first_day: "2026-10-12", last_day: "2026-10-16" }, summary: "12/10/2026 – 16/10/2026", days: "5 days" },
])("picking $picks submits $value", async ({ picks, value, summary, days }) => {
  const user = setup();

  await user.click(day(picks[0]));
  expect(submitted()).toEqual({ first_day: picks[0], last_day: "" });
  expect(announcement()).toContain("First day selected:");
  expect(day(picks[0]).getAttribute("aria-label")).toContain("selected first day");

  await user.click(day(picks[1]));
  expect(submitted()).toEqual(value);
  expect(screen.getByText(summary)).toBeTruthy();
  expect(screen.getByText(days)).toBeTruthy();
  expect(announcement()).toBe(`Selected cycle: ${summary}, ${days}.`);
});

test("the keyboard picks a range: arrows move, Enter starts and ends it", async () => {
  const user = setup();

  day("2026-10-10").focus();
  await user.keyboard("{ArrowRight}{ArrowRight}{Enter}{ArrowDown}{Enter}");

  expect(submitted()).toEqual({ first_day: "2026-10-12", last_day: "2026-10-19" });
});

test("another Cycle's days can't be picked, and a range can't cross them", async () => {
  const user = setup();

  expect(day("2026-10-21").getAttribute("aria-disabled")).toBe("true");
  expect(day("2026-10-21").getAttribute("aria-label")).toBe("Wednesday, 21/10/2026, already in another cycle");
  expect(day("2026-10-05").getAttribute("aria-disabled")).toBe("true");
  await user.click(day("2026-10-21"));
  expect(submitted()).toEqual({ first_day: "", last_day: "" });
  expect(announcement()).toBe("Wednesday, 21/10/2026 cannot be selected: already in another cycle.");

  await user.click(day("2026-10-14"));
  expect(day("2026-10-23").getAttribute("aria-disabled")).toBe("true");
  expect(day("2026-10-23").getAttribute("aria-label")).toBe("Friday, 23/10/2026, would cross another cycle");
  await user.click(day("2026-10-23"));
  expect(submitted()).toEqual({ first_day: "2026-10-14", last_day: "" });
  expect(announcement()).toBe("Friday, 23/10/2026 cannot be selected: would cross another cycle.");

  await user.click(day("2026-10-19"));
  expect(submitted()).toEqual({ first_day: "2026-10-14", last_day: "2026-10-19" });
});

test("editing a Cycle starts on its range, frees its own days, and Clear empties it", async () => {
  const user = setup({ cycle: own });

  expect(submitted()).toEqual({ first_day: "2026-10-05", last_day: "2026-10-09" });
  expect(day("2026-10-05").getAttribute("aria-disabled")).toBeNull();
  expect(day("2026-10-05").getAttribute("aria-label")).toBe("Monday, 05/10/2026, selected first day");
  expect(day("2026-10-07").getAttribute("aria-selected")).toBe("true");
  expect(day("2026-10-09").getAttribute("aria-label")).toBe("Friday, 09/10/2026, selected last day");
  expect(screen.getByText("05/10/2026 – 09/10/2026")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Clear" }));

  expect(submitted()).toEqual({ first_day: "", last_day: "" });
  expect(day("2026-10-07").getAttribute("aria-selected")).toBe("false");
  expect(announcement()).toBe("Date selection cleared.");
  expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
});

test("starting a new range hides the old one, and Escape brings it back", async () => {
  const user = setup({ cycle: own });

  await user.click(day("2026-10-12"));
  expect(submitted()).toEqual({ first_day: "2026-10-12", last_day: "" });
  expect(day("2026-10-07").getAttribute("aria-selected")).toBe("false");
  expect(screen.getByText("12/10/2026 – … (pick last day)")).toBeTruthy();

  await user.keyboard("{Escape}");
  expect(submitted()).toEqual({ first_day: "2026-10-05", last_day: "2026-10-09" });
  expect(day("2026-10-07").getAttribute("aria-selected")).toBe("true");
});

test("Clear drops a range in progress", async () => {
  const user = setup();

  await user.click(day("2026-10-12"));
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(submitted()).toEqual({ first_day: "", last_day: "" });

  await user.click(day("2026-10-14"));
  expect(submitted()).toEqual({ first_day: "2026-10-14", last_day: "" });
});

test("a form reset restores the Cycle's range and month, and a cancelled reset keeps the selection", async () => {
  const user = setup({ cycle: own });
  await user.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByRole("grid", { name: "November 2026" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Showing November 2026." })).toBeTruthy();
  await user.click(day("2026-11-03"));
  await user.click(day("2026-11-05"));
  expect(submitted()).toEqual({ first_day: "2026-11-03", last_day: "2026-11-05" });

  const cancel = (e: Event) => e.preventDefault();
  document.querySelector("form")!.addEventListener("reset", cancel, { capture: true });
  await reset();
  expect(submitted()).toEqual({ first_day: "2026-11-03", last_day: "2026-11-05" });

  document.querySelector("form")!.removeEventListener("reset", cancel, { capture: true });
  await reset();
  expect(submitted()).toEqual({ first_day: "2026-10-05", last_day: "2026-10-09" });
  expect(screen.getByRole("grid", { name: "October 2026" })).toBeTruthy();
});
