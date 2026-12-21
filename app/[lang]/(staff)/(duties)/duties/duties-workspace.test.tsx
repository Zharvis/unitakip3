import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FloatingActionButton, PageActionsProvider } from "@/components/page-actions";
import type { DutyType } from "@/modules/duties/duty-types-validation";
import type { PublishedRound } from "@/modules/duties/plans-model";
import { DutiesWorkspace } from "./duties-workspace";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => "/duties" };
});

beforeEach(() =>
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
);
afterEach(() => vi.unstubAllGlobals());

const kitchen: DutyType = {
  id: 10,
  name: "Kitchen",
  code: "K",
  description: null,
  kind: "duty",
  areaId: 1,
  areaName: "House",
  areaPosition: 0,
  position: 0,
  retiredAt: null,
};

const active: PublishedRound = {
  roundNumber: 3,
  plan: {
    id: 5,
    publicId: "p-5",
    status: "active",
    title: "Spring",
    publishedAt: "2026-12-01T09:00:00Z",
    publishedBy: null,
    publishedByName: null,
    createdAt: "2026-12-01T09:00:00Z",
    updatedAt: "2026-12-01T09:00:00Z",
  },
  assignments: [{ dutyTypeId: 10, studentId: 1 }],
};

const hallway: DutyType = { ...kitchen, id: 11, name: "Hallway", code: "H", areaId: 2, areaName: "Yard", areaPosition: 1 };

function setup({ phone = false, round = active, dutyTypes = [kitchen] } = {}) {
  render(
    <PageActionsProvider>
      <DutiesWorkspace
        facilityName="Hill House"
        rounds={[round]}
        dutyTypes={dutyTypes}
        students={[
          { id: 1, firstName: "Ada", lastName: "Lovelace", isActive: true, groupIds: [] },
          { id: 2, firstName: "Alan", lastName: "Turing", isActive: true, groupIds: [] },
        ]}
        groups={[{ id: 7, publicId: "g-7", name: "Year 5", kind: "group", color: null }]}
      />
      {phone && <FloatingActionButton />}
    </PageActionsProvider>,
  );
  return userEvent.setup();
}

test("opens on the active round, By duty first, with no matrix, Fairness or Coverage", async () => {
  const user = setup();
  const byDuty = screen.getByRole("tab", { name: "By duty" });
  expect(byDuty.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel", { name: "By duty" }).textContent).toContain("Ada Lovelace");

  expect(screen.queryByRole("tab", { name: "Plan matrix" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Fairness" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Coverage/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Copy as text" })).toBeNull();

  await user.click(screen.getByRole("tab", { name: "By student" }));
  expect(screen.getByRole("tabpanel", { name: "By student" }).textContent).toContain("Kitchen");
});

test("the filters wait behind a Filters button, in a dialog, and still filter the round", async () => {
  const user = setup();
  expect(screen.queryByRole("searchbox", { name: "Search students" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Filter students" }));
  const dialog = await screen.findByRole("dialog", { name: "Filter students" });
  expect(within(dialog).getByRole("combobox", { name: "Group or Club" })).toBeTruthy();
  expect(within(dialog).getByRole("checkbox", { name: "Unassigned only" })).toBeTruthy();
  expect(within(dialog).getByRole("checkbox", { name: "Show inactive" })).toBeTruthy();
  await user.type(within(dialog).getByRole("searchbox", { name: "Search students" }), "zzz");
  await user.click(within(dialog).getByRole("button", { name: "Done" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("tabpanel", { name: "By duty" }).textContent).not.toContain("Ada Lovelace");
  expect(screen.getByRole("button", { name: "Filter students" }).textContent).toContain("1");
});

test("Print prints the round", async () => {
  const print = vi.fn();
  vi.stubGlobal("print", print);
  const user = setup();
  await user.click(screen.getByRole("button", { name: "Print" }));
  expect(print).toHaveBeenCalledOnce();
});

test("on a phone, Filters and Print are in the action button", async () => {
  const print = vi.fn();
  vi.stubGlobal("print", print);
  const user = setup({ phone: true });
  await user.click(await screen.findByRole("button", { name: "Actions" }));
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual(["Print", "Filter students"]);

  await user.click(screen.getByRole("menuitem", { name: "Filter students" }));
  expect(await screen.findByRole("dialog", { name: "Filter students" })).toBeTruthy();
});

/** The paper sheet: everything only print shows, read as the wall would. */
const sheet = () => document.querySelector<HTMLElement>("[data-duties-print-sheet]")!;
const printOnly = (selector: string) => sheet().querySelector<HTMLElement>(selector)!;

test.each(["By duty", "By student"])(
  "printed %s, the plan is one sheet headed by the facility, Duty plan and its valid-from date, with a code key",
  async (view) => {
    const user = setup({
      dutyTypes: [kitchen, hallway],
      round: {
        ...active,
        assignments: [
          { dutyTypeId: 10, studentId: 1 },
          { dutyTypeId: 10, studentId: 2 },
          { dutyTypeId: 11, studentId: 2 },
        ],
      },
    });
    await user.click(screen.getByRole("tab", { name: view }));

    const header = printOnly("[data-print-header]");
    expect(header.textContent).toContain("Hill House");
    expect(header.textContent).toContain("Duty plan · Spring");
    expect(header.textContent).toContain("Valid from 01/12/2026");
    expect(header.textContent).not.toContain("#3");

    const legend = printOnly("[data-print-legend]");
    expect(legend.textContent).toContain("Duty codes");
    expect([...legend.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["KKitchen", "HHallway"]);

    const body = printOnly("[data-print-body]");
    if (view === "By duty") {
      expect(body.textContent).toMatch(/House.*Yard/);
      expect(body.textContent).toContain("Ada Lovelace and Alan Turing");
    } else {
      // Codes read better comma-separated on the wall; names stay a sentence list.
      expect(body.textContent).toContain("Alan TuringK, H");
    }
    expect(body.textContent).not.toMatch(/ ,/);
  },
);
