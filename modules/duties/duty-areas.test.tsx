import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { DutyAreas } from "./duty-areas";

const areas = [
  {
    areaId: 1,
    areaName: "Kitchen",
    duties: [
      {
        dutyTypeId: 1,
        code: "KIT",
        name: "Dishes",
        students: [
          { id: 1, name: "Ada", isActive: true },
          { id: 2, name: "Ben", isActive: false },
        ],
      },
    ],
  },
];
const labels = { inactive: "Inactive", nobody: "Nobody assigned" };
const screenIs = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
afterEach(() => vi.unstubAllGlobals());

test("areas start expanded on a wide screen, listing codes, names and flagged students", () => {
  screenIs(true);
  render(<DutyAreas areas={areas} labels={labels} />);
  expect(screen.getByRole("button", { name: "Kitchen" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("Dishes")).toBeTruthy();
  expect(screen.getByText("Inactive")).toBeTruthy();
});

test("areas start collapsed on a phone and toggle open", async () => {
  screenIs(false);
  render(<DutyAreas areas={areas} labels={labels} />);
  const trigger = screen.getByRole("button", { name: "Kitchen" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
});
