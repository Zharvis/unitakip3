import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { PeriodFilters } from "./period-filters";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const cycles = [
  { id: 1, firstDay: "2026-09-01", lastDay: "2026-10-31" },
  { id: 2, firstDay: "2026-11-01", lastDay: "2026-12-31" },
];
const titles = [
  { id: 10, name: "Morning", retiredAt: null },
  { id: 11, name: "Old", retiredAt: "2026-01-01T00:00:00Z" },
];

function setup(props: Partial<React.ComponentProps<typeof PeriodFilters>> = {}) {
  const onChange = vi.fn();
  render(
    <PeriodFilters period={{ from: "2026-11-01", to: "2026-12-31" }} titleId={null} titles={titles} cycles={cycles} onChange={onChange} {...props} />,
  );
  // The day fields report their value as they mount; the callers drop what changes nothing.
  onChange.mockClear();
  return { user: userEvent.setup(), onChange };
}

test("every field is named and shows the current filters", () => {
  setup({ titleId: 11 });

  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "From" }).value).toBe("01/11/2026");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "To" }).value).toBe("31/12/2026");
  expect(screen.getByRole("combobox", { name: "Cycle" }).textContent).toContain("01/11/2026");
  expect(screen.getByRole("combobox", { name: "Roll call title" }).textContent).toBe("Old (retired)");
});

test("a period that is no Cycle shows Custom, which is not a choice", async () => {
  const { user } = setup({ period: { from: "2026-11-02", to: "2026-11-03" } });
  const cycle = screen.getByRole("combobox", { name: "Cycle" });
  expect(cycle.textContent).toBe("Custom");

  await user.click(cycle);

  expect(await screen.findAllByRole("option")).toHaveLength(2);
});

test("there is no Cycle select without Cycles", () => {
  setup({ cycles: [] });

  expect(screen.queryByRole("combobox", { name: "Cycle" })).toBeNull();
});

test("picking a Cycle reports its period", async () => {
  const { user, onChange } = setup();

  await user.click(screen.getByRole("combobox", { name: "Cycle" }));
  await user.click((await screen.findAllByRole("option"))[1]);

  expect(onChange).toHaveBeenCalledExactlyOnceWith({ period: { from: "2026-09-01", to: "2026-10-31" } });
});

test.each([
  { from: null, pick: "Morning", titleId: 10 },
  { from: 10, pick: "All titles", titleId: null },
])("picking $pick reports title $titleId", async ({ from, pick, titleId }) => {
  const { user, onChange } = setup({ titleId: from });

  await user.click(screen.getByRole("combobox", { name: "Roll call title" }));
  await user.click(await screen.findByRole("option", { name: pick }));

  expect(onChange).toHaveBeenCalledExactlyOnceWith({ titleId });
});

test("a day field reports a whole day only", async () => {
  const { user, onChange } = setup();
  const from = screen.getByRole("textbox", { name: "From" });

  await user.clear(from);
  expect(onChange).not.toHaveBeenCalled();
  await user.type(from, "05/11/2026");
  await user.tab();

  expect(onChange).toHaveBeenLastCalledWith({ period: { from: "2026-11-05", to: "2026-12-31" } });
});
