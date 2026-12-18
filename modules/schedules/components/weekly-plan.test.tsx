import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { TimeGrid, WeekView, type GridEntry } from "@/modules/schedules/components/weekly-plan";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const entry: GridEntry = { id: 4, weekday: 2, start_time: "08:00", end_time: "09:30", title: "Maths" };

test("an entry of an editable grid is a button that reports it, and its press isn't a press on free time", async () => {
  const user = userEvent.setup();
  const onEntryClick = vi.fn();
  const onSlotClick = vi.fn();
  render(<TimeGrid entries={[entry]} onEntryClick={onEntryClick} onSlotClick={onSlotClick} />);

  const block = screen.getByRole("button", { name: /Maths/ });
  expect(block.getAttribute("title")).toBe("08:00–09:30 Maths");
  await user.click(block);

  expect(onEntryClick).toHaveBeenCalledExactlyOnceWith(entry);
  expect(onSlotClick).not.toHaveBeenCalled();
});

test("a read-only grid shows its entries as text, not buttons", () => {
  render(<TimeGrid entries={[entry]} />);

  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Maths")).toBeTruthy();
});

describe("the read-only week on a phone", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // A Wednesday.
    vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  const entries: GridEntry[] = [
    { id: 1, weekday: 3, start_time: "08:00", end_time: "09:30", title: "Maths" },
    { id: 2, weekday: 5, start_time: "10:00", end_time: "12:00", title: "Physics" },
  ];

  test("shows one day at a time, today first, and switches days from the week strip", async () => {
    const user = userEvent.setup();
    const { container } = render(<WeekView entries={entries} />);
    const day = within(container.querySelector<HTMLElement>("[data-view=day]")!);

    expect(screen.getByRole("button", { name: "Wednesday" }).getAttribute("aria-pressed")).toBe("true");
    expect(day.getByText("Maths")).toBeTruthy();
    expect(day.queryByText("Physics")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Friday" }));

    expect(day.getByText("Physics")).toBeTruthy();
    expect(day.queryByText("Maths")).toBeNull();
  });
});
