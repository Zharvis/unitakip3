import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DateField, DateTimeField, TimeField } from "@/components/date-time-inputs";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n({ code: "de", intlLocale: "de" }) };
});

// Saturday 10 October 2026, 12:00 in the facility (Europe/Berlin).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-10T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const form = () => document.querySelector("form")!;
const submitted = () => Object.fromEntries(new FormData(form()));
const segment = (group: string, unit: string) =>
  screen.getByRole("group", { name: group }).querySelector<HTMLInputElement>(`[data-type="${unit}"]`)!;
// ui-sdk hears a reset a tick after the event.
const reset = () =>
  act(async () => {
    form().reset();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

test("a date field is named by its aria-label, and its translated button opens the calendar", async () => {
  const user = userEvent.setup();
  render(<DateField aria-label="Publish date" />);

  const trigger = screen.getByRole("button", { name: "Open calendar" });
  expect(screen.getByRole("textbox", { name: "Publish date" })).toBeTruthy();
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");

  await user.click(trigger);
  expect(screen.getByRole("dialog", { name: "Calendar" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Previous month" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Today" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Clear" })).toBeTruthy();
});

test("typing a date in the page's language submits it as ISO", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateField name="day" aria-label="Day" />
    </form>,
  );
  await user.type(screen.getByRole("textbox", { name: "Day" }), "16.10.2026{Enter}");
  expect(submitted()).toEqual({ day: "2026-10-16" });
});

test("Today picks the facility's today, and a required field offers no Clear", async () => {
  const user = userEvent.setup();
  const onValueChange = vi.fn();
  render(
    <form>
      <DateField name="day" aria-label="Day" required onValueChange={onValueChange} />
    </form>,
  );
  await user.click(screen.getByRole("button", { name: "Open calendar" }));
  expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Today" }));
  expect(onValueChange).toHaveBeenLastCalledWith("2026-10-10");
  expect(submitted()).toEqual({ day: "2026-10-10" });
});

test("a date past max keeps its form from submitting", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateField name="day" aria-label="Day" max="2026-10-08" />
    </form>,
  );
  await user.type(screen.getByRole("textbox", { name: "Day" }), "09.10.2026{Enter}");
  expect(form().checkValidity()).toBe(false);
});

test("an empty default is no value, and a form reset restores the default", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateField name="from" aria-label="From" defaultValue="" />
      <DateField name="to" aria-label="To" defaultValue="2026-10-16" />
    </form>,
  );
  expect(submitted()).toEqual({ from: "", to: "2026-10-16" });
  const to = screen.getByRole("textbox", { name: "To" });
  await user.clear(to);
  await user.type(to, "01.11.2026{Enter}");
  expect(submitted().to).toBe("2026-11-01");
  await reset();
  expect(submitted().to).toBe("2026-10-16");
});

test("a time field submits a 24-hour time under its name", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <TimeField name="time" aria-label="Start" defaultValue="" required />
    </form>,
  );
  expect(form().checkValidity()).toBe(false);
  await user.click(segment("Start", "hour"));
  await user.keyboard("0915");
  expect(submitted()).toEqual({ time: "09:15" });
});

test.each([
  { clearDate: false, value: "2026-10-01T09:15" },
  { clearDate: true, value: "" },
])("a date and time pair submits '$value'", async ({ clearDate, value }) => {
  const user = userEvent.setup();
  render(
    <form>
      <DateTimeField name="starts_at" aria-label="From" defaultValue="2026-10-01T08:00:00" required />
    </form>,
  );
  expect(submitted()).toEqual({ starts_at: "2026-10-01T08:00" });

  await user.click(segment("From time", "hour"));
  await user.keyboard("0915");
  if (clearDate) {
    await user.clear(screen.getByRole("textbox", { name: "From date" }));
    await user.tab();
  }
  expect(submitted()).toEqual({ starts_at: value });
});

test("the date field keeps its autofocus mark for the dialog that holds it", () => {
  render(<DateField aria-label="Day" autoFocus />);
  expect(screen.getByRole("textbox", { name: "Day" }).hasAttribute("data-autofocus")).toBe(true);
});
