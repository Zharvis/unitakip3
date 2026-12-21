import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { FairnessSort, FairnessTallyModel } from "@/modules/duties/workspace-model";
import { FairnessPanel } from "./fairness-panel";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const ada = { id: 1, firstName: "Ada", lastName: "Lovelace", isActive: true, groupIds: [] };
const row = {
  rowNumber: 1,
  student: ada,
  isFlaggedInactive: false,
  cells: [{ dutyTypeId: 1, count: 2, heatRatio: null, heatTier: "neutral" as const }],
  total: 2,
};
const TALLY: FairnessTallyModel = {
  window: "last10",
  columns: [
    {
      dutyType: {
        id: 1,
        code: "KIT",
        name: "Kitchen",
        description: null,
        kind: "duty",
        areaId: 1,
        areaName: "House",
        areaPosition: 0,
        position: 0,
        retiredAt: null,
      },
      min: 2,
      max: 2,
    },
  ],
  areaGroups: [{ areaId: 1, areaName: "House", startIndex: 0, colSpan: 1 }],
  showAreaHeaders: false,
  rows: [row],
  sections: [{ group: null, rows: [row] }],
  totalPublishedRounds: 3,
  includedPublishedRounds: 3,
  includesDraft: false,
  activeStudentCount: 1,
  hiddenInactiveCount: 0,
};

function setup(sort: FairnessSort = null) {
  const onWindowChange = vi.fn();
  const onSortChange = vi.fn();
  render(
    <FairnessPanel tally={TALLY} window="last10" onWindowChange={onWindowChange} sort={sort} onSortChange={onSortChange} />,
  );
  return { onWindowChange, onSortChange, user: userEvent.setup() };
}

test("the plan window is one choice out of three, changed by click or arrow key", async () => {
  const { user, onWindowChange } = setup();
  const group = screen.getByRole("radiogroup", { name: "Plan window" });
  expect(group).toBeTruthy();
  const last10 = screen.getByRole("radio", { name: "Last 10" });
  expect(last10.getAttribute("aria-checked")).toBe("true");

  await user.click(screen.getByRole("radio", { name: "All" }));
  expect(onWindowChange).toHaveBeenLastCalledWith("all");

  last10.focus();
  await user.keyboard("{ArrowRight}");
  expect(onWindowChange).toHaveBeenLastCalledWith("last20");
});

test("a Duty column's button sorts by it; Reset sort shows only while sorted", async () => {
  const { user, onSortChange } = setup({ dutyTypeId: 1, direction: "asc" });
  await user.click(screen.getByRole("button", { name: "Sort by Kitchen (KIT)" }));
  expect(onSortChange).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole("button", { name: "Reset sort" }));
  expect(onSortChange).toHaveBeenLastCalledWith(null);
});

test("unsorted, there is no Reset sort", () => {
  setup();
  expect(screen.queryByRole("button", { name: "Reset sort" })).toBeNull();
});
