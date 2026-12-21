import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { DutyAreas } from "./duty-areas";

const areas = [
  {
    areaId: 1,
    areaName: "Kitchen",
    duties: [
      {
        dutyTypeId: 1,
        name: "Dishes",
        students: [
          { id: 1, name: "Ada", isActive: true },
          { id: 2, name: "Ben", isActive: false },
        ],
      },
    ],
  },
];
const labels = { inactive: "Inactive", nobody: "Nobody assigned", reps: "Reps" };
test("lists every area open, with its Duty types and flagged students, and nothing to collapse", () => {
  render(<DutyAreas areas={areas} labels={labels} />);
  const kitchen = within(screen.getByRole("region", { name: "Kitchen" }));
  expect(kitchen.getByRole("heading", { name: "Kitchen" })).toBeTruthy();
  expect(kitchen.getByText("Dishes")).toBeTruthy();
  expect(kitchen.getByText("Inactive")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
