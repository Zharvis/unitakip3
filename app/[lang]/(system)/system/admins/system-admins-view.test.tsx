import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { SystemFacilityUser } from "@/lib/system";
import { SystemAdminsView } from "./system-admins-view";

const actions = vi.hoisted(() => ({
  promoteSystemAdminAction: vi.fn(async () => ({})),
  demoteSystemAdminAction: vi.fn(async () => ({})),
  deleteUnassignedPendingAction: vi.fn(async () => ({})),
}));

vi.mock("./actions", () => actions);
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const SELF_ADMIN: SystemFacilityUser = {
  id: "u-self",
  fullName: "Self Operator",
  email: "self@example.test",
  role: "system_admin",
};
const OTHER_ADMIN: SystemFacilityUser = {
  id: "u-other",
  fullName: "Other Operator",
  email: "other@example.test",
  role: "system_admin",
};
const PENDING_UNASSIGNED: SystemFacilityUser = {
  id: "u-unassigned",
  fullName: "New Signup",
  email: "new@example.test",
  role: "pending",
};

beforeEach(() => {
  actions.promoteSystemAdminAction.mockClear();
  actions.demoteSystemAdminAction.mockClear();
  actions.deleteUnassignedPendingAction.mockClear();
});

describe("SystemAdminsView", () => {
  test("blocks self-demotion and last-system_admin demotion while enabling demoting others", async () => {
    const ui = userEvent.setup();
    const { rerender } = render(
      <SystemAdminsView admins={[SELF_ADMIN]} unassignedPending={[]} selfId="u-self" />,
    );

    const soleDemote = screen.getByRole("button", {
      name: "Demote Self Operator to pending",
    });
    expect(soleDemote.getAttribute("aria-disabled")).toBe("true");
    await ui.click(soleDemote);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(actions.demoteSystemAdminAction).not.toHaveBeenCalled();

    rerender(
      <SystemAdminsView
        admins={[SELF_ADMIN, OTHER_ADMIN]}
        unassignedPending={[PENDING_UNASSIGNED]}
        selfId="u-self"
      />,
    );

    expect(
      screen.getByRole("button", { name: "Demote Self Operator to pending" }).getAttribute("aria-disabled"),
    ).toBe("true");

    const otherDemote = screen.getByRole("button", {
      name: "Demote Other Operator to pending",
    });
    expect(otherDemote.getAttribute("aria-disabled")).toBeNull();

    await ui.click(otherDemote);
    await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Demote to pending" }));
    await waitFor(() => expect(actions.demoteSystemAdminAction).toHaveBeenCalledExactlyOnceWith("u-other"));
  });

  test("promotes unassigned pending to system_admin and permanently deletes unassigned pending", async () => {
    const ui = userEvent.setup();
    render(
      <SystemAdminsView
        admins={[SELF_ADMIN]}
        unassignedPending={[PENDING_UNASSIGNED]}
        selfId="u-self"
      />,
    );

    await ui.click(screen.getByRole("button", { name: "Make New Signup a system admin" }));
    await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Make system admin" }));
    await waitFor(() => expect(actions.promoteSystemAdminAction).toHaveBeenCalledExactlyOnceWith("u-unassigned"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    const deleteBtn = screen.getByRole<HTMLButtonElement>("button", { name: "Delete New Signup permanently" });
    await waitFor(() => expect(deleteBtn.disabled).toBe(false));
    await ui.click(deleteBtn);
    await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete permanently" }));
    await waitFor(() => expect(actions.deleteUnassignedPendingAction).toHaveBeenCalledExactlyOnceWith("u-unassigned"));
  });
});
