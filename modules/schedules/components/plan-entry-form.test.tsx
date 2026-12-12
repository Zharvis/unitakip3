import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import {
  DayChips,
  DayPresets,
  LengthChips,
  LocationChoice,
  TimeStepper,
  type EntryForm,
} from "@/modules/schedules/components/plan-entry-form";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

function entryForm(over: Partial<EntryForm> = {}) {
  const form = {
    editing: false,
    days: [1, 3],
    setDays: vi.fn(),
    start: "08:00",
    end: "09:00",
    length: 60,
    rev: { start: 0, end: 0 },
    typeStart: vi.fn(),
    typeEnd: vi.fn(),
    nudgeStart: vi.fn(),
    nudgeEnd: vi.fn(),
    setLength: vi.fn(),
    locationId: 2,
    setLocationId: vi.fn(),
    ...over,
  };
  return form as typeof form & EntryForm;
}

const pressed = (group: HTMLElement) =>
  within(group)
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.textContent);

test.each<[string, Partial<EntryForm>, string, string, number[] | null]>([
  ["a new entry adds a pressed day, in week order", { editing: false, days: [3] }, "Days", "Mon", [1, 3]],
  ["a new entry drops a day pressed again", { editing: false, days: [1, 3] }, "Days", "Wed", [1]],
  ["an existing entry moves to the pressed day", { editing: true, days: [3] }, "Day", "Fri", [5]],
  ["an existing entry keeps its own day", { editing: true, days: [3] }, "Day", "Wed", null],
])("day chips: %s", async (_, over, group, press, days) => {
  const user = userEvent.setup();
  const form = entryForm(over);
  render(<DayChips form={form} />);

  const chips = screen.getByRole("group", { name: group });
  expect(within(chips).getAllByRole("button").length).toBe(7);
  await user.click(within(chips).getByRole("button", { name: press }));

  if (days) expect(form.setDays).toHaveBeenCalledExactlyOnceWith(days);
  else expect(form.setDays).not.toHaveBeenCalled();
});

test("day chips show the entry's days as pressed", () => {
  render(<DayChips form={entryForm({ days: [1, 3] })} />);
  expect(pressed(screen.getByRole("group", { name: "Days" }))).toEqual(["Mon", "Wed"]);
});

test.each<[string, number[], number[]]>([
  ["Weekdays", [1, 2, 3, 4, 5], [1, 2, 3, 4, 5]],
  ["Every day", [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6, 7]],
])("the %s preset sets its days, and is pressed only while they are the entry's", async (name, days, set) => {
  const user = userEvent.setup();
  const form = entryForm({ days });
  render(<DayPresets form={form} />);

  const preset = screen.getByRole("button", { name });
  expect(preset.getAttribute("aria-pressed")).toBe(String(days.length === set.length));
  await user.click(preset);

  expect(form.setDays).toHaveBeenCalledExactlyOnceWith(set);
});

test("an existing entry has no day presets", () => {
  render(<DayPresets form={entryForm({ editing: true })} />);
  expect(screen.queryByRole("button")).toBeNull();
});

test.each<[number, string[], string, number | null]>([
  [60, ["1 hr"], "2 hr", 120],
  [60, ["1 hr"], "1 hr", null],
  [50, [], "45 min", 45],
])("length chips for a %i-minute entry", async (length, shown, press, set) => {
  const user = userEvent.setup();
  const form = entryForm({ length });
  render(<LengthChips form={form} />);

  const chips = screen.getByRole("group", { name: "Length" });
  expect(pressed(chips)).toEqual(shown);
  await user.click(within(chips).getByRole("button", { name: press }));

  if (set === null) expect(form.setLength).not.toHaveBeenCalled();
  else expect(form.setLength).toHaveBeenCalledExactlyOnceWith(set);
});

test("the location choice shows the entry's location and picks another; the picked one stays", async () => {
  const user = userEvent.setup();
  const form = entryForm({ locationId: 2 });
  const locations = [
    { id: 1, name: "Gym", color: null },
    { id: 2, name: "Hall", color: "#336699" },
  ];
  render(<LocationChoice form={form} locations={locations} />);

  const choice = screen.getByRole("group", { name: "Location" });
  expect(pressed(choice)).toEqual(["Hall"]);

  await user.click(within(choice).getByRole("button", { name: "Hall" }));
  expect(form.setLocationId).not.toHaveBeenCalled();
  await user.click(within(choice).getByRole("button", { name: "Gym" }));
  expect(form.setLocationId).toHaveBeenCalledExactlyOnceWith(1);
});

test.each<["start" | "end", string, "nudgeStart" | "nudgeEnd"]>([
  ["start", "From", "nudgeStart"],
  ["end", "To", "nudgeEnd"],
])("the %s stepper names its field and steps it earlier and later", async (which, name, nudge) => {
  const user = userEvent.setup();
  const step = vi.fn();
  render(<TimeStepper form={entryForm({ [nudge]: step })} which={which} />);

  const segments = within(screen.getByRole("group", { name })).getAllByRole<HTMLInputElement>("spinbutton");
  expect(segments.map((s) => s.value)).toEqual([which === "start" ? "08" : "09", "00"]);
  await user.click(screen.getByRole("button", { name: "15 minutes earlier" }));
  await user.click(screen.getByRole("button", { name: "15 minutes later" }));

  expect(step.mock.calls).toEqual([[-1], [1]]);
});
