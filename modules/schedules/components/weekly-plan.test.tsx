import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { TimeGrid, type GridEntry } from "@/modules/schedules/components/weekly-plan";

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
