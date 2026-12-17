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

function setup({ phone = false } = {}) {
  render(
    <PageActionsProvider>
      <DutiesWorkspace
        rounds={[active]}
        dutyTypes={[kitchen]}
        students={[{ id: 1, firstName: "Ada", lastName: "Lovelace", isActive: true, groupIds: [] }]}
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

  expect(screen.queryByRole("tab", { name: "Round matrix" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Fairness" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Coverage/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Copy as text" })).toBeNull();

  await user.click(screen.getByRole("tab", { name: "By student" }));
  expect(screen.getByRole("tabpanel", { name: "By student" }).textContent).toContain("Kitchen");
});

test("the filters wait behind a Filters button, in a dialog, and still filter the round", async () => {
  const user = setup();
  expect(screen.queryByRole("searchbox", { name: "Search students" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Filters" }));
  const dialog = await screen.findByRole("dialog", { name: "Filters" });
  expect(within(dialog).getByRole("combobox", { name: "Group or Club" })).toBeTruthy();
  expect(within(dialog).getByRole("checkbox", { name: "Unassigned only" })).toBeTruthy();
  expect(within(dialog).getByRole("checkbox", { name: "Show inactive" })).toBeTruthy();
  await user.type(within(dialog).getByRole("searchbox", { name: "Search students" }), "zzz");
  await user.click(within(dialog).getByRole("button", { name: "Done" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("tabpanel", { name: "By duty" }).textContent).not.toContain("Ada Lovelace");
  expect(screen.getByRole("button", { name: "Filters" }).textContent).toContain("1");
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
  expect(items.map((item) => item.textContent)).toEqual(["Print", "Filters"]);

  await user.click(screen.getByRole("menuitem", { name: "Filters" }));
  expect(await screen.findByRole("dialog", { name: "Filters" })).toBeTruthy();
});
