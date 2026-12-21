import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { CoverageSummary } from "@/modules/duties/workspace-model";
import { CoveragePanel } from "./coverage-panel";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const duty = (id: number, code: string, name: string): DutyType => ({
  id,
  code,
  name,
  description: null,
  areaId: 1,
  areaName: "House",
  areaPosition: 0,
  position: id,
  retiredAt: null,
});
const COVERAGE: CoverageSummary = {
  rows: [
    { dutyType: duty(1, "KIT", "Kitchen"), activeCount: 2, inactiveCount: 0, isUnassigned: false },
    { dutyType: duty(2, "HAL", "Hallway"), activeCount: 0, inactiveCount: 0, isUnassigned: true },
  ],
  totalDutyTypes: 2,
  coveredCount: 1,
  unassignedCount: 1,
  inactiveStudentCount: 0,
  gapCount: 1,
};

function setup(highlightedDutyTypeId: number | null) {
  const onToggleHighlight = vi.fn();
  const onClearHighlight = vi.fn();
  render(
    <CoveragePanel
      coverage={COVERAGE}
      highlightedDutyTypeId={highlightedDutyTypeId}
      onToggleHighlight={onToggleHighlight}
      onClearHighlight={onClearHighlight}
    />,
  );
  return { onToggleHighlight, onClearHighlight, user: userEvent.setup() };
}

test("each Duty is a toggle, pressed while it is the highlighted one", async () => {
  const { user, onToggleHighlight } = setup(1);
  const kitchen = screen.getByRole("button", { name: /Kitchen/ });
  const hallway = screen.getByRole("button", { name: /Hallway/ });
  expect(kitchen.getAttribute("aria-pressed")).toBe("true");
  expect(hallway.getAttribute("aria-pressed")).toBe("false");

  await user.click(hallway);
  expect(onToggleHighlight).toHaveBeenLastCalledWith(2);
  kitchen.focus();
  await user.keyboard(" ");
  expect(onToggleHighlight).toHaveBeenLastCalledWith(1);
  expect(onToggleHighlight).toHaveBeenCalledTimes(2);
});

test("the highlight can be cleared from its banner, which shows only while one is set", async () => {
  const { user, onClearHighlight } = setup(1);
  await user.click(screen.getByRole("button", { name: "Clear highlight" }));
  expect(onClearHighlight).toHaveBeenCalledTimes(1);
});

test("without a highlight there is nothing to clear", () => {
  setup(null);
  expect(screen.queryByRole("button", { name: "Clear highlight" })).toBeNull();
});

test.each<{ name: string; disabledHint: string | null }>([
  { name: "each Duty's + adds a Student to that Duty", disabledHint: null },
  { name: "the + is disabled, with its hint, when it can't add anyone", disabledHint: "Every active student already has a duty." },
])("$name", async ({ disabledHint }) => {
  const onAdd = vi.fn();
  render(
    <CoveragePanel
      coverage={COVERAGE}
      highlightedDutyTypeId={null}
      onToggleHighlight={vi.fn()}
      addFair={{ onAdd, disabledHint }}
    />,
  );
  const user = userEvent.setup();
  const plus = screen.getByRole("button", { name: "Add a student fairly to Hallway" });
  await user.click(plus);
  if (disabledHint) {
    expect(plus.getAttribute("aria-disabled")).toBe("true");
    expect(onAdd).not.toHaveBeenCalled();
    plus.focus();
    expect((await screen.findByRole("tooltip")).textContent).toBe(disabledHint);
  } else {
    expect(onAdd).toHaveBeenCalledExactlyOnceWith(2);
  }
});

test("without addFair there is no +", () => {
  setup(null);
  expect(screen.queryByRole("button", { name: /^Add a student fairly/ })).toBeNull();
});
