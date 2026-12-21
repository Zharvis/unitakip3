import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import { PlanReadout } from "./plan-readout";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const KITCHEN: DutyType = {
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
};
const student = (id: number, firstName: string) => ({ id, firstName, lastName: "Lovelace", isActive: true, groupIds: [] });

function setup() {
  render(
    <PlanReadout
      dutyTypes={[KITCHEN]}
      assignments={[
        { dutyTypeId: 1, studentId: 1 },
        { dutyTypeId: 1, studentId: 2 },
      ]}
      students={[student(1, "Ada"), student(2, "Grace")]}
      groups={[]}
    />,
  );
  return userEvent.setup();
}

test("it opens on By duty and switches to By student, where the search narrows the Students", async () => {
  const user = setup();
  const byDuty = screen.getByRole("tab", { name: "By duty" });
  const byStudent = screen.getByRole("tab", { name: "By student" });
  expect(screen.getByRole("tablist", { name: "View" })).toBeTruthy();
  expect(byDuty.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel", { name: "By duty" })).toBeTruthy();
  expect(screen.queryByRole("searchbox")).toBeNull();

  await user.click(byStudent);
  expect(byStudent.getAttribute("aria-selected")).toBe("true");
  const panel = screen.getByRole("tabpanel", { name: "By student" });
  expect(panel.textContent).toContain("Ada Lovelace");
  expect(panel.textContent).toContain("Grace Lovelace");

  await user.type(screen.getByRole("searchbox", { name: "Search students" }), "gra");
  expect(panel.textContent).not.toContain("Ada Lovelace");
  expect(panel.textContent).toContain("Grace Lovelace");
});

test("the arrow keys move between the two views", async () => {
  const user = setup();
  screen.getByRole("tab", { name: "By duty" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "By student" }).getAttribute("aria-selected")).toBe("true");
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByRole("tab", { name: "By duty" }).getAttribute("aria-selected")).toBe("true");
});

test("By duty shows Reps in their own section after the Duty areas", () => {
  const rep: DutyType = { ...KITCHEN, id: 2, code: "FR", name: "Floor rep", kind: "rep", areaId: null, areaName: null, areaPosition: null };
  render(
    <PlanReadout
      dutyTypes={[rep, KITCHEN]}
      assignments={[
        { dutyTypeId: 1, studentId: 1 },
        { dutyTypeId: 2, studentId: 2 },
      ]}
      students={[student(1, "Ada"), student(2, "Grace")]}
      groups={[]}
    />,
  );
  const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
  expect(headings).toEqual(["House", "Reps"]);
});
