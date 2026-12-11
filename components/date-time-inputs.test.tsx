import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LocaleSettings } from "@/lib/i18n/config";
import { DateInput, DateTimeInput, TimeInput } from "@/components/date-time-inputs";

const locale = vi.hoisted(() => ({ settings: {} as Partial<LocaleSettings> }));

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(locale.settings) };
});

// Saturday 10 October 2026, 12:00 in the facility (Europe/Berlin).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-10T10:00:00Z"));
  locale.settings = {};
});
afterEach(() => vi.useRealTimers());

const submitted = (form: HTMLFormElement) => Object.fromEntries(new FormData(form));
const form = () => document.querySelector("form")!;
const day = (name: RegExp) => screen.getByRole("gridcell", { name });
// ui-sdk hears a reset a tick after the event, once the form has (or hasn't) gone through with it.
const reset = () =>
  act(async () => {
    form().reset();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

test("a date field is named by its aria-label or its <label>, and its button opens the calendar", () => {
  render(
    <>
      <DateInput aria-label="Publish date" />
      <label>
        From
        <DateInput name="from" />
      </label>
    </>,
  );

  expect(screen.getByRole("textbox", { name: "Publish date" }).getAttribute("placeholder")).toBe("DD.MM.YYYY");
  expect(screen.getByRole("textbox", { name: "From" })).toBeTruthy();
  for (const button of screen.getAllByRole("button", { name: "Open calendar" })) {
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-disabled")).toBeNull();
  }
});

test.each([
  { typed: "16.10.2026", value: "2026-10-16", shown: "16.10.2026", message: "" },
  { typed: "1.2.2026", value: "2026-02-01", shown: "01.02.2026", message: "" },
  { typed: "", value: "", shown: "", message: "" },
  { typed: "31.02.2026", value: "", shown: "31.02.2026", message: "Enter a date as DD.MM.YYYY." },
  { typed: "soon", value: "", shown: "soon", message: "Enter a date as DD.MM.YYYY." },
])("typing '$typed' in a date field submits '$value'", async ({ typed, value, shown, message }) => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Day" });

  if (typed) await user.type(field, typed);
  await user.tab();

  expect(submitted(form())).toEqual({ day: value });
  expect(field.value).toBe(shown);
  expect(field.validationMessage).toBe(message);
});

test("picking a day submits it as ISO, shows it in the locale's format, closes the calendar and returns focus to the field", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" defaultValue="2026-10-16" />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Day" });

  await user.click(screen.getByRole("button", { name: "Open calendar" }));

  const calendar = await screen.findByRole("dialog", { name: "Calendar" });
  expect(within(calendar).getByRole("heading", { name: "October 2026" })).toBeTruthy();
  expect(within(calendar).getByRole("grid", { name: "October 2026" })).toBeTruthy();
  expect(within(calendar).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  expect(document.activeElement).toBe(day(/^Friday, 16\.10\.2026$/));
  expect(day(/^Friday, 16\.10\.2026$/).getAttribute("aria-selected")).toBe("true");
  expect(day(/^Saturday, 10\.10\.2026, Today$/).getAttribute("aria-current")).toBe("date");

  await user.click(day(/^Tuesday, 20\.10\.2026$/));

  expect(screen.queryByRole("dialog", { name: "Calendar" })).toBeNull();
  expect(field.value).toBe("20.10.2026");
  expect(submitted(form())).toEqual({ day: "2026-10-20" });
  expect(document.activeElement).toBe(field);
});

test("Alt+ArrowDown opens the calendar, arrows and Enter pick, and Escape closes it back to the field", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" defaultValue="2026-10-16" />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Day" });

  field.focus();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  await screen.findByRole("dialog", { name: "Calendar" });
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Calendar" })).toBeNull();
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe("16.10.2026");

  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  await screen.findByRole("dialog", { name: "Calendar" });
  await user.keyboard("{ArrowRight}{ArrowDown}{Enter}");
  expect(submitted(form())).toEqual({ day: "2026-10-24" });
  expect(document.activeElement).toBe(field);
});

test("pressing the day already chosen closes the calendar and keeps the value", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" defaultValue="2026-10-16" />
    </form>,
  );

  await user.click(screen.getByRole("button", { name: "Open calendar" }));
  await user.click(await screen.findByRole("gridcell", { name: /^Friday, 16\.10\.2026$/ }));

  expect(screen.queryByRole("dialog", { name: "Calendar" })).toBeNull();
  expect(submitted(form())).toEqual({ day: "2026-10-16" });
});

test("Today picks the facility's day, and the calendar opens on today's month without a value", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" />
    </form>,
  );

  await user.click(screen.getByRole("button", { name: "Open calendar" }));
  const calendar = await screen.findByRole("dialog", { name: "Calendar" });
  expect(within(calendar).getByRole("heading", { name: "October 2026" })).toBeTruthy();
  await user.click(within(calendar).getByRole("button", { name: "Next month" }));
  expect(within(calendar).getByRole("heading", { name: "November 2026" })).toBeTruthy();
  await user.click(within(calendar).getByRole("button", { name: "Today" }));

  expect(submitted(form())).toEqual({ day: "2026-10-10" });
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Day" }));
});

test("days after max can't be picked, and Today is disabled when today is past it", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" defaultValue="2026-10-05" max="2026-10-08" />
    </form>,
  );

  await user.click(screen.getByRole("button", { name: "Open calendar" }));
  const calendar = await screen.findByRole("dialog", { name: "Calendar" });
  expect(day(/^Friday, 09\.10\.2026$/).getAttribute("aria-disabled")).toBe("true");
  expect(day(/^Thursday, 08\.10\.2026$/).getAttribute("aria-disabled")).toBeNull();
  expect(within(calendar).getByRole<HTMLButtonElement>("button", { name: "Today" }).disabled).toBe(true);

  await user.click(day(/^Friday, 09\.10\.2026$/));
  expect(submitted(form())).toEqual({ day: "2026-10-05" });
  await user.click(day(/^Thursday, 08\.10\.2026$/));
  expect(submitted(form())).toEqual({ day: "2026-10-08" });
});

test.each([
  { required: true, clear: false },
  { required: false, clear: true },
])("a date field with required=$required is required natively and offers Clear: $clear", async ({ required, clear }) => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" defaultValue="2026-10-16" required={required} />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Day" });
  expect(field.required).toBe(required);

  await user.click(screen.getByRole("button", { name: "Open calendar" }));
  const calendar = await screen.findByRole("dialog", { name: "Calendar" });
  expect(within(calendar).queryAllByRole("button", { name: "Clear" })).toHaveLength(clear ? 1 : 0);
  if (!clear) return;

  await user.click(within(calendar).getByRole("button", { name: "Clear" }));
  expect(submitted(form())).toEqual({ day: "" });
  expect(document.activeElement).toBe(field);
});

test("a required date field left empty blocks its form", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" required />
    </form>,
  );
  expect(form().checkValidity()).toBe(false);
  await user.type(screen.getByRole("textbox", { name: "Day" }), "16.10.2026");
  expect(form().checkValidity()).toBe(true);
});

test("a form reset restores the default date, and a cancelled reset keeps what was typed", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <DateInput name="day" aria-label="Day" defaultValue="2026-10-16" />
      <TimeInput name="time" aria-label="Time" defaultValue="08:30" />
    </form>,
  );
  const date = screen.getByRole<HTMLInputElement>("textbox", { name: "Day" });
  const time = screen.getByRole<HTMLInputElement>("textbox", { name: "Time" });
  await user.clear(date);
  await user.type(date, "1.11.2026");
  await user.clear(time);
  await user.type(time, "915");
  expect(submitted(form())).toEqual({ day: "2026-11-01", time: "09:15" });

  const cancel = (e: Event) => e.preventDefault();
  form().addEventListener("reset", cancel, { capture: true });
  await reset();
  expect(submitted(form())).toEqual({ day: "2026-11-01", time: "09:15" });

  form().removeEventListener("reset", cancel, { capture: true });
  await reset();
  expect(submitted(form())).toEqual({ day: "2026-10-16", time: "08:30" });
  expect(date.value).toBe("16.10.2026");
  expect(time.value).toBe("08:30");
});

test("a controlled date field follows its value and reports each change as ISO", async () => {
  const user = userEvent.setup();
  const onValue = vi.fn();
  const { rerender } = render(<DateInput aria-label="Day" value="2026-10-16" onValue={onValue} />);
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Day" });
  expect(onValue).toHaveBeenLastCalledWith("2026-10-16");

  rerender(<DateInput aria-label="Day" value="2026-10-17" onValue={onValue} />);
  expect(field.value).toBe("17.10.2026");

  await user.clear(field);
  expect(onValue).toHaveBeenLastCalledWith("");
  await user.type(field, "18.10.2026");
  expect(onValue).toHaveBeenLastCalledWith("2026-10-18");
  expect(document.querySelector("input[type=hidden]")).toBeNull();
});

test.each([
  { typed: "14:05", value: "14:05", shown: "14:05", message: "" },
  { typed: "830", value: "08:30", shown: "08:30", message: "" },
  { typed: "", value: "", shown: "", message: "" },
  { typed: "25:00", value: "", shown: "25:00", message: "Enter a time as HH:mm." },
])("typing '$typed' in a time field submits '$value'", async ({ typed, value, shown, message }) => {
  const user = userEvent.setup();
  render(
    <form>
      <TimeInput name="time" aria-label="Start" />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Start" });

  if (typed) await user.type(field, typed);
  await user.tab();

  expect(submitted(form())).toEqual({ time: value });
  expect(field.value).toBe(shown);
  expect(field.validationMessage).toBe(message);
});

test("picking an hour keeps the clock open on the minutes; picking a minute submits HH:mm, closes it and returns focus", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <TimeInput name="time" aria-label="Start" />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Start" });

  await user.click(screen.getByRole("button", { name: "Choose time" }));
  const clock = await screen.findByRole("dialog", { name: "Clock" });
  const hours = within(clock).getByRole("grid", { name: "Hour" });
  const minutes = within(clock).getByRole("grid", { name: "Minute" });
  expect(within(hours).getAllByRole("gridcell")).toHaveLength(24);
  expect(within(minutes).getAllByRole("gridcell").map((c) => c.textContent)).toEqual(
    ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"],
  );
  // Without a value the hour grid starts at the facility's hour.
  expect(document.activeElement).toBe(within(hours).getByRole("gridcell", { name: "12:00" }));

  await user.click(within(hours).getByRole("gridcell", { name: "14:00" }));
  expect(screen.getByRole("dialog", { name: "Clock" })).toBeTruthy();
  expect(submitted(form())).toEqual({ time: "14:00" });
  expect(within(hours).getByRole("gridcell", { name: "14:00" }).getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(within(minutes).getByRole("gridcell", { name: "14:00" }));

  await user.click(within(minutes).getByRole("gridcell", { name: "14:30" }));
  expect(screen.queryByRole("dialog", { name: "Clock" })).toBeNull();
  expect(field.value).toBe("14:30");
  expect(submitted(form())).toEqual({ time: "14:30" });
  expect(document.activeElement).toBe(field);
});

test("the clock works from the keyboard: one tab stop per grid, arrows move, Enter and Space choose", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <TimeInput name="time" aria-label="Start" defaultValue="08:15" />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Start" });

  field.focus();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  const clock = await screen.findByRole("dialog", { name: "Clock" });
  const cells = within(clock).getAllByRole("gridcell");
  expect(cells.filter((c) => c.tabIndex === 0).map((c) => c.getAttribute("aria-label"))).toEqual(["08:00", "08:15"]);
  const hours = within(within(clock).getByRole("grid", { name: "Hour" }));
  const minutes = within(within(clock).getByRole("grid", { name: "Minute" }));
  expect(document.activeElement).toBe(hours.getByRole("gridcell", { name: "08:00" }));

  // 08 → 09 → 15 (a row down), then Enter moves on to the minutes at :15.
  await user.keyboard("{ArrowRight}{ArrowDown}{Enter}");
  expect(submitted(form())).toEqual({ time: "15:15" });
  expect(document.activeElement).toBe(minutes.getByRole("gridcell", { name: "15:15" }));

  await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowDown}[Space]");
  expect(submitted(form())).toEqual({ time: "15:35" });
  expect(screen.queryByRole("dialog", { name: "Clock" })).toBeNull();
  expect(document.activeElement).toBe(field);
});

test("Now picks the facility's time and Clear empties an optional time field", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <TimeInput name="time" aria-label="Start" />
    </form>,
  );

  await user.click(screen.getByRole("button", { name: "Choose time" }));
  const clock = await screen.findByRole("dialog", { name: "Clock" });
  expect(within(clock).queryByRole("button", { name: "Clear" })).toBeNull();
  await user.click(within(clock).getByRole("button", { name: "Now" }));
  expect(submitted(form())).toEqual({ time: "12:00" });

  await user.click(screen.getByRole("button", { name: "Choose time" }));
  await user.click(within(await screen.findByRole("dialog", { name: "Clock" })).getByRole("button", { name: "Clear" }));
  expect(submitted(form())).toEqual({ time: "" });
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Start" }));
});

test("a 12-hour locale shows and reads its own clock and still submits 24-hour HH:mm", async () => {
  locale.settings = { timeFormat: "h:mm a", timePlaceholder: "h:mm AM" };
  const user = userEvent.setup();
  render(
    <form>
      <TimeInput name="time" aria-label="Start" defaultValue="14:30" />
    </form>,
  );
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Start" });
  expect(field.value).toBe("2:30 PM");
  expect(submitted(form())).toEqual({ time: "14:30" });

  await user.click(screen.getByRole("button", { name: "Choose time" }));
  const clock = await screen.findByRole("dialog", { name: "Clock" });
  const hours = within(within(clock).getByRole("grid", { name: "Hour" }));
  expect(hours.getByRole("gridcell", { name: "2:00 PM" }).textContent).toBe("2 PM");
  await user.click(hours.getByRole("gridcell", { name: "9:00 AM" }));
  await user.click(within(clock).getByRole("gridcell", { name: "9:05 AM" }));
  expect(field.value).toBe("9:05 AM");
  expect(submitted(form())).toEqual({ time: "09:05" });
});

test("the time field marks itself with openClassName while its clock is open", async () => {
  const user = userEvent.setup();
  render(<TimeInput aria-label="Start" className="house" fieldClassName="grow" openClassName="is-open" />);
  const field = screen.getByRole("textbox", { name: "Start" });
  expect(field.className).toContain("house");
  expect(field.parentElement!.className).toContain("grow");
  expect(field.className).not.toContain("is-open");

  await user.click(screen.getByRole("button", { name: "Choose time" }));
  expect(field.className).toContain("is-open");
});

test.each([
  { date: "16.10.2026", time: "14:05", value: "2026-10-16T14:05" },
  { date: "16.10.2026", time: "", value: "" },
  { date: "", time: "14:05", value: "" },
])("a date and time pair with '$date' and '$time' submits '$value'", async ({ date, time, value }) => {
  const user = userEvent.setup();
  render(
    <form>
      <DateTimeInput name="starts_at" aria-label="From" defaultValue="2026-10-01T08:00:00" required />
    </form>,
  );
  expect(submitted(form())).toEqual({ starts_at: "2026-10-01T08:00" });
  const dateField = screen.getByRole<HTMLInputElement>("textbox", { name: "From date" });
  const timeField = screen.getByRole<HTMLInputElement>("textbox", { name: "From time" });
  expect(dateField.required && timeField.required).toBe(true);

  await user.clear(dateField);
  if (date) await user.type(dateField, date);
  await user.clear(timeField);
  if (time) await user.type(timeField, time);

  expect(submitted(form())).toEqual({ starts_at: value });
});

test("the date field keeps its autofocus mark for the dialog that holds it", () => {
  render(<DateInput aria-label="Day" autoFocus />);
  expect(screen.getByRole("textbox", { name: "Day" }).hasAttribute("data-autofocus")).toBe(true);
  fireEvent.blur(screen.getByRole("textbox", { name: "Day" }));
});
